// Búsqueda en todas las reuniones: transcripciones, resúmenes y memoria para la próxima llamada.
// Índice BM25 sencillo con "raíces" (las 5 primeras letras sin tildes), suficiente para el español y el inglés:
// "presupuesto" encuentra "presupuestos" y "presupuestado". Lo usan la búsqueda y "Preguntar a tus reuniones".
import type { Meeting } from '../shared';
import { speakerName } from './text';
import { locale, T } from '../i18n';

export interface Chunk {
  meetingId: string;
  title: string;
  startedAt: number;
  kind: 'transcript' | 'summary' | 'memory';
  /** ms desde el inicio de la reunión (solo transcripción) */
  t?: number;
  text: string;
}

export interface Hit extends Chunk { score: number; snippet: string }

const STOP = new Set(('el la los las un una unos unas de del al que y o en por para con sin se su sus lo le les me te mi tu yo es son era fue ' +
  'esta este esto estos estas eso esa ese hay muy mas pero como cuando donde quien que cual sobre entre hasta desde ya no si ' +
  'the a an of to in on for and or is are was were be it this that with as at by from we you i he she they what who how').split(' '));

export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Términos de búsqueda: raíces de 5 letras (o la palabra entera si es corta), sin palabras vacías. */
export const terms = (s: string) =>
  norm(s).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 2 && !STOP.has(w)).map((w) => (w.length > 5 ? w.slice(0, 5) : w));
/** Raíz de una sola palabra (la misma que usa la búsqueda); '' si es una palabra vacía. */
export const stem = (w: string) => terms(w)[0] ?? '';
/** ¿Es una palabra vacía (artículo, preposición…)? */
export const isStop = (w: string) => STOP.has(norm(w));

/** Puntuación BM25 de cada documento (lista de términos) frente a la consulta (lista de términos únicos). */
export function bm25(docs: string[][], q: string[]): number[] {
  const N = docs.length;
  const out: number[] = new Array(N).fill(0);
  if (!N || !q.length) return out;
  const avg = docs.reduce((a, d) => a + d.length, 0) / N || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const k1 = 1.4, b = 0.7;
  docs.forEach((d, i) => {
    let score = 0;
    for (const t of q) {
      const tf = d.filter((x) => x === t).length;
      if (!tf) continue;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      score += (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.length) / avg));
    }
    out[i] = score;
  });
  return out;
}

/** Divide las reuniones en fragmentos: bloques de ~6 intervenciones, el resumen por secciones y la memoria. */
export function chunkMeetings(meetings: Meeting[]): Chunk[] {
  const out: Chunk[] = [];
  for (const m of meetings) {
    const base = { meetingId: m.id, title: m.topic || m.title, startedAt: m.startedAt };
    for (let i = 0; i < m.segments.length; i += 5) {
      const seg = m.segments.slice(i, i + 6); // 1 de solape para no partir una pregunta de su respuesta
      out.push({ ...base, kind: 'transcript', t: seg[0].t, text: seg.map((s) => `${speakerName(s, m.speakers)}: ${s.text}${s.tr ? ` (${s.tr})` : ''}`).join('\n') });
    }
    if (m.summary) for (const sec of m.summary.split(/\n(?=#{1,4}\s)/)) if (sec.trim()) out.push({ ...base, kind: 'summary', text: sec.trim() });
    const f = m.followup;
    if (f && (f.pending.length || f.nextCall.length)) {
      out.push({ ...base, kind: 'memory', text: [...f.pending.map((x) => `${T('Pending')}: ${x}`), ...f.nextCall.map((x) => `${T('Next call')}: ${x}`)].join('\n') });
    }
  }
  return out;
}

/** Fragmento corto alrededor de la primera coincidencia, para mostrar en los resultados. */
function snippet(text: string, q: string[]): string {
  const lines = text.split('\n');
  const idx = lines.findIndex((l) => terms(l).some((t) => q.includes(t)));
  const from = Math.max(0, idx - 1);
  const s = lines.slice(from, from + 3).join('\n');
  return s.length > 320 ? s.slice(0, 320) + '…' : s;
}

/** Fragmentos más relevantes para la consulta (BM25). Los resúmenes y la memoria pesan un poco más: ya están destilados. */
export function search(chunks: Chunk[], query: string, max = 20): Hit[] {
  const q = [...new Set(terms(query))];
  if (!q.length || !chunks.length) return [];
  const hits: Hit[] = [];
  bm25(chunks.map((c) => terms(c.text)), q).forEach((s, i) => {
    let score = s;
    if (score <= 0) return;
    const c = chunks[i];
    if (c.kind !== 'transcript') score *= 1.25;
    hits.push({ ...c, score, snippet: snippet(c.text, q) });
  });
  return hits.sort((a, b) => b.score - a.score || b.startedAt - a.startedAt).slice(0, max);
}

/** Si la búsqueda por palabras no encuentra nada (sinónimos, otro idioma…), la IA recibe lo más destilado de las
 *  reuniones recientes: resúmenes y memoria; y, de las que no tienen resumen, su transcripción. */
export function recentChunks(chunks: Chunk[], meetings = 8): Hit[] {
  const ids = [...new Set(chunks.slice().sort((a, b) => b.startedAt - a.startedAt).map((c) => c.meetingId))].slice(0, meetings);
  const out: Hit[] = [];
  for (const id of ids) {
    const own = chunks.filter((c) => c.meetingId === id);
    const distilled = own.filter((c) => c.kind !== 'transcript');
    for (const c of distilled.length ? distilled : own.slice(0, 6)) out.push({ ...c, score: 0, snippet: c.text.slice(0, 320) });
  }
  return out;
}

/** Contexto para la IA: los fragmentos más relevantes, numerados [1], [2]… con fecha y reunión, hasta `maxChars`. */
export function askContext(hits: Hit[], maxChars = 14000): { text: string; used: Hit[] } {
  const used: Hit[] = [];
  let text = '';
  for (const h of hits) {
    const block = `[${used.length + 1}] ${new Date(h.startedAt).toLocaleDateString(locale())} · ${h.title} (${T(h.kind === 'transcript' ? 'transcript' : h.kind === 'summary' ? 'summary' : 'memory')})\n${h.text}\n\n`;
    if (text.length + block.length > maxChars) break;
    text += block;
    used.push(h);
  }
  return { text, used };
}
