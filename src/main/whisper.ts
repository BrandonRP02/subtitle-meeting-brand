import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import type { Settings, Source } from '../shared';
import { resPath } from './store';
import { T } from '../i18n';
import { audioLevel, cleanTranscript, cpuThreads, hasSpeechEnergy, segmentLooksReal, type WhisperSeg } from './speech-core';

const PORT = 8178;
const BASE = `http://127.0.0.1:${PORT}`;

export const whisperExe = () => resPath('whisper', 'whisper-server.exe');
export const whisperModelPath = (s: Settings) => resPath('models', s.whisperModel);
const vadModelPath = () => resPath('models', 'ggml-silero-v5.1.2.bin');
/** El paquete con GPU trae este archivo; el de solo CPU no. */
const hasCudaBackend = () => existsSync(resPath('whisper', 'ggml-cuda.dll'));

/** Sube el volumen de audio bajo (voz lejana, llamadas con poco nivel) sin amplificar el ruido en exceso. */
function normalize(pcm: Float32Array): Float32Array {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; }
  if (peak < 0.003 || peak > 0.5) return pcm;
  const gain = Math.min(0.7 / peak, 10);
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}

function wav16k(pcm: Float32Array): Buffer {
  const buf = Buffer.alloc(44 + pcm.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + pcm.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24); buf.writeUInt32LE(32000, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i]));
    buf.writeInt16LE((v < 0 ? v * 0x8000 : v * 0x7fff) | 0, 44 + i * 2);
  }
  return buf;
}

const MIN_CONFIDENCE: Record<Source, number> = {
  other: 0.3, // audio digital del sistema: no hay ruido de sala, así que casi no se filtra (evita perder voz poco clara)
  me: 0.5,    // micrófono: ruido de sala; la voz baja real da >0.9 tras normalizar el volumen, así que no se pierde
};
const LANG_CODE: Record<string, string> = { spanish: 'es', english: 'en' };

export interface TranscribeOpts { source: Source; final: boolean; prompt?: string }

/** El servidor se cerró antes de estar listo (controlador de la GPU, memoria, librería que falta…). */
class EngineExit extends Error {}

export class Whisper {
  private proc?: ChildProcess;
  private chain: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private cfg?: Settings;
  private stopped = true;
  /** Después de un fallo de la GPU, el resto de la sesión (y del programa) va por la CPU. */
  private forceCpu = false;
  /** Retraso de las frases finales (ms desde que se piden hasta tener el texto). */
  private lags: number[] = [];
  /** Último idioma (es/en) detectado con seguridad: se usa para fragmentos cortos o mal detectados. */
  private sticky: Record<Source, string> = { other: 'es', me: 'es' };
  private knownLang: Record<Source, boolean> = { other: false, me: false };
  private detectAt: Record<Source, number> = { other: 0, me: 0 };
  /** 'GPU' o 'CPU' según lo que informó whisper-server al arrancar. */
  backend = '';
  /** La GPU no se pudo usar (el servidor no arrancó con ella, se cayó o CUDA dio error): hay que pasar a un modelo de CPU. */
  gpuFailed = false;
  private cudaError = false;
  /** Se avisa (una vez) cuando el motor pasa a la CPU a mitad de una sesión. */
  onFallback?: () => void;

  get busy() { return this.pending > 0; }
  /** Desde ahora y hasta cerrar el programa, el motor arranca solo con la CPU. */
  useCpu() { this.forceCpu = true; this.gpuFailed = false; }
  /** Los retrasos medidos desde la última vez que se pidieron (y los borra). */
  takeLags() { const l = this.lags; this.lags = []; return l; }

  async start(s: Settings) {
    this.cfg = s; this.stopped = false;
    if (await this.alive()) return;
    if (!existsSync(whisperExe())) throw new Error(T('whisper-server.exe is missing. Run: npm run setup'));
    if (!existsSync(whisperModelPath(s))) throw new Error(T('Model {m} is missing. Run: npm run setup', { m: s.whisperModel }));
    try { await this.launch(s, this.forceCpu); }
    catch (e) {
      if (this.forceCpu || !(e instanceof EngineExit)) throw e;
      // Con la GPU no arrancó: se vuelve a intentar solo con la CPU
      this.forceCpu = true; this.gpuFailed = true;
      await this.launch(s, true);
    }
  }

  private async launch(s: Settings, cpu: boolean) {
    const args = [
      '-m', whisperModelPath(s), '--host', '127.0.0.1', '--port', String(PORT),
      // En la CPU, los hilos que aguanta este PC (el valor de los ajustes es el de la GPU: 2)
      '-t', String(cpu ? Math.max(s.whisperThreads, cpuThreads(os.cpus().length)) : s.whisperThreads), '-l', 'auto',
      '-nf', '-bs', '1', '-bo', '1', // por defecto decodificación voraz; las frases finales piden más cuidado por petición
      '-sns', // sin «[Música]», «♪»… (símbolos de sonido que no son habla)
    ];
    if (cpu) args.push('-ng');
    if (existsSync(vadModelPath())) args.push('--vad', '-vm', vadModelPath(), '-vp', '120'); // detector de voz Silero

    this.backend = '';
    this.cudaError = false;
    this.knownLang = { other: false, me: false };
    // Con «sin GPU», el motor de CUDA tampoco se inicia (así un controlador viejo no puede tumbarlo)
    const env = cpu ? { ...process.env, CUDA_VISIBLE_DEVICES: '-1' } : process.env;
    const proc = spawn(whisperExe(), args, { cwd: resPath('whisper'), windowsHide: true, env });
    this.proc = proc;
    let exitCode = undefined as number | undefined;
    const gone = (c: number | null) => { exitCode = c ?? -1; if (this.proc === proc) this.proc = undefined; };
    // Prioridad baja: que la transcripción no deje lento el resto del PC
    try { if (proc.pid) os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* sin permisos */ }
    const sniff = (d: Buffer) => {
      const t = d.toString();
      if (/found \d+ CUDA devices|using CUDA|\bCUDA0\b|Device \d+: NVIDIA/i.test(t)) this.backend = 'GPU';
      if (/failed to initialize CUDA|no CUDA-capable device|CUDA error|driver version is insufficient/i.test(t)) this.cudaError = true;
      else if (!this.backend && /load_backend: loaded CPU/i.test(t)) this.backend = 'CPU';
    };
    proc.stderr?.on('data', sniff);
    proc.stdout?.on('data', sniff);
    proc.on('exit', gone);
    proc.on('error', () => gone(-1));

    for (let i = 0; i < 160; i++) {
      if (await this.alive()) {
        await new Promise((r) => setTimeout(r, 150)); // deja llegar las últimas líneas del registro
        if (cpu) this.backend = 'CPU';
        // Con el paquete de GPU, un error explícito de CUDA y sin GPU en uso: el modelo grande iría a tirones en CPU
        else if (hasCudaBackend() && this.backend !== 'GPU' && this.cudaError) this.gpuFailed = true;
        return;
      }
      if (exitCode !== undefined) throw new EngineExit(T('The speech engine stopped when it started (code {c}). If it keeps happening, install the Microsoft Visual C++ Redistributable (x64) and try again.', { c: exitCode }));
      await new Promise((r) => setTimeout(r, 400));
    }
    proc.kill();
    throw new Error(T('whisper-server did not start in time'));
  }

  /** Detiene el servidor y libera la VRAM/RAM del modelo. */
  stop() { this.stopped = true; this.proc?.kill(); this.proc = undefined; this.backend = ''; }

  /** ¿El servidor responde ya (modelo cargado)? */
  ready() { return this.alive(); }

  private async alive() {
    try { await fetch(BASE, { signal: AbortSignal.timeout(800) }); return true; } catch { return false; }
  }

  /** Cola serial: whisper-server procesa una petición a la vez. */
  transcribe(pcm: Float32Array, language: string, opts: TranscribeOpts): Promise<string> {
    this.pending++;
    const t0 = Date.now();
    const job = this.chain.then(async () => {
      const r = await this.run(pcm, language, opts);
      if (r.called && opts.final) { this.lags.push(Date.now() - t0); if (this.lags.length > 40) this.lags.shift(); }
      return r.text;
    }).finally(() => this.pending--);
    this.chain = job.catch(() => {});
    return job;
  }

  /** Si el servidor se cayó a mitad (memoria de la GPU, controlador…), se reinicia una vez solo con la CPU y se repite la petición. */
  private async guarded<R>(fn: () => Promise<R>): Promise<R> {
    try { return await fn(); }
    catch (e) {
      if (this.stopped || !this.cfg || this.forceCpu || (this.proc && (await this.alive()))) throw e;
      this.forceCpu = true; this.gpuFailed = true; this.proc = undefined;
      this.onFallback?.();
      await this.launch(this.cfg, true);
      return await fn();
    }
  }

  private async call(pcm: Float32Array, language: string, opts: TranscribeOpts, verbose: boolean) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(wav16k(normalize(pcm)))], { type: 'audio/wav' }), 'a.wav');
    form.append('response_format', verbose ? 'verbose_json' : 'json'); // verbose añade idioma y confianza, pero cuesta ~0.25 s
    form.append('temperature', '0');
    form.append('language', language);
    if (opts.prompt) form.append('prompt', opts.prompt);
    if (opts.final) { // frases finales: búsqueda por haz y reintento con más temperatura si el resultado es dudoso
      form.append('beam_size', '3'); form.append('best_of', '3'); form.append('temperature_inc', '0.2');
    }
    const r = await fetch(`${BASE}/inference`, { method: 'POST', body: form });
    if (!r.ok) throw new Error(`whisper ${r.status}`);
    const j = (await r.json()) as { text?: string; language?: string; segments?: (WhisperSeg & { words?: { word: string; probability: number }[] })[] };
    // Con detalle, cada tramo se juzga por separado: uno dudoso al final no estropea la frase buena de antes
    const segs = Array.isArray(j.segments) ? j.segments : [];
    const kept = segs.filter(segmentLooksReal);
    // Confianza = probabilidad media de las palabras. La voz real ronda 0.9+; el texto alucinado a partir de ruido es mucho menor.
    const ws = kept.flatMap((s) => s.words ?? []).filter((w) => /\w/.test(w.word));
    const conf = ws.length ? ws.reduce((a, w) => a + w.probability, 0) / ws.length : undefined; // undefined = no se pidió detalle
    const text = segs.length ? kept.map((s) => s.text ?? '').join(' ') : String(j.text ?? '');
    return {
      text: text.replace(/\s+/g, ' ').trim(),
      lang: LANG_CODE[String(j.language ?? '').toLowerCase()] ?? '',
      conf,
    };
  }

  private async run(pcm: Float32Array, language: string, opts: TranscribeOpts): Promise<{ text: string; called: boolean }> {
    const src = opts.source;
    const level = audioLevel(pcm);
    // Sin voz (silencio, menos de 0,2 s): ni se envía. Ahorra tiempo (en CPU, segundos) y evita que Whisper invente texto.
    if (this.stopped || !hasSpeechEnergy(pcm, level)) return { text: '', called: false };
    // El micrófono siempre pide confianza (filtro de ruido), el sistema solo cuando toca detectar idioma.
    const wantConf = src === 'me';
    let out: { text: string; lang: string; conf: number | undefined };
    if (language !== 'auto') {
      out = await this.guarded(() => this.call(pcm, language, opts, wantConf));
    } else if (pcm.length < 16000 * 1.2) {
      // Con menos de ~1 s la detección automática falla mucho: usa el último idioma conocido DE ESA FUENTE.
      out = await this.guarded(() => this.call(pcm, this.sticky[src], opts, wantConf));
    } else {
      // Detectar el idioma cuesta ~0.5 s por fragmento. Se hace al empezar una intervención y luego cada 12 s;
      // los fragmentos siguientes reutilizan el idioma. Tu voz se detecta siempre (puedes alternar ES/EN).
      const detect = src === 'me' || !this.knownLang[src] || Date.now() - this.detectAt[src] > 12000;
      if (!detect) {
        out = await this.guarded(() => this.call(pcm, this.sticky[src], opts, wantConf));
      } else {
        out = await this.guarded(() => this.call(pcm, 'auto', opts, true));
        this.detectAt[src] = Date.now();
        if (out.lang) { this.sticky[src] = out.lang; this.knownLang[src] = true; }
        // Idioma que no es ES/EN: en el micrófono casi siempre es ruido interpretado como habla (se descarta);
        // en el audio del sistema se repite forzando el último idioma conocido.
        else if (src === 'me') return { text: '', called: true };
        else out = await this.guarded(() => this.call(pcm, this.sticky[src], opts, true));
      }
    }
    if (out.conf !== undefined && out.conf < MIN_CONFIDENCE[src]) return { text: '', called: true }; // probablemente ruido
    return { text: cleanTranscript(out.text, { prompt: opts.prompt, conf: out.conf, quiet: level.rms < 0.006 }), called: true };
  }
}
