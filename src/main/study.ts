// Estudio y tareas SIN IA, a partir de TUS documentos: tarjetas (definiciones, frases con huecos, preguntas y respuestas),
// cuestionarios de opción múltiple, búsqueda en tus apuntes (BM25) y desglose de un enunciado con los pasajes que debes consultar.
// No redacta respuestas: te lleva a lo que ya escribiste y comprueba qué ideas de tus apuntes faltan en tu borrador.
import type { AssignItem, Card, Coverage, DocKind, Passage, QuizItem } from '../shared';
import { bm25, isStop, norm, stem, terms } from './search';
import { cleanText, contentWords, parseQA, sentencesOf, splitSections } from './docs';
import { detectLang } from './text';
import { T } from '../i18n';
import { clip, escapeRe, hash, shuffle } from './util';

export interface StudyDoc { id: string; title: string; subject: string; kind: DocKind; text: string }

export const STUDY_KINDS: DocKind[] = ['notes', 'qa', 'assignment'];

// ───────────────────────── Tarjetas ─────────────────────────
const LABELS = /^(?:note|nota|example|ejemplo|tip|warning|important|importante|source|fuente|see|ver|definition|definicion|answer|respuesta|question|pregunta|q|a|p|r|step|paso|figure|figura|table|tabla|page|pagina|total|date|fecha|time|hora|name|nombre|email|tel|phone|http|https|remember|recuerda|recordatorio|summary|resumen|conclusion|objective|objetivo|goal|task|tarea|key|clave|hint|pista|advertencia|attention|atencion|observation|observacion)\b/i;
const PRONOUN = /^(?:about|around|approximately|roughly|nearly|almost|aproximadamente|alrededor|casi|this|that|these|those|it|they|he|she|there|which|what|who|how|why|when|here|all|some|many|most|each|every|both|any|several|esto|eso|esta|este|estos|estas|ese|esa|esos|esas|ello|ella|ellos|ellas|aqui|alli|que|cuando|todo|todos|todas|algunos|algunas|muchos|muchas|cada)\b/i;
const EN_DEF = /^([\p{Lu}][\p{L}\p{N}\s\-/()]{1,60}?)\s+(is|are|refers to|means|is defined as|can be defined as|is called|is known as|stands for)\s+(.{12,320}?)\.?$/u;
const ES_DEF = /^([\p{Lu}][\p{L}\p{N}\s\-/()]{1,60}?)\s+(es|son|se define como|se refiere a|significa|se llama|se conoce como|consiste en)\s+(.{12,320}?)\.?$/u;
const COLON = /^([\p{Lu}][^:.;!?\n]{1,50}?)\s*:\s+(.{20,400})$/u;
const DASH = /^([\p{Lu}][^:.;!?\n]{1,50}?)\s+[–—-]\s+(.{20,400})$/u;
const BULLET_START = /^\s*[-*•▪●◦]\s*/;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** El término empieza la frase y por eso va con mayúscula: se baja, salvo siglas (ATP) y nombres propios (si en el texto
 *  aparece con mayúscula en mitad de una frase). */
function decap(term: string, text: string): string {
  const first = term.split(/\s+/)[0];
  if (/^\p{Lu}{2,}/u.test(first) || /\d/.test(first)) return term;
  const midSentence = new RegExp(`(?<=[\\p{L}\\p{N},;:] )${escapeRe(first)}(?![\\p{L}])`, 'u');
  return midSentence.test(text) ? term : first.charAt(0).toLowerCase() + term.slice(1);
}

function plausibleTerm(t: string): boolean {
  const words = t.trim().split(/\s+/), n = words.length;
  return n >= 1 && n <= 6 && !words.some((w) => /^\d+(?:[.,]\d+)?$/.test(w)) && !LABELS.test(norm(t)) && !PRONOUN.test(norm(t)) && !/^\d+$/.test(t.trim()) && t.trim().length >= 2;
}

interface DefHit { term: string; plural: boolean; def: string; sentence: string }

function definitionIn(sentence: string): DefHit | null {
  const s = sentence.replace(BULLET_START, '').replace(/\*\*|__/g, '').trim();
  if (s.length > 400) return null;
  if (sentencesOf(s).length > 1) return null;                 // una línea con varias frases: ya se prueba cada frase por separado
  const m = s.match(EN_DEF) ?? s.match(ES_DEF);
  if (m && plausibleTerm(m[1])) return { term: m[1].trim(), plural: /^(are|son)$/i.test(m[2]), def: m[3].trim(), sentence: s };
  const c = s.match(COLON) ?? s.match(DASH);
  if (c && plausibleTerm(c[1]) && c[2].trim().split(/\s+/).length >= 4) {
    const first = sentencesOf(c[2])[0] ?? c[2];
    return { term: c[1].trim(), plural: false, def: first.replace(/\.$/, '').trim(), sentence: s };
  }
  return null;
}

const mkCard = (d: StudyDoc, type: Card['type'], front: string, back: string, section: string, extra: Partial<Card> = {}): Card => ({
  id: 'k' + hash(`${d.id}|${type}|${front}`), type, front, back, docId: d.id, doc: d.title, subject: d.subject, section, ...extra,
});

function clozeFor(sentence: string, df: Map<string, number>, N: number): { word: string; weight: number; num: boolean } | null {
  let best: { word: string; weight: number; num: boolean } | null = null;
  for (const m of sentence.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) {
    const w = m[0], nw = norm(w);
    const num = /^\d{2,}$/.test(nw) || /^\d+[.,]\d+$/.test(nw);
    if (!num && (nw.length < 5 || isStop(nw))) continue;
    const st = num ? nw : stem(nw);
    if (!st) continue;
    const d = df.get(st) ?? 1;
    if (d > Math.max(2, Math.ceil(N * 0.2))) continue;       // las palabras que están en todas partes no sirven de pregunta
    const caps = (m.index ?? 0) > 0 && /^\p{Lu}/u.test(w);
    const weight = Math.log(1 + N / d) * (num ? 1.4 : 1) * (caps ? 1.2 : 1) * (nw.length >= 8 ? 1.1 : 1);
    if (!best || weight > best.weight) best = { word: w, weight, num };
  }
  return best;
}

/** Tarjetas de un documento: definiciones («¿Qué es X?»), frases con un hueco, temas y pares pregunta/respuesta. */
export function cardsFromDoc(d: StudyDoc): Card[] {
  const out: Card[] = [];
  const seen = new Set<string>();
  const push = (c: Card) => { const k = norm(c.front); if (!seen.has(k)) { seen.add(k); out.push(c); } };

  if (d.kind === 'qa') {
    for (const { q, a } of parseQA(d.text).slice(0, 400)) push(mkCard(d, 'qa', q, a, '', { short: clip(a, 160) }));
    return out;
  }
  if (d.kind !== 'notes') return out;

  const sections = splitSections(d.text);
  const usedSentences = new Set<string>();
  let defs = 0;

  // Líneas y frases con forma de definición
  for (const sec of sections) {
    const candidates = [...sec.body.split('\n'), ...sentencesOf(sec.body)];
    for (const c of candidates) {
      if (defs >= 60) break;
      const h = definitionIn(c);
      if (!h) continue;
      const lang = detectLang(h.sentence);
      const t = decap(h.term, d.text);
      const front = lang === 'es' ? `¿Qué ${h.plural ? 'son' : 'es'} ${t}?` : `What ${h.plural ? 'are' : 'is'} ${t}?`;
      const before = out.length;
      push(mkCard(d, 'def', front, h.sentence, sec.heading || d.title, { short: clip(cap(h.def), 150) }));
      if (out.length > before) { defs++; usedSentences.add(norm(h.sentence)); }
    }
  }

  // Frases con un hueco: la palabra más rara y característica de cada frase
  const sents: { text: string; heading: string }[] = [];
  for (const sec of sections) {
    for (const s of sentencesOf(sec.body)) {
      const n = s.split(/\s+/).length;
      if (s.length >= 45 && s.length <= 240 && n >= 7 && !usedSentences.has(norm(s.replace(BULLET_START, '')))) sents.push({ text: s.replace(BULLET_START, ''), heading: sec.heading });
    }
  }
  const df = new Map<string, number>();
  const toks = sents.map((s) => [...new Set([...s.text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)].map((m) => { const nw = norm(m[0]); return /^\d{2,}$/.test(nw) ? nw : stem(nw); }).filter(Boolean))]);
  for (const t of toks) for (const st of t) df.set(st, (df.get(st) ?? 0) + 1);
  const scored = sents.map((s) => ({ s, c: clozeFor(s.text, df, sents.length) })).filter((x): x is { s: { text: string; heading: string }; c: NonNullable<ReturnType<typeof clozeFor>> } => !!x.c);
  scored.sort((a, b) => b.c.weight - a.c.weight);
  for (const { s, c } of scored.slice(0, Math.min(40, Math.ceil(sents.length * 0.6)))) {
    const front = s.text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(c.word)}(?![\\p{L}\\p{N}])`, 'giu'), '_____');
    if (front === s.text) continue;
    push(mkCard(d, 'cloze', front, c.word, s.heading || d.title, {
      short: c.word, hint: c.num ? T('The answer is a number.') : T('Starts with "{l}" · {n} letters', { l: c.word[0].toUpperCase(), n: c.word.length }),
    }));
  }

  // Temas: «explícalo con tus palabras» para cada sección con título y contenido suficiente
  let topics = 0;
  for (const sec of sections) {
    if (!sec.heading || sec.body.length < 200 || topics >= 12) continue;
    const front = detectLang(sec.body) === 'es' ? `Explica con tus palabras: ${sec.heading}` : `Explain in your own words: ${sec.heading}`;
    push(mkCard(d, 'topic', front, clip(sec.body, 700), sec.heading));
    topics++;
  }
  return out;
}

/** Definiciones que contiene un texto («X es …», «X: …»): término, definición y frase original. */
export function definitionsIn(text: string, max = 40): { term: string; def: string; sentence: string; plural: boolean }[] {
  const out: { term: string; def: string; sentence: string; plural: boolean }[] = [];
  const seen = new Set<string>();
  for (const sec of splitSections(text)) {
    for (const c of [...sec.body.split('\n'), ...sentencesOf(sec.body)]) {
      const h = definitionIn(c);
      if (!h || seen.has(norm(h.term))) continue;
      seen.add(norm(h.term));
      out.push({ ...h, term: decap(h.term, text) });
      if (out.length >= max) return out;
    }
  }
  return out;
}

export function buildCards(docs: StudyDoc[]): Card[] {
  return docs.flatMap((d) => (STUDY_KINDS.includes(d.kind) ? cardsFromDoc(d) : []));
}

// ───────────────────────── Cuestionarios ─────────────────────────
export function buildQuiz(cards: Card[], n: number, rng: () => number = Math.random): QuizItem[] {
  const defs = cards.filter((c) => c.type === 'def' && c.short);
  const clozes = cards.filter((c) => c.type === 'cloze');
  const items: QuizItem[] = [];
  for (const c of shuffle([...defs, ...clozes], rng)) {
    if (items.length >= n) break;
    const isDef = c.type === 'def';
    const correct = isDef ? c.short! : c.back;
    const same = (isDef ? defs : clozes).filter((x) => x.id !== c.id && x.subject === c.subject);
    const others = (same.length >= 2 ? same : (isDef ? defs : clozes).filter((x) => x.id !== c.id));
    const num = /^\d/.test(correct);
    const seen = new Set([norm(correct)]);
    const distractors = shuffle(others, rng).map((x) => (isDef ? x.short! : x.back)).filter((t) => { const k = norm(t); if (seen.has(k)) return false; seen.add(k); return true; });
    // En los huecos se prefieren respuestas del mismo tipo (número / palabra) y longitud parecida
    const picked = (isDef ? distractors : distractors.slice().sort((a, b) =>
      Number(/^\d/.test(b) === num) - Number(/^\d/.test(a) === num) || Math.abs(a.length - correct.length) - Math.abs(b.length - correct.length))).slice(0, 3);
    if (picked.length < 2) continue;
    const options = shuffle([correct, ...picked], rng);
    items.push({
      id: 'q' + hash(c.id), cardId: c.id, kind: isDef ? 'def' : 'cloze', prompt: c.front, options, answer: options.indexOf(correct),
      source: c.section && c.section !== c.doc ? `${c.doc} › ${c.section}` : c.doc, explain: c.back,
    });
  }
  return items;
}

// ───────────────────────── Búsqueda en tus apuntes ─────────────────────────
interface Chunk { docId: string; doc: string; subject: string; heading: string; text: string }
interface Index { key: string; chunks: Chunk[]; toks: string[][] }
let cached: Index | null = null;

function windows(text: string): string[] {
  if (text.length <= 1100) return [text];
  const out: string[] = [];
  let buf = '';
  for (const s of sentencesOf(text)) {
    if (buf && buf.length + s.length > 700) { out.push(buf); buf = ''; }
    buf += (buf ? ' ' : '') + s;
  }
  if (buf) out.push(buf);
  return out;
}

/** Fragmentos de ~500 caracteres con el título de su sección; se guarda el índice del último conjunto de documentos usado. */
export function buildIndex(docs: StudyDoc[]): Index {
  const key = docs.map((d) => `${d.id}:${d.text.length}`).join('|');
  if (cached && cached.key === key) return cached;
  const chunks: Chunk[] = [];
  for (const d of docs) {
    for (const sec of splitSections(d.text)) {
      const base = { docId: d.id, doc: d.title, subject: d.subject, heading: sec.heading };
      let buf = '';
      const flush = () => { if (buf.trim()) for (const w of windows(buf.trim())) chunks.push({ ...base, text: w }); buf = ''; };
      for (const p of sec.body.split(/\n{2,}/)) {
        if (buf && buf.length + p.length > 900) flush();
        buf += (buf ? '\n\n' : '') + p;
        if (buf.length >= 450) flush();
      }
      flush();
    }
  }
  cached = { key, chunks, toks: chunks.map((c) => terms(`${c.heading} ${c.text}`)) };
  return cached;
}

function snippetOf(text: string, q: string[]): string {
  const ss = sentencesOf(text);
  if (!ss.length) return clip(text, 320);
  let bi = 0, bs = -1;
  ss.forEach((s, i) => { const have = new Set(terms(s)); const sc = q.filter((t) => have.has(t)).length; if (sc > bs) { bs = sc; bi = i; } });
  return clip(ss.slice(bi, bi + 2).join(' '), 340);
}

export function rankTerms(idx: Index, q: string[], max = 6): Passage[] {
  const query = [...new Set(q)];
  const scores = bm25(idx.toks, query);
  return scores.map((score, i) => ({ score, i })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, max)
    .map(({ score, i }) => { const c = idx.chunks[i]; return { docId: c.docId, doc: c.doc, subject: c.subject, heading: c.heading, snippet: snippetOf(c.text, query), text: clip(c.text, 900), score: Math.round(score * 100) / 100 }; });
}

/** Los pasajes de tus documentos que mejor responden a una pregunta, con su origen. `stems` sirve para resaltar las palabras. */
export function searchDocs(docs: StudyDoc[], query: string, max = 6): { hits: Passage[]; stems: string[] } {
  const stems = [...new Set(terms(query))];
  return { hits: stems.length ? rankTerms(buildIndex(docs), stems, max) : [], stems };
}

// ───────────────────────── Tareas y enunciados ─────────────────────────
const NUM_ITEM = /^\s*(?:(?:question|pregunta|ejercicio|exercise|problem|problema|task|tarea|q)\s*)?(\d{1,2})\s*[.):\-]\s+(\S.*)$/i;

/** Parte un enunciado en sus apartados numerados (1., 2) , Pregunta 3:…). Sin numeración: por párrafos con «?» o verbo de tarea. */
export function splitAssignment(text: string): { n: string; text: string }[] {
  const lines = cleanText(text).split('\n');
  const items: { n: string; text: string }[] = [];
  let cur: { n: string; text: string } | null = null;
  for (const line of lines) {
    const m = line.match(NUM_ITEM);
    if (m) { cur = { n: m[1], text: m[2].trim() }; items.push(cur); }
    else if (cur && line.trim()) cur.text += '\n' + line.trim();
  }
  if (items.length) return items.map((i) => ({ ...i, text: i.text.slice(0, 1500) }));
  const paras = cleanText(text).split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length >= 12);
  const tasks = paras.filter((p) => /[?？]/.test(p) || SHAPES.some(([re]) => re.test(norm(p).slice(0, 160))));
  return (tasks.length ? tasks : [cleanText(text)]).filter(Boolean).map((p, i) => ({ n: String(i + 1), text: p.slice(0, 1500) }));
}

type Shape = () => string[];
// El orden importa: «compara y explica…» es una comparación
const SHAPES: [RegExp, Shape][] = [
  [/\b(compar\w*|contrast\w*|differenc\w*|distinguish\w*|contrasta\w*|diferencia\w*|distingue\w*)\b/, () => [
    T('Name the criteria you will compare (three or four are enough).'),
    T('For each criterion, say what is similar and what is different.'),
    T('Close with a conclusion: when is each option better?')]],
  [/\b(calculat\w*|comput\w*|solv\w*|prove|show that|calcula\w*|resuelv\w*|resuelve|demuestr\w*|determina\w*|halla\w*)\b/, () => [
    T('Write down the data you are given and what you are asked to find.'),
    T('Name the formula, rule or theorem you will use.'),
    T('Show every step with its units.'),
    T('Check that the result makes sense.')]],
  [/\b(analy[sz]\w*|evaluat\w*|discuss\w*|justif\w*|argu\w*|critiqu\w*|assess\w*|analiza\w*|evalua\w*|discute\w*|justifica\w*|argumenta\w*|critica\w*|valora\w*)\b/, () => [
    T('State your position or main claim in the first sentence.'),
    T('Support it with two or three arguments backed by evidence from your sources.'),
    T('Mention a counter-argument and answer it.'),
    T('Finish with a short conclusion.')]],
  [/\b(list\w*|enumerat\w*|name|identify|mention|lista\w*|enumera\w*|nombra\w*|identifica\w*|menciona\w*)\b/, () => [
    T('Give exactly as many items as the question asks for.'),
    T('Add one line of explanation for each item.')]],
  [/\b(defin\w*|what is|what are|que es|que son)\b/, () => [
    T('Give a clear definition in one sentence.'),
    T('Say what sets it apart from similar concepts.'),
    T('Close with a short example.')]],
  [/\b(explain\w*|describ\w*|outline\w*|summari[sz]\w*|why|how|explica\w*|describe\w*|resum\w*|por que|como)\b/, () => [
    T('Start with the main idea in one sentence.'),
    T('Explain how or why, step by step.'),
    T('Support it with an example or data from your notes.')]],
];
const DEFAULT_SHAPE: Shape = () => [
  T('Answer the question directly in your first sentence.'),
  T('Support it with evidence from your notes.'),
  T('Finish with a brief conclusion.')];

/** Cómo estructurar la respuesta según el verbo de la tarea (comparar, explicar, calcular…). */
export function taskShape(text: string): { verb: string; shape: string[] } {
  const n = norm(text).slice(0, 220);
  for (const [re, shape] of SHAPES) { const m = n.match(re); if (m) return { verb: m[1] ?? m[0], shape: shape() }; }
  return { verb: '', shape: DEFAULT_SHAPE() };
}

const TASK_WORDS = new Set(('explain describe define compare contrast discuss analyze analyse evaluate list enumerate identify justify calculate solve prove summarize summarise outline mention write question ' +
  'answer following between using based should would could which explica describe define compara discute analiza evalua enumera identifica justifica calcula resuelve demuestra resume menciona escribe pregunta ' +
  'responde siguiente siguientes entre usando segun apartado ejercicio exercise problem problema').split(' '));

/** Desglosa un enunciado: por cada apartado, cómo estructurar la respuesta, las ideas de tus apuntes que conviene cubrir y dónde están. */
export function analyzeAssignment(text: string, docs: StudyDoc[], maxPassages = 3): AssignItem[] {
  const idx = docs.length ? buildIndex(docs) : null;
  return splitAssignment(text).map((it) => {
    const q = terms(it.text).filter((t) => !TASK_WORDS.has(t));
    const passages = idx && q.length ? rankTerms(idx, q, maxPassages) : [];
    const mine = contentWords(it.text, 6, (w) => TASK_WORDS.has(w));
    const have = new Set(mine.map((w) => stem(norm(w))));
    const fromNotes = contentWords(passages.map((p) => p.text).join(' '), 12, (w) => TASK_WORDS.has(w) || have.has(stem(w))).slice(0, 6);
    const { verb, shape } = taskShape(it.text);
    return { n: it.n, text: it.text, verb, shape, ideas: [...mine, ...fromNotes], passages };
  });
}

/** Qué ideas (de tus apuntes y del enunciado) aparecen en tu borrador y cuáles faltan. */
export function coverage(answer: string, ideas: string[]): Coverage {
  const have = new Set(terms(answer));
  const hit: string[] = [], miss: string[] = [];
  for (const w of ideas) (have.has(stem(norm(w))) ? hit : miss).push(w);
  const words = answer.trim() ? answer.trim().split(/\s+/).length : 0;
  return { hit, miss, pct: ideas.length ? Math.round((100 * hit.length) / ideas.length) : 0, words };
}
