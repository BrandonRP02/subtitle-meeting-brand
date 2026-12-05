// Identificación de participantes (diarización ligera, sin modelos ni GPU).
// Cada frase de la otra parte se resume en una "huella de voz": la forma media del espectro (MFCC) y su variación,
// más el tono (pitch). Las huellas parecidas se agrupan en la misma persona: Persona 1, Persona 2… Es un método
// sencillo y local; distingue bien voces diferentes (p. ej., hombre / mujer, timbres distintos) y puede confundir
// voces muy parecidas. El usuario puede renombrar a cada participante.

const SR = 16000;
const N_FFT = 512;
const WIN = 400;   // 25 ms
const HOP = 160;   // 10 ms
const N_MEL = 26;
const N_CEP = 12;  // coeficientes 1..12 (el 0 es el volumen: no identifica a nadie)

const hamming = Float32Array.from({ length: WIN }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
const mel = (f: number) => 2595 * Math.log10(1 + f / 700);
const imel = (m: number) => 700 * (10 ** (m / 2595) - 1);

/** Banco de filtros triangulares en escala mel (60 Hz - 7600 Hz). */
const FILTERS: Float32Array[] = (() => {
  const lo = mel(60), hi = mel(7600);
  const pts = Array.from({ length: N_MEL + 2 }, (_, i) => Math.floor(((N_FFT + 1) * imel(lo + ((hi - lo) * i) / (N_MEL + 1))) / SR));
  return Array.from({ length: N_MEL }, (_, m) => {
    const f = new Float32Array(N_FFT / 2 + 1);
    for (let k = pts[m]; k < pts[m + 1]; k++) f[k] = (k - pts[m]) / Math.max(1, pts[m + 1] - pts[m]);
    for (let k = pts[m + 1]; k < pts[m + 2]; k++) f[k] = (pts[m + 2] - k) / Math.max(1, pts[m + 2] - pts[m + 1]);
    return f;
  });
})();
const DCT: Float32Array[] = Array.from({ length: N_CEP }, (_, c) =>
  Float32Array.from({ length: N_MEL }, (_, m) => Math.cos((Math.PI * (c + 1) * (m + 0.5)) / N_MEL)));

/** FFT compleja iterativa (radix 2), in situ. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

/** Tono fundamental (Hz) de una trama por autocorrelación, o 0 si no es sonora. Rango de voz humana: 70-400 Hz. */
function pitch(x: Float32Array, off: number): number {
  const minLag = Math.floor(SR / 400), maxLag = Math.floor(SR / 70);
  let e0 = 0;
  for (let i = 0; i < WIN; i++) e0 += x[off + i] * x[off + i];
  if (e0 <= 0) return 0;
  let best = 0, bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0, e1 = 0;
    for (let i = 0; i + lag < WIN; i++) { s += x[off + i] * x[off + i + lag]; e1 += x[off + i + lag] * x[off + i + lag]; }
    const r = s / Math.sqrt(e0 * e1 + 1e-12);
    if (r > best) { best = r; bestLag = lag; }
  }
  return best > 0.45 ? SR / bestLag : 0;
}

export interface Voiceprint { v: number[]; voicedSec: number }

/** Huella de voz de un fragmento de audio (16 kHz mono). null si casi no hay voz. */
export function voiceprint(pcm: Float32Array): Voiceprint | null {
  const frames = Math.floor((pcm.length - WIN) / HOP);
  if (frames < 20) return null;
  const energies = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < WIN; i++) e += pcm[f * HOP + i] ** 2;
    energies[f] = e / WIN;
  }
  // Solo las tramas con voz: las más fuertes (por encima del 40 % más bajo y lejos del ruido de fondo)
  const sorted = Float64Array.from(energies).sort();
  const floor = sorted[Math.floor(frames * 0.4)];
  const peak = sorted[frames - 1];
  if (peak < 1e-7) return null;
  const thr = Math.max(floor, peak * 0.01);
  // segundos con voz: tramas a menos de ~25 dB del pico (independiente del criterio anterior, que siempre toma el 60 %)
  let voicedFrames = 0;
  for (let f = 0; f < frames; f++) if (energies[f] > peak * 0.003) voicedFrames++;
  const re = new Float64Array(N_FFT), im = new Float64Array(N_FFT);
  const sum = new Float64Array(N_CEP), sq = new Float64Array(N_CEP);
  const pitches: number[] = [];
  let n = 0;
  for (let f = 0; f < frames; f++) {
    if (energies[f] < thr) continue;
    const off = f * HOP;
    re.fill(0); im.fill(0);
    for (let i = 0; i < WIN; i++) re[i] = (pcm[off + i] - (i ? 0.97 * pcm[off + i - 1] : 0)) * hamming[i]; // preénfasis
    fft(re, im);
    const logMel = new Float64Array(N_MEL);
    for (let m = 0; m < N_MEL; m++) {
      let s = 0;
      const flt = FILTERS[m];
      for (let k = 0; k <= N_FFT / 2; k++) if (flt[k]) s += flt[k] * (re[k] * re[k] + im[k] * im[k]);
      logMel[m] = Math.log(s + 1e-10);
    }
    for (let c = 0; c < N_CEP; c++) {
      let s = 0;
      for (let m = 0; m < N_MEL; m++) s += DCT[c][m] * logMel[m];
      sum[c] += s; sq[c] += s * s;
    }
    if (n % 3 === 0) { const p = pitch(pcm, off); if (p) pitches.push(p); }
    n++;
  }
  if (n < 15) return null;
  const v: number[] = [];
  for (let c = 0; c < N_CEP; c++) v.push(sum[c] / n);
  for (let c = 0; c < N_CEP; c++) v.push(Math.sqrt(Math.max(0, sq[c] / n - (sum[c] / n) ** 2)));
  pitches.sort((a, b) => a - b);
  // tono en escala logarítmica (una octava = 1): la diferencia de tono pesa como un coeficiente más
  v.push(pitches.length >= 5 ? Math.log2(pitches[Math.floor(pitches.length / 2)]) : NaN);
  return { v, voicedSec: (voicedFrames * HOP) / SR };
}

// Variación típica de cada dimensión DENTRO de una misma voz (medida con frases distintas y canal de llamada): cada
// diferencia se expresa en "cuántas variaciones normales" se aleja. El tono es lo que mejor separa a dos personas
// (0.12 octavas de variación propia frente a ~1 octava entre una voz grave y una aguda), por eso pesa más.
const SCALE = [5, 1.7, 4, 3, 4, 2, 1.7, 2.3, 1.5, 1.6, 1.4, 0.7, 8, 1.4, 1.9, 1.5, 1.1, 1.3, 1.1, 1, 0.7, 0.9, 0.5, 0.9, 0.12];
const WEIGHT = [...Array(N_CEP).fill(1), ...Array(N_CEP).fill(0.5), 4];

/** Distancia entre dos huellas: ~1-1.5 para la misma voz, bastante más para voces distintas. */
export function distance(a: number[], b: number[]): number {
  let d = 0, w = 0;
  for (let i = 0; i < SCALE.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue; // frase sin tono medible
    d += WEIGHT[i] * ((a[i] - b[i]) / SCALE[i]) ** 2;
    w += WEIGHT[i];
  }
  return w ? Math.sqrt(d / w) : 0;
}

interface Cluster { mean: number[]; n: number; pitchN: number }

/**
 * Agrupa en línea las huellas de voz de una reunión. Reglas para no inventar personas:
 * - las frases cortas (< 1.5 s de voz) se asignan a la persona más parecida, sin crear una nueva;
 * - solo se crea una persona nueva si la voz está claramente lejos de todas las conocidas;
 * - máximo 8 participantes.
 */
export class SpeakerTracker {
  private clusters: Cluster[] = [];
  last = 0;

  constructor(private newThreshold = 2.6, private max = 8) {}

  get count() { return this.clusters.length; }

  /** Devuelve el número de participante (1, 2, 3…) para la huella; 0 si no hay huella y no se conoce a nadie aún. */
  assign(vp: Voiceprint | null): number {
    if (!vp) return this.last;
    if (!this.clusters.length) return this.add(vp.v);
    let best = 0, bestD = Infinity;
    this.clusters.forEach((c, i) => { const d = distance(vp.v, c.mean); if (d < bestD) { bestD = d; best = i; } });
    if (bestD > this.newThreshold && vp.voicedSec >= 1.5 && this.clusters.length < this.max) return this.add(vp.v);
    // actualiza la media de esa persona (la voz se va "aprendiendo"); las frases cortas pesan menos
    const c = this.clusters[best];
    const w = vp.voicedSec >= 1.5 ? 1 : 0.3;
    c.mean = c.mean.map((m, i) => {
      if (i === c.mean.length - 1) {
        if (!Number.isFinite(vp.v[i])) return m;
        if (!Number.isFinite(m)) { c.pitchN = w; return vp.v[i]; }
        c.pitchN += w;
        return m + (w * (vp.v[i] - m)) / c.pitchN;
      }
      return m + (w * (vp.v[i] - m)) / (c.n + w);
    });
    c.n += w;
    return (this.last = best + 1);
  }

  private add(v: number[]): number {
    this.clusters.push({ mean: [...v], n: 1, pitchN: Number.isFinite(v[v.length - 1]) ? 1 : 0 });
    return (this.last = this.clusters.length);
  }

  reset() { this.clusters = []; this.last = 0; }
}
