// Responder por voz: graba tu micrófono (16 kHz mono) y analiza CÓMO hablas, sin IA y en el equipo: ritmo (palabras por
// minuto), pausas, entonación (si la altura de la voz varía o suena monótona), volumen y muletillas. El texto lo transcribe
// Whisper en el proceso principal. El análisis es puro (sin DOM) para poder probarlo.

export const SR = 16000;

export interface VoiceReport {
  seconds: number;        // duración de la grabación
  active: number;         // del primer al último sonido de voz (s)
  speaking: number;       // tiempo con voz (s)
  words: number;
  wpm: number;            // palabras por minuto (sobre el tiempo activo)
  pauses: number;         // silencios de 0,5 s o más entre frases
  longPauses: number;     // silencios de 2,5 s o más
  longest: number;        // silencio más largo (s)
  pitchHz: number;        // altura media de la voz (Hz); 0 si no se pudo medir
  pitchVar: number;       // variación de la entonación (semitonos, desviación típica)
  loudDb: number;         // volumen medio con voz (dBFS)
  loudVar: number;        // variación del volumen (dB)
  fillers: number;        // muletillas por cada 100 palabras
  fillerList: string[];
  lang: 'en' | 'es';      // idioma con que se juzga el ritmo
  paceLo: number; paceHi: number;   // ritmo cómodo para ese idioma (palabras por minuto)
  score: number;          // 0-100: cómo suena, no qué dices
  parts: Record<'pace' | 'pauses' | 'intonation' | 'volume' | 'fillers', number>;   // 0-100 cada aspecto
}

/** Ritmo cómodo al hablar, en palabras por minuto: el español se habla algo más rápido que el inglés. */
export const PACE: Record<'en' | 'es', [number, number]> = { en: [110, 170], es: [130, 190] };
const ES_HINT = /(?<![\p{L}])(que|de|el|la|los|las|y|en|un|una|por|para|con|mi|es|fue|pero|como|porque|cuando|también)(?![\p{L}])/gu;
const EN_HINT = /(?<![\p{L}])(the|and|of|to|in|a|my|is|was|for|with|that|it|i|we|but|because|when|also)(?![\p{L}])/gu;
/** Idioma del texto (es/en) por sus palabras más comunes; sirve cuando no se sabe en qué idioma se respondió. */
export const guessLang = (text: string): 'en' | 'es' => {
  const t = text.toLowerCase();
  return (t.match(ES_HINT)?.length ?? 0) > (t.match(EN_HINT)?.length ?? 0) ? 'es' : 'en';
};

const FILLERS = ['um', 'uh', 'uhm', 'umm', 'erm', 'eh', 'em', 'mmm', 'hmm', 'este', 'o sea', 'you know', 'i mean', 'pues nada', 'digamos', 'como que', 'sort of', 'kind of', 'basically', 'básicamente', 'en plan'];
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Altura de la voz en una ventana (autocorrelación normalizada); 0 si no es voz con tono claro. */
function pitchOf(x: Float32Array, from: number, len: number): number {
  const minLag = Math.floor(SR / 400), maxLag = Math.floor(SR / 75);
  if (from + len + maxLag > x.length) return 0;
  const rs = new Float32Array(maxLag + 2);
  let best = 0;
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let num = 0, e1 = 0, e2 = 0;
    for (let i = from; i < from + len; i += 2) { const a = x[i], b = x[i + lag]; num += a * b; e1 += a * a; e2 += b * b; }
    rs[lag] = num / (Math.sqrt(e1 * e2) || 1);
    if (lag <= maxLag && rs[lag] > best) best = rs[lag];
  }
  if (best <= 0.6) return 0;
  // El PRIMER pico casi tan alto como el mejor: evita confundir el tono con su octava baja (el doble del periodo también se parece)
  for (let lag = minLag + 1; lag <= maxLag; lag++) if (rs[lag] >= best * 0.9 && rs[lag] >= rs[lag - 1] && rs[lag] >= rs[lag + 1]) return SR / lag;
  return 0;
}

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sd = (a: number[]) => { const m = mean(a); return a.length > 1 ? Math.sqrt(mean(a.map((v) => (v - m) ** 2))) : 0; };
/** 100 dentro de [lo, hi]; baja de forma lineal hasta 0 a una distancia `fade` fuera del rango. */
const band = (v: number, lo: number, hi: number, fade: number) => Math.round(100 * Math.max(0, Math.min(1, v < lo ? 1 - (lo - v) / fade : v > hi ? 1 - (v - hi) / fade : 1)));

export function analyzeVoice(pcm: Float32Array, transcript: string, language?: string): VoiceReport {
  const lang: 'en' | 'es' = language === 'es' || language === 'en' ? language : guessLang(transcript);
  const [paceLo, paceHi] = PACE[lang];
  const hop = 480;                                         // 30 ms
  const frames = Math.floor(pcm.length / hop);
  const rms: number[] = [];
  for (let f = 0; f < frames; f++) { let s = 0; for (let i = f * hop; i < (f + 1) * hop; i++) s += pcm[i] * pcm[i]; rms.push(Math.sqrt(s / hop)); }
  const sorted = [...rms].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const loudP = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  // Umbral de voz: por encima del ruido de fondo, pero nunca más del 30 % del nivel alto (si hablas sin pausas, el «fondo» es tu voz)
  const thresh = Math.max(0.008, Math.min(floor * 2.5, loudP * 0.3));
  const voiced = rms.map((r) => r > thresh);
  const first = voiced.indexOf(true), last = voiced.lastIndexOf(true);
  const seconds = pcm.length / SR;
  const words = (transcript.match(/[\p{L}\p{N}']+/gu) ?? []).length;
  const n = norm(transcript);
  const fillerHits: string[] = [];
  for (const f of FILLERS) for (const _ of n.matchAll(new RegExp(`(?<![\\p{L}])${norm(f)}(?![\\p{L}])`, 'gu'))) fillerHits.push(f);

  if (first < 0) {
    return { seconds, active: 0, speaking: 0, words, wpm: 0, pauses: 0, longPauses: 0, longest: 0, pitchHz: 0, pitchVar: 0, loudDb: -90, loudVar: 0,
      fillers: words ? Math.round((1000 * fillerHits.length) / words) / 10 : 0, fillerList: [...new Set(fillerHits)], score: 0, lang, paceLo, paceHi,
      parts: { pace: 0, pauses: 0, intonation: 0, volume: 0, fillers: 0 } };
  }
  const active = ((last - first + 1) * hop) / SR;
  const speaking = (voiced.filter(Boolean).length * hop) / SR;
  // Silencios entre la primera y la última palabra
  let run = 0, pauses = 0, longPauses = 0, longest = 0;
  for (let f = first; f <= last; f++) {
    if (!voiced[f]) { run++; continue; }
    const s = (run * hop) / SR;
    if (s >= 0.5) pauses++;
    if (s >= 2.5) longPauses++;
    longest = Math.max(longest, s);
    run = 0;
  }
  // Entonación y volumen, solo en tramos con voz clara (uno de cada dos, para no tardar)
  const pitches: number[] = [], loud: number[] = [];
  for (let f = first; f <= last; f++) {
    if (!voiced[f]) continue;
    loud.push(20 * Math.log10(rms[f] + 1e-9));
    if (f % 2 === 0 && rms[f] > thresh * 1.5) { const p = pitchOf(pcm, f * hop, 640); if (p) pitches.push(p); }
  }
  const med = pitches.length ? [...pitches].sort((a, b) => a - b)[Math.floor(pitches.length / 2)] : 0;
  const st = med ? pitches.map((p) => 12 * Math.log2(p / med)).filter((v) => Math.abs(v) <= 12) : [];
  const wpm = active > 1 ? Math.round(words / (active / 60)) : 0;
  const perMin = active / 60;
  const fillers = words ? Math.round((1000 * fillerHits.length) / words) / 10 : 0;
  const pitchVar = Math.round(sd(st) * 10) / 10;
  const loudDb = Math.round(mean(loud)), loudVar = Math.round(sd(loud) * 10) / 10;

  const parts = {
    pace: words >= 5 ? band(wpm, paceLo, paceHi, 60) : 50,
    pauses: Math.min(band(perMin ? pauses / perMin : 0, 2, 12, 6), longPauses <= 1 ? 100 : Math.max(0, 100 - (longPauses - 1) * 25)),
    intonation: pitches.length >= 8 ? band(pitchVar, 1.5, 6, 2.5) : 50,
    volume: Math.min(band(loudDb, -38, -8, 14), band(loudVar, 0, 7, 8)),
    fillers: band(fillers, 0, 3, 6),
  };
  const score = Math.round(0.25 * parts.pace + 0.2 * parts.pauses + 0.25 * parts.intonation + 0.15 * parts.volume + 0.15 * parts.fillers);
  return {
    seconds: Math.round(seconds * 10) / 10, active: Math.round(active * 10) / 10, speaking: Math.round(speaking * 10) / 10, words, wpm,
    pauses, longPauses, longest: Math.round(longest * 10) / 10, pitchHz: Math.round(med), pitchVar, loudDb, loudVar,
    fillers, fillerList: [...new Set(fillerHits)], score, parts, lang, paceLo, paceHi,
  };
}

/** Graba el micrófono hasta que se llama a stop(). Avisa del nivel (0..1) cada 100 ms y se para sola al llegar al máximo. */
export class Recorder {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private chunks: Float32Array[] = [];
  private n = 0;

  async start(onLevel: (level: number) => void, maxSeconds: number, onMax: () => void) {
    this.chunks = []; this.n = 0;
    this.stream = await navigator.mediaDevices.getUserMedia({
      // Sin ganancia automática: así el volumen que se mide es el tuyo (la supresión de ruido quita ventiladores y zumbidos)
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
    });
    this.ctx = new AudioContext({ sampleRate: SR });
    await this.ctx.audioWorklet.addModule('audio-worklet.js');
    const node = new AudioWorkletNode(this.ctx, 'capture', { channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 0 });
    let maxed = false;
    node.port.onmessage = (e) => {
      const b = e.data as Float32Array;
      this.chunks.push(b); this.n += b.length;
      let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i];
      onLevel(Math.min(1, Math.sqrt(s / b.length) * 12));
      if (!maxed && this.n >= maxSeconds * SR) { maxed = true; onMax(); }
    };
    this.ctx.createMediaStreamSource(this.stream).connect(node);
  }

  get seconds() { return this.n / SR; }

  async stop(): Promise<Float32Array> {
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close().catch(() => {});
    this.ctx = undefined; this.stream = undefined;
    const out = new Float32Array(this.n);
    let at = 0;
    for (const c of this.chunks) { out.set(c, at); at += c.length; }
    this.chunks = []; this.n = 0;
    return out;
  }
}
