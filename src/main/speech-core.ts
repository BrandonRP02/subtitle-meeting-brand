// Reglas puras del motor de voz (sin Electron ni disco, para poder probarlas):
//  · qué modelo de Whisper aguanta cada PC,
//  · qué audio ni se envía (silencio: Whisper solo inventaría),
//  · qué texto «inventado» se descarta. Con ruido o poca voz, Whisper a veces escribe frases que nadie dijo («Thanks for
//    watching», «Subtítulos de Amara.org», un «you» suelto, la misma frase en bucle, otro alfabeto…).

// ---------- Qué modelo usar según el PC ----------
export const TINY_MODEL = 'ggml-tiny-q5_1.bin';
export const BASE_MODEL = 'ggml-base-q5_1.bin';
export const SMALL_MODEL = 'ggml-small-q5_1.bin';
export const TURBO_MODEL = 'ggml-large-v3-turbo-q5_0.bin';
/** De más ligero a más pesado: cada escalón se equivoca menos pero tarda varias veces más por frase. */
export const MODEL_LADDER = [TINY_MODEL, BASE_MODEL, SMALL_MODEL, TURBO_MODEL];

export interface Hardware {
  /** Hay una GPU NVIDIA que el motor puede usar (controlador al día, arquitectura y memoria suficientes). */
  gpu: boolean;
  vramMB: number; // 0 = no se pudo leer
  cores: number;  // procesadores lógicos
  ramMB: number;
}
export interface SpeechPick { model: string; threads: number; gpu: boolean }

/** Hilos para la CPU: la mitad de los procesadores lógicos (el resto es para la reunión y el sistema), entre 2 y 8. */
export function cpuThreads(cores: number): number {
  return Math.max(1, Math.min(cores, 8, Math.max(2, Math.floor(cores / 2))));
}

/**
 * Modelo y hilos con los que arranca un PC. Medido: el modelo grande va en ~1 s por frase en una GPU de 4 GB, pero en CPU tarda
 * decenas de segundos; el motor procesa siempre una ventana de 30 s, así que lo que importa es el tamaño del modelo.
 * Si aun así va justo, `shouldLighten` lo baja un escalón en la siguiente llamada.
 */
export function chooseSpeech(hw: Hardware): SpeechPick {
  if (hw.gpu && (hw.vramMB <= 0 || hw.vramMB >= 3500)) return { model: TURBO_MODEL, threads: 2, gpu: true };
  if (hw.gpu && hw.vramMB >= 1800) return { model: SMALL_MODEL, threads: 2, gpu: true };
  const threads = cpuThreads(hw.cores);
  if (hw.cores >= 12 && hw.ramMB >= 7500) return { model: SMALL_MODEL, threads, gpu: false };
  return { model: BASE_MODEL, threads, gpu: false };
}

/** Puesto del modelo en la escalera (−1 = un modelo que el usuario puso a mano: no se toca). */
export const modelRank = (model: string) => MODEL_LADDER.indexOf(model);
export const lighterModel = (model: string): string | null => { const i = modelRank(model); return i > 0 ? MODEL_LADDER[i - 1] : null; };
/** «ggml-small-q5_1.bin» → «small». */
export const modelLabel = (model: string) => /^ggml-(.+?)(?:-q\d_\d)?\.bin$/i.exec(model)?.[1] ?? model;

/**
 * Lee `nvidia-smi --query-gpu=<campos> --format=csv,noheader,nounits`. Una GPU no sirve si es anterior a Maxwell (el motor CUDA 12
 * no la soporta) o si el controlador es anterior al 527 (el mínimo para CUDA 12). Un dato que falta no descarta la GPU.
 */
export function parseNvidiaSmi(out: string, fields: string[] = ['memory.total', 'compute_cap', 'driver_version']): { gpu: boolean; vramMB: number } {
  const col = (cells: string[], name: string) => Number((cells[fields.indexOf(name)] ?? '').split('.')[0]);
  let gpu = false, vramMB = 0;
  for (const line of String(out ?? '').split(/\r?\n/)) {
    const cells = line.split(',').map((c) => c.trim());
    const mem = Number(cells[fields.indexOf('memory.total')]);
    if (!Number.isFinite(mem) || mem <= 0) continue;
    const cc = col(cells, 'compute_cap'), drv = col(cells, 'driver_version');
    if (cc > 0 && cc < 5) continue;
    if (drv > 0 && drv < 527) continue;
    gpu = true; vramMB = Math.max(vramMB, mem);
  }
  return { gpu, vramMB };
}

// ---------- Si va lento, un modelo más ligero ----------
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/**
 * ¿Las frases finales llegan tarde de forma sostenida? `lagsMs` = lo que pasó desde que terminó la frase hasta tener su texto.
 * Con la mediana por encima de 3 s en al menos 6 frases, el PC no sigue el ritmo con este modelo.
 */
export const shouldLighten = (lagsMs: number[], minSamples = 6, limitMs = 3000) => lagsMs.length >= minSamples && median(lagsMs) > limitMs;

// ---------- Audio que ni se envía ----------
export interface Level { peak: number; rms: number }
export function audioLevel(pcm: Float32Array): Level {
  let peak = 0, sum = 0;
  for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; sum += pcm[i] * pcm[i]; }
  return { peak, rms: pcm.length ? Math.sqrt(sum / pcm.length) : 0 };
}
/** Menos de 0,2 s, o un pico por debajo de −50 dBFS: no hay voz que transcribir (y en CPU cada envío cuesta segundos). */
export const hasSpeechEnergy = (pcm: Float32Array, level: Level = audioLevel(pcm)) => pcm.length >= 16000 * 0.2 && level.peak >= 0.003;

// ---------- Tramos dudosos ----------
export interface WhisperSeg { text?: string; avg_logprob?: number; no_speech_prob?: number }
/**
 * Whisper puntúa cada tramo. Medido con voz real: avg_logprob ≈ −0,04 y no_speech_prob ≈ 0. Un tramo con probable ausencia de habla
 * y poca seguridad, o con una seguridad muy baja, es texto inventado a partir de ruido.
 */
export function segmentLooksReal(s: WhisperSeg): boolean {
  const lp = s.avg_logprob, ns = s.no_speech_prob;
  if (typeof lp === 'number' && lp < -1.6) return false;
  if (typeof lp === 'number' && typeof ns === 'number' && ns > 0.6 && lp < -0.7) return false;
  return true;
}

// ---------- Texto inventado ----------
/** Minúsculas, sin acentos ni signos: para comparar. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Frases que Whisper aprendió de vídeos de internet (créditos, suscripciones, despedidas de canal). Casi nadie las dice en una reunión. */
const CREDITS: RegExp[] = [
  /\bamara org\b/, /\bsubtitulos (realizados|hechos|creados|generados|traducidos|en espanol|por la comunidad|por (el|la|los|las))\b/,
  /\bsubtitulado (por|en)\b/, /\bsubtitulos y traduccion\b/, /\bsubtitles? (by|from|provided|created|made)\b/, /\bclosed captions? (by|provided)\b/,
  /\b(transcribed|translated|captioned|subtitled) by\b/, /\btranscription by\b/, /\b(sous titres?|sous titrage|untertitel|sottotitoli|legendas pela)\b/,
  /\bsuscribete\b/, /\bsuscribanse\b/, /\blike and subscribe\b/, /\bplease subscribe\b/, /\bsubscribe to (my|our|the) channel\b/,
  /\bdon t forget to (like|subscribe)\b/, /\b(like|comment)\b.*\bsubscribe\b/, /\bdale (like|me gusta)\b/, /\bactiva la campanita\b/,
  /\bthanks? for watching\b/, /\bthank you for watching\b/, /\bgracias por (ver|vernos|mirar)\b/, /\bsee you in the next video\b/,
  /\bnos vemos en (el )?(proximo|siguiente) video\b/, /\bmas informacion en www\b/, /^www\b/,
  /^(musica|music|aplausos|applause|risas|laughter|silencio|silence|blank audio|no speech|inaudible|ruido|noise|tos|cough|suspiro|sigh)$/,
];
const isCredit = (sentence: string) => { const f = fold(sentence); return CREDITS.some((r) => r.test(f)); };

/** Muletillas sueltas y el «you» que Whisper escribe con ruido: no dicen nada. */
const FILLERS = new Set(['um', 'uh', 'uhm', 'hmm', 'hm', 'mm', 'mmm', 'mm hmm', 'mhm', 'eh', 'ehm', 'ah', 'you']);
/** Frases cortas que sí se dicen de verdad, pero que Whisper también inventa con ruido: solo se descartan si no hay seguridad. */
const SOCIAL = new Set(['thank you', 'thank you very much', 'thanks', 'gracias', 'muchas gracias', 'bye', 'bye bye', 'adios']);

/** Una letra que no es del alfabeto latino (chino, ruso, árabe…): el motor solo transcribe español e inglés. */
const FOREIGN_LETTER = /(?!\p{Script=Latin})\p{L}/u;

/** Repite de forma seguida la misma palabra (4 o más veces) o la misma frase de 2 a 8 palabras (3 o más): un bucle típico de Whisper. */
function collapseRepeats(tokens: string[]): { out: string[]; removed: number } {
  const key = tokens.map((t) => fold(t));
  const out: string[] = [];
  let removed = 0, i = 0;
  while (i < tokens.length) {
    let hit = false;
    for (let n = 1; n <= 8 && !hit; n++) {
      const need = n === 1 ? 4 : 3;
      if (i + n * need > tokens.length) continue;
      let reps = 1;
      while (i + n * (reps + 1) <= tokens.length && key.slice(i, i + n).every((k, j) => k === key[i + n * reps + j])) reps++;
      if (reps >= need) { out.push(...tokens.slice(i, i + n)); removed += n * (reps - 1); i += n * reps; hit = true; }
    }
    if (!hit) { out.push(tokens[i]); i++; }
  }
  return { out, removed };
}

/** ¿El texto es una copia seguida de algo que ya estaba en el contexto que se le dio a Whisper? (lo repite cuando solo oye ruido) */
function echoesPrompt(text: string, prompt: string): boolean {
  const w = fold(text).split(' ').filter(Boolean);
  if (w.length < 3) return false;
  const p = fold(prompt).split(' ').filter(Boolean);
  for (let i = 0; i + w.length <= p.length; i++) {
    let j = 0;
    while (j < w.length && p[i + j] === w[j]) j++;
    if (j === w.length) return true;
  }
  return false;
}

export interface CleanCtx {
  /** El contexto que se envió con el audio (tema, glosario y lo último dicho). */
  prompt?: string;
  /** Probabilidad media de las palabras (0–1); undefined = no se pidió. */
  conf?: number;
  /** El audio original era muy bajo (antes de subirle el volumen). */
  quiet?: boolean;
}

/** Devuelve el texto limpio, o '' si era texto inventado. */
export function cleanTranscript(raw: string, ctx: CleanCtx = {}): string {
  let t = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  // Etiquetas de sonido ([Música], (Aplausos), *suspira*) y símbolos de música: no son lo que se dijo
  t = t.replace(/\[[^\]]{0,60}\]/g, ' ').replace(/\([^)]{0,60}\)/g, ' ').replace(/\*[^*]{1,40}\*/g, ' ').replace(/[♪♫♬][^♪♫♬]*[♪♫♬]?/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';

  // Otro alfabeto: si domina es idioma mal detectado o ruido; si es un resto, se quitan esas palabras
  const letters = [...t].filter((c) => /\p{L}/u.test(c)).length;
  const foreign = [...t].filter((c) => FOREIGN_LETTER.test(c)).length;
  if (foreign && (letters === 0 || foreign / letters > 0.4)) return '';
  if (foreign) t = t.split(' ').filter((w) => !FOREIGN_LETTER.test(w)).join(' ');

  // Créditos y despedidas de canal: se quita esa frase (y solo esa)
  t = t.split(/(?<=[.!?…])\s+/).filter((s) => !isCredit(s)).join(' ').trim();
  if (!t) return '';

  // Bucles: la misma palabra o frase una y otra vez
  const toks = t.split(' ');
  const { out, removed } = collapseRepeats(toks);
  if (toks.length >= 8 && removed / toks.length >= 0.6) return ''; // casi todo era el bucle
  t = out.join(' ');

  // Basura: casi sin letras ni números
  const solid = (t.match(/[\p{L}\p{N}]/gu) ?? []).length;
  if (solid === 0 || solid / t.replace(/\s/g, '').length < 0.4) return '';

  // Eco del contexto enviado (solo si no hay seguridad en que se dijo de verdad)
  if (ctx.prompt && (ctx.conf === undefined || ctx.conf < 0.9) && echoesPrompt(t, ctx.prompt)) return '';

  // Muletillas sueltas y frases sociales sin seguridad
  const f = fold(t);
  if (FILLERS.has(f)) return '';
  if (SOCIAL.has(f) && (ctx.conf === undefined ? !!ctx.quiet : ctx.conf < 0.85)) return '';
  return t;
}
