/** Detector de actividad de voz por energía con histéresis y suelo de ruido adaptativo.
 *  Recibe bloques de 100 ms (16 kHz) y emite segmentos provisionales (mientras se habla) y finales (tras una pausa).
 *  El motor de Whisper aplica además su propio VAD (Silero). */
export interface SegmentOut { id: string; pcm: Float32Array; final: boolean; t0: number; t1: number }

export interface SegmenterOpts {
  /** Silencio (ms) que cierra una frase. Más largo = menos cortes a mitad de frase = más contexto y precisión. */
  silenceEndMs: number;
  /** Cada cuántos ms se emite un parcial mientras se habla (0 = sin parciales). */
  interimMs: number;
  /** Umbral mínimo de arranque (RMS). Más bajo = capta voz más baja. */
  minStart?: number;
  /** Multiplicador de umbral (>1 = más exigente), p. ej. para el micrófono mientras suena el audio del sistema (eco). */
  threshScale?: () => number;
  /** true = no emitir parciales ahora (el micrófono mientras suena el sistema: probable eco). */
  suppressInterim?: () => boolean;
  /** Nivel (RMS) de cada bloque de 100 ms, para el ecualizador y la detección de eco. */
  onLevel?: (rms: number) => void;
}

const FRAME_MS = 100;
const MAX_MS = 14000;
const MAX_INTERIM_MS = 10000; // parciales solo en los primeros 10 s de una frase (luego costarían demasiado)
const MIN_VOICED_FRAMES = 2;
const START_FRAMES = 2;      // tramas seguidas sobre el umbral para considerar que empezó a hablar (ignora clics)
const PREROLL_FRAMES = 4;    // 400 ms previos al inicio, para no cortar la primera sílaba
const TAIL_KEEP_MS = 350;    // silencio final que se conserva al cerrar un segmento

export class Segmenter {
  private noise = 0.003;
  private pre: Float32Array[] = [];
  private buf: Float32Array[] = [];
  private id = '';
  private t0 = 0;
  private silence = 0;
  private voiced = 0;
  private sinceInterim = 0;
  private run = 0;

  constructor(private emit: (s: SegmentOut) => void, private o: SegmenterOpts) {}

  push(frame: Float32Array) {
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const rms = Math.sqrt(sum / frame.length);
    this.o.onLevel?.(rms);

    const scale = this.o.threshScale?.() ?? 1;
    const minStart = this.o.minStart ?? 0.007;
    const startThr = Math.max(minStart, this.noise * 3.5) * scale;
    const keepThr = Math.max(minStart * 0.7, this.noise * 2.2) * scale;

    if (!this.buf.length) {
      // En reposo: aprende el ruido de fondo y espera a que empiece la voz
      if (rms < startThr) this.noise = Math.min(0.04, Math.max(0.0015, this.noise * 0.9 + rms * 0.1));
      this.pre.push(frame);
      if (this.pre.length > PREROLL_FRAMES + START_FRAMES) this.pre.shift();
      this.run = rms > startThr ? this.run + 1 : 0;
      if (this.run >= START_FRAMES) {
        this.id = crypto.randomUUID();
        this.buf = [...this.pre];
        this.t0 = Date.now() - this.buf.length * FRAME_MS;
        this.pre = [];
        this.silence = 0; this.voiced = this.run; this.sinceInterim = 0; this.run = 0;
      }
      return;
    }

    this.buf.push(frame);
    if (rms > keepThr) { this.silence = 0; this.voiced++; } else this.silence += FRAME_MS;
    this.sinceInterim += FRAME_MS;

    if (this.silence >= this.o.silenceEndMs || this.buf.length * FRAME_MS >= MAX_MS) return this.finish();
    if (this.o.interimMs > 0 && this.sinceInterim >= this.o.interimMs && this.voiced >= MIN_VOICED_FRAMES
        && this.buf.length * FRAME_MS <= MAX_INTERIM_MS && !this.o.suppressInterim?.()) {
      this.sinceInterim = 0;
      this.emit({ id: this.id, pcm: this.concat(this.buf), final: false, t0: this.t0, t1: Date.now() });
    }
  }

  private finish() {
    if (this.voiced >= MIN_VOICED_FRAMES) {
      const drop = Math.max(0, Math.floor((this.silence - TAIL_KEEP_MS) / FRAME_MS));
      const frames = drop ? this.buf.slice(0, this.buf.length - drop) : this.buf;
      this.emit({ id: this.id, pcm: this.concat(frames), final: true, t0: this.t0, t1: Date.now() - drop * FRAME_MS });
    }
    this.buf = [];
    this.run = 0;
  }

  private concat(frames: Float32Array[]) {
    const out = new Float32Array(frames.length * frames[0].length);
    frames.forEach((f, i) => out.set(f, i * f.length));
    return out;
  }
}
