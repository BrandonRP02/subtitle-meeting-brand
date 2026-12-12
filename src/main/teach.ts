// Plan de clase SIN IA, a partir de TUS apuntes: objetivos, vocabulario, ideas clave, minuto a minuto, preguntas para hacer en clase
// (con su respuesta según tus apuntes), ticket de salida y tarea. No inventa contenido: ordena y reparte lo que ya escribiste.
// Lo que ve el alumnado (objetivos, preguntas) sale en el idioma de los apuntes; lo que lee quien enseña, en el de la interfaz.
import type { Audience, LessonPlan, LessonStep, LessonTopic } from '../shared';
import { contentWords, sentencesOf, splitSections, wordCount } from './docs';
import { buildQuiz, cardsFromDoc, definitionsIn, type StudyDoc } from './study';
import { norm, stem } from './search';
import { detectLang } from './text';
import { T } from '../i18n';
import { clip } from './util';

export const WPM = 130;                      // palabras por minuto al explicar en voz alta (con pausas para preguntar)
type Lang = 'en' | 'es';

// Frases dirigidas a la clase, en el idioma de los apuntes
const K = {
  en: {
    hook: (t: string) => `What do you already know about ${t}?`,
    define: (x: string) => `define ${x}`,
    ownWords: (x: string) => `explain ${x} in their own words`,
    example: (x: string) => `give an example of ${x}`,
    identify: (x: string) => `identify ${x} in a new example`,
    summarize: (x: string) => `summarize the main idea of ${x}`,
    compare: (a: string, b: string) => `compare ${a} with ${b}`,
    analyze: (x: string) => `analyze how ${x} works`,
    apply: (x: string) => `apply ${x} to a new situation`,
    task: (x: string) => `In your own words, explain ${x} and give one example.`,
    taskCompare: (a: string, b: string) => `Compare ${a} and ${b}: what do they have in common and how do they differ?`,
    another: (t: string) => `Can you give another example of ${t}?`,
    matter: (t: string) => `Why is it important to understand ${t}?`,
    diff: (a: string, b: string) => `What is the difference between ${a} and ${b}?`,
    hw1: (a: string, b: string) => `Write a short paragraph explaining ${a} and ${b} in your own words.`,
    hw2: (a: string) => `Find one example of ${a} outside the classroom and describe it.`,
  },
  es: {
    hook: (t: string) => `¿Qué saben ya sobre ${t}?`,
    define: (x: string) => `definir ${x}`,
    ownWords: (x: string) => `explicar ${x} con sus propias palabras`,
    example: (x: string) => `dar un ejemplo de ${x}`,
    identify: (x: string) => `identificar ${x} en un ejemplo nuevo`,
    summarize: (x: string) => `resumir la idea principal de ${x}`,
    compare: (a: string, b: string) => `comparar ${a} con ${b}`,
    analyze: (x: string) => `analizar cómo funciona ${x}`,
    apply: (x: string) => `aplicar ${x} a una situación nueva`,
    task: (x: string) => `Con tus palabras, explica ${x} y da un ejemplo.`,
    taskCompare: (a: string, b: string) => `Compara ${a} y ${b}: ¿qué tienen en común y en qué se diferencian?`,
    another: (t: string) => `¿Puede dar otro ejemplo de ${t}?`,
    matter: (t: string) => `¿Por qué es importante entender ${t}?`,
    diff: (a: string, b: string) => `¿Cuál es la diferencia entre ${a} y ${b}?`,
    hw1: (a: string, b: string) => `Escribe un párrafo breve que explique ${a} y ${b} con tus propias palabras.`,
    hw2: (a: string) => `Busca un ejemplo de ${a} fuera del aula y descríbelo.`,
  },
} as const;

// Palabras frecuentes que no son un concepto del tema
const NOISE = new Set(['because', 'almost', 'always', 'others', 'another', 'without', 'within', 'however', 'therefore', 'porque', 'ademas', 'tambien', 'cuando', 'donde', 'mientras', 'aunque', 'entonces', 'siempre', 'ejemplo', 'example']);
const EXAMPLE_RE = /(?<![\p{L}])(for example|for instance|such as|e\.g\.|por ejemplo|como por ejemplo|ejemplo:|example:)/iu;

interface Part { doc: string; heading: string; body: string }

/** Secciones de tus apuntes que pueden ser el tema de una clase. */
export function lessonTopics(docs: StudyDoc[]): LessonTopic[] {
  const out: LessonTopic[] = [];
  for (const d of docs) {
    if (d.kind !== 'notes') continue;
    splitSections(d.text, d.title).forEach((s, i) => {
      if (s.body.length >= 120) out.push({ id: `${d.id}#${i}`, docId: d.id, doc: d.title, subject: d.subject, heading: s.heading || d.title, words: wordCount(s.body) });
    });
  }
  return out;
}

function partsOf(docs: StudyDoc[], topic: string, capacityWords: number): Part[] | null {
  const all: (Part & { id: string })[] = [];
  for (const d of docs) {
    if (d.kind !== 'notes') continue;
    splitSections(d.text, d.title).forEach((s, i) => { if (s.body.length >= 80) all.push({ id: `${d.id}#${i}`, doc: d.title, heading: s.heading || d.title, body: s.body }); });
  }
  if (topic) { const p = all.find((x) => x.id === topic); return p ? [p] : null; }
  const out: Part[] = [];
  let words = 0;
  for (const p of all) { if (out.length && words >= capacityWords) break; out.push(p); words += wordCount(p.body); }
  return out.length ? out : null;
}

/** Las frases que más conceptos clave concentran (en el orden de los apuntes). */
function keySentences(text: string, keyTerms: string[], n: number, skip: Set<string>): string[] {
  const stems = new Set(keyTerms.map((t) => stem(norm(t))));
  const scored = sentencesOf(text).map((s, i) => ({ s, i })).filter((x) => x.s.length >= 40 && x.s.length <= 300 && !skip.has(norm(x.s))).map((x) => {
    const ws = new Set((x.s.match(/\p{L}[\p{L}\p{N}'’-]*/gu) ?? []).map((w) => stem(norm(w))));
    let hit = 0;
    for (const st of stems) if (ws.has(st)) hit++;
    return { ...x, score: hit / Math.sqrt(x.s.split(/\s+/).length) + (x.i === 0 ? 0.3 : 0) };
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, n).sort((a, b) => a.i - b.i).map((x) => x.s);
}

/** Reparte los minutos entre las fases; lo que sobra o falta del redondeo va a la explicación. */
function allocate(minutes: number): number[] {
  const w = minutes >= 30 ? [0.10, 0.05, 0.38, 0.20, 0.17, 0.10] : [0.12, 0.06, 0.44, 0.26, 0, 0.12];
  const m = w.map((x) => (x ? Math.max(1, Math.round(x * minutes)) : 0));
  m[2] = Math.max(1, m[2] + minutes - m.reduce((a, b) => a + b, 0));
  return m;
}

export interface LessonOpts { topic?: string; minutes: number; audience: Audience; subject?: string }

export function buildLesson(docs: StudyDoc[], o: LessonOpts): LessonPlan | null {
  const minutes = Math.min(180, Math.max(10, Math.round(o.minutes) || 45));
  const alloc = allocate(minutes);
  const parts = partsOf(docs, o.topic ?? '', alloc[2] * 90);
  if (!parts) return null;
  const text = parts.map((p) => p.body).join('\n\n');
  const lang: Lang = detectLang(text);
  const k = K[lang];
  const title = o.topic ? parts[0].heading : o.subject || parts[0].doc;
  const subject = o.subject || docs.find((d) => d.subject)?.subject || '';

  const defs = definitionsIn(text, 12);
  const keyTerms = contentWords(text, 12, (w) => NOISE.has(w)).slice(0, 10);
  const ideas = [...new Set([...defs.map((d) => d.term), ...keyTerms])].slice(0, 14);
  const defSentences = new Set(defs.map((d) => norm(d.sentence)));
  const examples = sentencesOf(text).filter((s) => EXAMPLE_RE.test(s) && s.length <= 260).slice(0, 2);
  const keySents = keySentences(text, keyTerms, 5, new Set([...defSentences, ...examples.map(norm)]));
  const figures = sentencesOf(text).filter((s) => /\d/.test(s) && s.length >= 30 && s.length <= 200 && !defSentences.has(norm(s))).slice(0, 2);

  // Términos del tema: primero lo que tus apuntes definen, luego las palabras más repetidas
  const pool = [...new Set([...defs.map((d) => d.term), ...keyTerms])];
  const [p1 = title, p2 = p1, p3 = p2, p4 = p3] = pool;
  const focus = parts.length === 1 ? parts[0].heading : title;
  const objectives = (o.audience === 'beginners'
    ? [k.define(p1), p2 !== p1 ? k.define(p2) : '', k.ownWords(p3), k.identify(p4)]
    : o.audience === 'advanced'
      ? [k.ownWords(p1), p1 !== p2 ? k.compare(p1, p2) : '', k.analyze(p3), k.apply(p1)]
      : [k.define(p1), k.ownWords(p2), k.example(p3), k.summarize(focus)]
  ).filter(Boolean);

  // Material de práctica: las tarjetas que salen de los propios apuntes
  const cards = cardsFromDoc({ id: 'lesson', title, subject, kind: 'notes', text });
  const defCards = cards.filter((c) => c.type === 'def'), clozes = cards.filter((c) => c.type === 'cloze'), topics = cards.filter((c) => c.type === 'topic');
  const checks = [
    ...defCards.slice(0, 3).map((c) => ({ q: c.front, a: c.short ?? c.back })),
    ...clozes.slice(0, 2).map((c) => ({ q: c.front, a: c.back })),
    ...topics.slice(0, 2).map((c) => ({ q: c.front, a: clip(c.back, 220) })),
  ].slice(0, 8);
  const exit = buildQuiz(cards, 4).map((q) => ({ q: q.prompt, options: q.options, answer: q.answer, explain: q.explain }));

  // Minuto a minuto
  const hook = figures[0] ? T('Open with this fact from your notes: «{x}»', { x: clip(figures[0], 200) }) : T('Ask the class: «{q}»', { q: k.hook(focus) });
  const direct: string[] = [
    ...defs.slice(0, 4).map((d) => T('Introduce «{term}»: {def}', { term: d.term, def: clip(d.def, 160) })),
    ...keySents.map((s) => T('Explain: {x}', { x: clip(s, 240) })),
    ...examples.map((s) => T('Example from your notes: {x}', { x: clip(s, 240) })),
    T('Pause after each idea and check understanding with one question from the list below.'),
  ];
  const guided: string[] = [
    ...clozes.slice(0, 3).map((c) => T('Read aloud and let the class complete: «{front}» (answer: {back})', { front: clip(c.front, 200), back: c.back })),
    ...(clozes.length ? [] : defs.slice(0, 2).map((d) => T('Ask the class to define «{term}» before you reveal the definition.', { term: d.term }))),
    T('Work one example together on the board before they try it alone.'),
  ];
  const independent = [
    T('Pairs or groups: «{prompt}»', { prompt: k.task(p1) }),
    ...(p1 !== p2 ? [T('Pairs or groups: «{prompt}»', { prompt: k.taskCompare(p1, p2) })] : []),
    T('Walk around and note the misunderstandings you hear.'),
  ];
  const wrap = [
    T('Recap the key terms: {list}.', { list: ideas.slice(0, 6).join(', ') }),
    ...(exit.length ? [T('Hand out the exit ticket (about {n} minutes) and collect it as they leave.', { n: 3 })] : []),
    T('Say what comes next and assign the follow-up.'),
  ];
  const phases: [string, string[]][] = [
    [T('Warm-up'), [hook, T('Let students answer in pairs for a minute, then collect two or three answers.')]],
    [T('Present the objectives'), [T('Write the {n} objectives on the board and read them aloud.', { n: objectives.length })]],
    [T('Direct instruction'), direct],
    [T('Guided practice'), guided],
    [T('Independent practice'), independent],
    [T('Wrap-up'), wrap],
  ];
  const steps: LessonStep[] = phases.map(([phase, points], i) => ({ phase, points, minutes: alloc[i] })).filter((s) => s.minutes > 0);

  const studentQs = [
    pool[0] ? k.another(pool[0]) : '', pool[0] ? k.matter(pool[0]) : '',
    pool[0] && pool[1] ? k.diff(pool[0], pool[1]) : '', pool[2] ? k.another(pool[2]) : '', pool[1] ? k.matter(pool[1]) : '',
  ].filter(Boolean);
  const homework = pool[0] ? [pool[1] ? k.hw1(pool[0], pool[1]) : '', k.hw2(pool[0])].filter(Boolean) : [];

  const words = wordCount(text), spoken = Math.max(1, Math.round(words / WPM)), directMin = alloc[2];
  return {
    title, subject, minutes, audience: o.audience, objectives, steps,
    vocabulary: defs.slice(0, 10).map((d) => ({ term: d.term, def: clip(d.def, 200) })),
    checks, exit, studentQs, homework,
    sources: [...new Set(parts.map((p) => (p.heading === p.doc ? p.doc : `${p.doc} › ${p.heading}`)))],
    ideas,
    fit: { words, spoken, direct: directMin, verdict: spoken > directMin * 1.3 ? 'long' : spoken < directMin * 0.5 ? 'short' : 'ok' },
  };
}

/** El plan como documento Markdown (para copiar, imprimir o guardar). */
export function lessonMarkdown(p: LessonPlan): string {
  const aud = p.audience === 'beginners' ? T('Beginners') : p.audience === 'advanced' ? T('Advanced') : T('General audience');
  const L: string[] = [`# ${T('Lesson plan: {title}', { title: p.title })}`, '', `*${[p.subject, T('{n} min', { n: p.minutes }), aud].filter(Boolean).join(' · ')}*`, ''];
  if (p.objectives.length) L.push(`## ${T('Objectives')}`, '', T('By the end of the lesson, students will be able to:'), '', ...p.objectives.map((x) => `- ${x}`), '');
  L.push(`## ${T('Timeline')}`, '');
  p.steps.forEach((s, i) => L.push(`### ${i + 1}. ${s.phase} (${T('{n} min', { n: s.minutes })})`, '', ...s.points.map((x) => `- ${x}`), ''));
  if (p.vocabulary.length) L.push(`## ${T('Vocabulary')}`, '', ...p.vocabulary.map((v) => `- **${v.term}**: ${v.def}`), '');
  if (p.checks.length) L.push(`## ${T('Questions to ask during the lesson')}`, '', ...p.checks.map((c, i) => `${i + 1}. ${c.q}\n   - *${T('Answer')}: ${c.a}*`), '');
  if (p.exit.length) {
    L.push(`## ${T('Exit ticket')}`, '');
    p.exit.forEach((q, i) => L.push(`${i + 1}. ${q.q}`, ...q.options.map((o, j) => `   - ${'abcd'[j] ?? j + 1}) ${o}`), ''));
    L.push(`**${T('Answer key')}:** ${p.exit.map((q, i) => `${i + 1}${'abcd'[q.answer] ?? q.answer + 1}`).join(' · ')}`, '');
  }
  if (p.studentQs.length) L.push(`## ${T('Questions students may ask')}`, '', ...p.studentQs.map((x) => `- ${x}`), '');
  if (p.homework.length) L.push(`## ${T('Follow-up tasks')}`, '', ...p.homework.map((x) => `- ${x}`), '');
  if (p.sources.length) L.push(`## ${T('Sources')}`, '', ...p.sources.map((x) => `- ${x}`), '');
  return L.join('\n').trim() + '\n';
}
