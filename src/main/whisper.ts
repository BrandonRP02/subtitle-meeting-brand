import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import type { Settings, Source } from '../shared';
import { resPath } from './store';
import { T } from '../i18n';

const PORT = 8178;
const BASE = `http://127.0.0.1:${PORT}`;

export const whisperExe = () => resPath('whisper', 'whisper-server.exe');
export const whisperModelPath = (s: Settings) => resPath('models', s.whisperModel);
const vadModelPath = () => resPath('models', 'ggml-silero-v5.1.2.bin');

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

// Frases que Whisper alucina con silencio/ruido
const HALLUCINATIONS =
  /^(\[.*\]|\(.*\)|♪.*|thanks for watching\.?|thank you\.?|gracias por ver.*|subtítulos.*|suscríbete.*|you|\.+)$/i;

const MIN_CONFIDENCE: Record<Source, number> = {
  other: 0.3, // audio digital del sistema: no hay ruido de sala, así que casi no se filtra (evita perder voz poco clara)
  me: 0.5,    // micrófono: ruido de sala; la voz baja real da >0.9 tras normalizar el volumen, así que no se pierde
};
const LANG_CODE: Record<string, string> = { spanish: 'es', english: 'en' };

export interface TranscribeOpts { source: Source; final: boolean; prompt?: string }

export class Whisper {
  private proc?: ChildProcess;
  private chain: Promise<unknown> = Promise.resolve();
  private pending = 0;
  /** Último idioma (es/en) detectado con seguridad: se usa para fragmentos cortos o mal detectados. */
  private sticky: Record<Source, string> = { other: 'es', me: 'es' };
  private knownLang: Record<Source, boolean> = { other: false, me: false };
  private detectAt: Record<Source, number> = { other: 0, me: 0 };
  /** 'GPU' o 'CPU' según lo que informó whisper-server al arrancar. */
  backend = '';

  get busy() { return this.pending > 0; }

  async start(s: Settings) {
    if (await this.alive()) return;
    if (!existsSync(whisperExe())) throw new Error(T('whisper-server.exe is missing. Run: npm run setup'));
    if (!existsSync(whisperModelPath(s))) throw new Error(T('Model {m} is missing. Run: npm run setup', { m: s.whisperModel }));

    const args = [
      '-m', whisperModelPath(s), '--host', '127.0.0.1', '--port', String(PORT),
      '-t', String(s.whisperThreads), '-l', 'auto',
      '-nf', '-bs', '1', '-bo', '1', // por defecto decodificación voraz; las frases finales piden más cuidado por petición
    ];
    if (existsSync(vadModelPath())) args.push('--vad', '-vm', vadModelPath(), '-vp', '120'); // detector de voz Silero

    this.backend = '';
    this.knownLang = { other: false, me: false };
    this.proc = spawn(whisperExe(), args, { cwd: resPath('whisper'), windowsHide: true });
    // Prioridad baja: que la transcripción no deje lento el resto del PC
    try { if (this.proc.pid) os.setPriority(this.proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* sin permisos */ }
    const sniff = (d: Buffer) => {
      const t = d.toString();
      if (/found \d+ CUDA devices|using CUDA/i.test(t)) this.backend = 'GPU';
      else if (!this.backend && /load_backend: loaded CPU/i.test(t)) this.backend = 'CPU';
    };
    this.proc.stderr?.on('data', sniff);
    this.proc.stdout?.on('data', sniff);
    this.proc.on('exit', () => (this.proc = undefined));
    this.proc.on('error', () => (this.proc = undefined)); // el bucle de abajo informa "no arrancó a tiempo"

    for (let i = 0; i < 160; i++) {
      if (await this.alive()) return;
      await new Promise((r) => setTimeout(r, 400));
    }
    throw new Error(T('whisper-server did not start in time'));
  }

  /** Detiene el servidor y libera la VRAM/RAM del modelo. */
  stop() { this.proc?.kill(); this.proc = undefined; this.backend = ''; }

  private async alive() {
    try { await fetch(BASE, { signal: AbortSignal.timeout(800) }); return true; } catch { return false; }
  }

  /** Cola serial: whisper-server procesa una petición a la vez. */
  transcribe(pcm: Float32Array, language: string, opts: TranscribeOpts): Promise<string> {
    this.pending++;
    const job = this.chain.then(() => this.run(pcm, language, opts)).finally(() => this.pending--);
    this.chain = job.catch(() => {});
    return job;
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
    const j = (await r.json()) as { text?: string; language?: string; segments?: { words?: { word: string; probability: number }[] }[] };
    // Confianza = probabilidad media de las palabras. La voz real ronda 0.9+; el texto alucinado a partir de ruido es mucho menor.
    const ws = (j.segments ?? []).flatMap((s) => s.words ?? []).filter((w) => /\w/.test(w.word));
    const conf = ws.length ? ws.reduce((a, w) => a + w.probability, 0) / ws.length : 1;
    return {
      text: String(j.text ?? '').replace(/\s+/g, ' ').trim(),
      lang: LANG_CODE[String(j.language ?? '').toLowerCase()] ?? '',
      conf,
    };
  }

  private async run(pcm: Float32Array, language: string, opts: TranscribeOpts) {
    const src = opts.source;
    // El micrófono siempre pide confianza (filtro de ruido), el sistema solo cuando toca detectar idioma.
    const wantConf = src === 'me';
    let out: { text: string; lang: string; conf: number };
    if (language !== 'auto') {
      out = await this.call(pcm, language, opts, wantConf);
    } else if (pcm.length < 16000 * 1.2) {
      // Con menos de ~1 s la detección automática falla mucho: usa el último idioma conocido DE ESA FUENTE.
      out = await this.call(pcm, this.sticky[src], opts, wantConf);
    } else {
      // Detectar el idioma cuesta ~0.5 s por fragmento. Se hace al empezar una intervención y luego cada 12 s;
      // los fragmentos siguientes reutilizan el idioma. Tu voz se detecta siempre (puedes alternar ES/EN).
      const detect = src === 'me' || !this.knownLang[src] || Date.now() - this.detectAt[src] > 12000;
      if (!detect) {
        out = await this.call(pcm, this.sticky[src], opts, wantConf);
      } else {
        out = await this.call(pcm, 'auto', opts, true);
        this.detectAt[src] = Date.now();
        if (out.lang) { this.sticky[src] = out.lang; this.knownLang[src] = true; }
        // Idioma que no es ES/EN: en el micrófono casi siempre es ruido interpretado como habla (se descarta);
        // en el audio del sistema se repite forzando el último idioma conocido.
        else if (src === 'me') return '';
        else out = await this.call(pcm, this.sticky[src], opts, true);
      }
    }
    if (out.conf < MIN_CONFIDENCE[src]) return ''; // probablemente ruido
    return HALLUCINATIONS.test(out.text) ? '' : out.text;
  }
}
