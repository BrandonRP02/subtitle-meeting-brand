// Evaluador de respuestas de entrevista SIN IA: una lista de comprobaciones deterministas (estructura STAR, cifras,
// ideas clave, muletillas, longitud…) en español e inglés. No juzga si lo que cuentas es verdad ni si es bueno:
// revisa la forma, que es lo que más se puede entrenar con reglas.
import type { Check, Feedback, Question } from '../shared';
import { norm, terms } from './search';
import { T } from '../i18n';
import { clamp, escapeRe } from './util';
import { keyLabel } from '../key-labels';

type Lang = 'en' | 'es';

const count = (re: RegExp, s: string) => (s.match(re) ?? []).length;

// ---------- Léxicos (texto ya normalizado: minúsculas y sin tildes) ----------
const HEDGES = ['um', 'uh', 'uhm', 'erm', 'you know', 'kind of', 'sort of', 'i guess', 'i suppose', 'maybe', 'probably', 'a bit', 'a little bit', 'basically', 'actually',
  'literally', 'honestly', 'stuff', 'things like that', 'eh', 'em', 'o sea', 'como que', 'digamos', 'basicamente', 'literalmente', 'la verdad', 'tal vez', 'quizas',
  'quiza', 'mas o menos', 'un poco', 'supongo', 'cosas asi'];
const HEDGE_RE = new RegExp(`(?<![a-z])(${HEDGES.slice().sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![a-z])`, 'g');

const SIGNPOSTS = new RegExp('(?<![a-z])(first|second|third|then|next|finally|because|for example|for instance|as a result|therefore|however|primero|segundo|tercero|luego|despues|finalmente|porque|por ejemplo|por eso|sin embargo|ademas|en primer lugar)(?![a-z])', 'g');
const EXAMPLE_RE = /(?<![a-z])(for example|for instance|such as|e\.g|por ejemplo|una vez|one time|last (?:week|month|year)|el (?:mes|ano) pasado|en mi (?:ultimo|anterior)|at my (?:last|previous))(?![a-z])/;

const S_RE = /(?<![a-z])(when|while|during|last year|in my (?:previous|last|current|first) (?:job|role|company|position|team)|at my (?:previous|last|current) (?:job|company)|the situation|the context|our team was|we were|i was working|the project|cuando|mientras|durante|el ano pasado|en mi (?:anterior|ultimo|ultima|actual|primer|primera) (?:trabajo|empleo|puesto|empresa|equipo)|la situacion|el contexto|estabamos|trabajaba|el proyecto|hace \w+ (?:anos|meses))(?![a-z])/;
const T_RE = /(?<![a-z])(my goal|my task|my role|my job was|i was responsible|i was asked|i needed to|i had to|we needed|the goal was|the objective|the challenge|mi objetivo|mi tarea|mi rol|mi trabajo era|era responsable|me pidieron|tenia que|tuve que|necesitaba|el objetivo|el reto|el desafio|debia)(?![a-z])/;
const R_RE = /(?<![a-z])(result|resulted|as a result|outcome|achieved|increased|reduced|decreased|improved|saved|delivered|launched|grew|ended up|in the end|we won|was able to|managed to|resultado|resulto|como resultado|logre|logramos|conseguimos|aumento|aumente|reduje|redujo|mejore|mejoro|ahorre|ahorramos|entregue|entregamos|lance|lanzamos|al final|finalmente|termino)(?![a-z])/;
const EN_ACT = /(?<![a-z])i (?:led|built|created|implemented|decided|organi[sz]ed|proposed|analy[sz]ed|negotiated|wrote|designed|developed|set up|contacted|talked|spoke|asked|called|met|planned|started|fixed|solved|tested|reviewed|presented|trained|coordinated|mentored|suggested|took|made|worked|helped|prepared|automated|refactored|documented|delegated|scheduled|researched|learned|improved|reduced|increased|launched|managed|handled|identified|noticed|reached|shared|listened|focused|prioriti[sz]ed|simplified|migrated|deployed|resolved)(?![a-z])/g;
const EN_ACT_GENERIC = /(?<![a-z])i (?!was\b|had\b|felt\b|needed\b|wanted\b)[a-z]{3,}ed(?![a-z])/g;
const ES_IRREG = /(?<![a-z])(hice|puse|dije|fui|pude|tuve|vine|supe|quise|traje|me reuni|me comunique)(?![a-z])/g;
const ES_PRETERITE = /(?<![\p{L}])\p{L}{3,}[éí](?![\p{L}])/gu; // implementé, decidí, lideré…
const NOT_PRETERITE = new Set(['aqui', 'alli', 'porque', 'cafe', 'comite', 'canape', 'bebe']);
const YEAR = /^(?:19[5-9]\d|20\d\d)$/;
const NUM_WORDS = /(?<![a-z])(doubled|tripled|halved|twice|duplique|duplicamos|triplicamos|triplique|la mitad)(?![a-z])/g;

/** Rangos de palabras razonables (hablando, ~130 palabras por minuto). */
const RANGE = { star: [110, 320], intro: [50, 230], situational: [70, 260], thinking: [70, 260], closing: [25, 180] } as const;
const rangeOf = (q: Question): readonly [number, number] => (q.star ? RANGE.star : q.cat in RANGE ? RANGE[q.cat as keyof typeof RANGE] : RANGE.situational);

function firstPerson(orig: string, n: string) {
  const preterite = (orig.toLowerCase().match(ES_PRETERITE) ?? []).filter((w) => !NOT_PRETERITE.has(norm(w))).length;
  const irregular = count(ES_IRREG, n);
  const me = count(/(?<![a-z])(i|my|yo|mi|mis)(?![a-z])/g, n) + preterite + irregular;
  const we = count(/(?<![a-z])(we|our|nosotros|nosotras|nuestro|nuestra|nuestros|nuestras)(?![a-z])/g, n) + count(/(?<![a-z])[a-z]{3,}(?:amos|imos)(?![a-z])/g, n);
  return { me, we, actions: count(EN_ACT, n) + count(EN_ACT_GENERIC, n) + preterite + irregular };
}

/** Qué ideas clave (de las `keys` de la pregunta) aparecen en la respuesta. Cada idea admite varias formas ("team|equipo"). */
export function coverageOf(answer: string, keys: string[], ui: Lang): { hits: string[]; misses: string[] } {
  const have = new Set(terms(answer));
  const hits: string[] = [], misses: string[] = [];
  for (const k of keys) {
    const parts = k.split('|');
    const label = keyLabel(k, ui);                          // bien escrita (las claves guardan raíces sin tildes)
    const plain = norm(answer);
    // "c#", ".net"…: sin raíz que buscar, se busca el texto tal cual
    const found = parts.some((p) => { const t = terms(p); return t.length ? t.every((s) => have.has(s)) : plain.includes(norm(p)); });
    (found ? hits : misses).push(label);
  }
  return { hits, misses };
}

export function analyze(answer: string, q: Question, ui: Lang): Feedback {
  const orig = answer.trim();
  const words = orig ? orig.split(/\s+/).length : 0;
  const empty: Feedback = { score: 0, words, sentences: 0, numbers: 0, checks: [], hits: [], misses: [], hedges: [] };
  if (words < 3) return { ...empty, checks: [{ id: 'empty', ok: false, points: 0, max: 100, msg: T('Write your answer first.') }] };

  const n = norm(orig);
  const sentences = orig.split(/[.!?…]+(?:\s|$)/).filter((s) => s.trim().split(/\s+/).length >= 3).length;
  const numbers = (orig.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((x) => !YEAR.test(x)).length + count(NUM_WORDS, n);
  const hedges = [...new Set(n.match(HEDGE_RE) ?? [])];
  const hedgeCount = count(HEDGE_RE, n);
  const fp = firstPerson(orig, n);
  const { hits, misses } = coverageOf(orig, q.keys, ui);
  const cov = q.keys.length ? hits.length / q.keys.length : 1;
  const [min, max] = rangeOf(q);
  const checks: Check[] = [];
  const add = (id: string, max: number, frac: number, okMsg: string, badMsg: string, okAt = 0.999) => {
    const f = clamp(frac);
    checks.push({ id, ok: f >= okAt, points: Math.round(max * f), max, msg: f >= okAt ? okMsg : badMsg });
  };

  // Longitud: completa dentro del rango; baja de forma gradual al quedarse corto o pasarse
  const lenFrac = words < min ? words / min : words > max ? Math.max(0.4, 1 - (words - max) / max) : 1;
  const lenMax = q.star ? 15 : 20;
  const lenBad = words < min ? T('Too short ({n} words). Aim for {min}–{max}.', { n: words, min, max }) : T('A bit long ({n} words). Aim for {min}–{max}.', { n: words, min, max });
  add('length', lenMax, lenFrac, T('Good length ({n} words).', { n: words }), lenBad);

  let star: Feedback['star'];
  if (q.star) {
    star = { s: S_RE.test(n), t: T_RE.test(n), a: fp.actions >= 2, r: R_RE.test(n) || numbers > 0 };
    add('s', 10, star.s ? 1 : 0, T('Situation: you set the scene.'), T('Situation: say when and where it happened.'));
    add('t', 10, star.t ? 1 : 0, T('Task: your goal or responsibility is clear.'), T('Task: say what you were responsible for or trying to achieve.'));
    add('a', 15, fp.actions / 3, T('Action: you describe what you did.'), T('Action: describe the steps YOU took ("I decided…", "I built…").'), 0.66);
    add('r', 15, star.r ? 1 : 0, T('Result: you say how it ended.'), T('Result: say how it ended and what changed.'));
    add('numbers', 10, numbers > 0 ? 1 : 0, T('You quantified the result (numbers, percentages, amounts).'), T('Add a number: how much, how many or how long?'));
    add('owner', 10, fp.me >= 2 && fp.me >= fp.we ? 1 : 0, T('You say what YOU did.'), T('Say "I" more than "we": they want to know what you did.'));
    add('keys', 10, cov / 0.6, T('Key ideas covered: {list}.', { list: hits.slice(0, 5).join(', ') }), T('Ideas you could add: {list}.', { list: misses.slice(0, 4).join(', ') }));
    add('hedges', 5, hedgeCount <= Math.max(1, Math.floor(words / 60)) ? 1 : 0, T('Confident wording.'), T('Cut hedges and fillers: {list}.', { list: hedges.slice(0, 4).join(', ') }));
  } else {
    add('keys', 35, cov / 0.6, T('Key ideas covered: {list}.', { list: hits.slice(0, 5).join(', ') }), T('Ideas you could add: {list}.', { list: misses.slice(0, 4).join(', ') }));
    add('structure', 15, count(SIGNPOSTS, n) >= 2 || sentences >= 4 ? 1 : 0, T('Clear structure.'), T('Signpost your answer: "first… then… finally…" or "because…".'));
    add('specific', 10, numbers > 0 || EXAMPLE_RE.test(n) ? 1 : 0, T('You give a concrete example or detail.'), T('Add a concrete example ("for example…") or a number.'));
    add('owner', 10, fp.me >= 1 && fp.me >= fp.we ? 1 : 0, T('You say what YOU did.'), T('Say "I" more than "we": they want to know what you did.'));
    add('hedges', 10, hedgeCount <= Math.max(1, Math.floor(words / 60)) ? 1 : 0, T('Confident wording.'), T('Cut hedges and fillers: {list}.', { list: hedges.slice(0, 4).join(', ') }));
  }

  const score = Math.min(100, checks.reduce((a, c) => a + c.points, 0));
  return { score, words, sentences, numbers, checks, hits, misses, hedges, ...(star ? { star } : {}) };
}
