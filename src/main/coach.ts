// Entrenador de reuniones SIN IA: mide tus hábitos al hablar (tiempo de palabra, muletillas, preguntas, interrupciones, compromisos con fecha,
// cierre) en las transcripciones que ya tienes guardadas, y da consejos con reglas. Además prepara la agenda de una reunión.
// Solo cuenta lo que dijiste tú («me»); no juzga el contenido, solo cómo lo dices.
import type { AgendaPlan, CoachOverview, CoachRow, CoachStats, CoachTips, Meeting, Segment } from '../shared';
import { norm } from './search';
import { sentencesOf, wordCount } from './docs';
import { T } from '../i18n';

const SPEAK_WPM = 140;                                  // si un segmento no trae tiempos, se estima por sus palabras
const MIN_WORDS = 30;                                   // con menos palabras tuyas no hay muestra que medir
type Lang = 'en' | 'es';

const phrases = (list: string[]) => new RegExp(`(?<![a-z])(${list.slice().sort((a, b) => b.length - a.length).join('|')})(?![a-z])`, 'g');

// Los textos se comparan ya normalizados (minúsculas, sin acentos)
const FILLERS = phrases(['um', 'uh', 'uhm', 'umm', 'erm', 'er', 'ehm', 'eh', 'you know', 'i mean', 'sort of', 'kind of', 'basically', 'literally', 'o sea', 'digamos', 'como que', 'basicamente', 'literalmente', 'tipo que']);
const HEDGES = phrases(['maybe', 'perhaps', 'i think', 'i guess', 'i suppose', 'i feel like', 'not sure', 'probably', 'just', 'sorry', 'a bit', 'a little', 'might', 'quizas', 'quiza', 'tal vez', 'creo que', 'supongo', 'no se si', 'solo queria', 'solo quiero', 'un poco', 'a lo mejor', 'me parece que', 'perdon', 'disculpa']);
const QUESTION_OPEN = /^(?:so |and |but |entonces |y |pero )?(?:what|why|how|when|where|who|which|could you|can you|would you|do you|did you|are you|is there|does it|will you|should we|que|como|cuando|donde|quien|quienes|cual|cuales|por que|puedes|puede|podrias|podria|tienes|tiene|hay|crees|piensas|estas de acuerdo)(?![a-z])/;
const PROMISE = /(?<![a-z])(i'?ll|i will|i can send|i can take|let me|i'm going to|i am going to|i'll take|i can do|i can check|i can share|yo lo hago|yo me encargo|me encargo|me ocupo|lo envio|te lo mando|te lo envio|te mando|te envio|lo reviso|lo preparo|lo hago|voy a (?:enviar|mandar|revisar|preparar|hacer|escribir|hablar|llamar|compartir|preguntar|probar|ver)|lo vemos yo)(?![a-z])/;
const DATED = /(?<![a-z])(today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|next week|this week|end of (?:the )?(?:day|week|month)|eod|eow|by (?:the )?\w+|before \w+|hoy|manana|esta noche|lunes|martes|miercoles|jueves|viernes|proxima semana|esta semana|fin de semana|fin de mes|antes de|para el|para la|el (?:lunes|martes|miercoles|jueves|viernes)|\d{1,2}[/-]\d{1,2}|\d{1,2} (?:de )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ene|abr|ago|dic)\w*|in (?:an hour|\d+ (?:minutes|hours|days)|a couple of days)|en (?:una hora|\d+ (?:minutos|horas|dias)))(?![a-z])/;
const CLOSING = /(?<![a-z])(to sum up|to summarize|to summarise|in summary|to recap|let me recap|let me summarize|next steps|action items|so we agreed|so we decided|so the plan is|to wrap up|before we finish|para resumir|en resumen|resumiendo|recapitulando|proximos pasos|acuerdos|quedamos en|entonces quedamos|para cerrar|antes de terminar|el plan es)(?![a-z])/;

const count = (re: RegExp, s: string) => (s.match(re) ?? []).length;
const dur = (s: Segment): number => (s.start != null && s.end != null && s.end > s.start && s.end - s.start < 600_000 ? (s.end - s.start) / 1000 : (wordCount(s.text) * 60) / SPEAK_WPM);

function questionsIn(text: string): number {
  const marks = count(/\?/g, text);
  if (marks) return marks;
  return QUESTION_OPEN.test(norm(text).trim()) ? 1 : 0;
}

/** Hábitos de una reunión (solo lo que dijiste tú). null si hablaste muy poco como para medir algo. */
export function meetingStats(m: Pick<Meeting, 'segments' | 'startedAt' | 'endedAt'>): CoachStats | null {
  const segs = (m.segments ?? []).filter((s) => s.text?.trim());
  const mine = segs.filter((s) => s.source === 'me');
  const words = mine.reduce((a, s) => a + wordCount(s.text), 0);
  if (words < MIN_WORDS) return null;

  const myTime = mine.reduce((a, s) => a + dur(s), 0);
  const otherTime = segs.filter((s) => s.source !== 'me').reduce((a, s) => a + dur(s), 0);
  const last = segs[segs.length - 1];
  const span = m.endedAt && m.endedAt > m.startedAt ? (m.endedAt - m.startedAt) / 1000 : last?.end ? last.end / 1000 : myTime + otherTime;
  const minutes = Math.max(1, Math.round(Math.max(span, myTime + otherTime) / 60));

  // Tus intervenciones seguidas: un cambio de persona o una pausa larga las separa
  let turns = 0, longest = 0, run = 0, prev: Segment | undefined;
  for (const s of segs) {
    if (s.source !== 'me') { prev = s; run = 0; continue; }
    const gap = prev && prev.source === 'me' && prev.end != null && s.start != null ? (s.start - prev.end) / 1000 : 0;
    if (!prev || prev.source !== 'me' || gap > 6) { turns++; run = 0; }
    run += dur(s) + Math.max(0, gap);
    longest = Math.max(longest, run);
    prev = s;
  }

  let interrupted = 0;
  segs.forEach((s, i) => {
    const p = segs[i - 1];
    if (s.source === 'me' && p && p.source !== 'me' && s.start != null && p.end != null && p.start != null && s.start > p.start && s.start < p.end - 500) interrupted++;
  });

  const text = mine.map((s) => norm(s.text)).join(' \n ');
  const fillerHits = text.match(FILLERS) ?? [];
  const hedgeHits = text.match(HEDGES) ?? [];
  let commitments = 0, dated = 0;
  for (const s of mine) {
    for (const sentence of sentencesOf(s.text)) {                  // cada frase con una promesa cuenta; con fecha si esa misma frase la trae
      const n = norm(sentence);
      if (PROMISE.test(n)) { commitments++; if (DATED.test(n)) dated++; }
    }
  }
  const tail = segs.slice(-Math.max(4, Math.ceil(segs.length * 0.15)));
  const topFillers = [...fillerHits.reduce((m2, w) => m2.set(w, (m2.get(w) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);

  return {
    minutes, words,
    talkShare: Math.round((myTime / Math.max(1, myTime + otherTime)) * 100),
    wpm: myTime >= 10 ? Math.round(words / (myTime / 60)) : 0,
    turns, longest: Math.round(longest),
    questions: mine.reduce((a, s) => a + questionsIn(s.text), 0),
    fillers: Math.round((fillerHits.length / words) * 1000) / 10,
    fillerList: topFillers,
    hedges: Math.round((hedgeHits.length / words) * 1000) / 10,
    interrupted, commitments, dated,
    closing: tail.some((s) => s.source === 'me' && CLOSING.test(norm(s.text))),
    others: otherTime > 0,
  };
}

const avg = (xs: number[], w: number[]) => { const t = w.reduce((a, b) => a + b, 0); return t ? xs.reduce((a, x, i) => a + x * w[i], 0) / t : 0; };

/** Consejos a partir de una o varias reuniones: lo que ya haces bien y lo que conviene trabajar (con reglas fijas, sin IA). */
export function coachTips(list: CoachStats[]): CoachTips {
  const good: string[] = [], work: string[] = [];
  if (!list.length) return { good, work };
  const n = list.length;
  const words = list.map((s) => s.words);
  const withOthers = list.filter((s) => s.others);
  const share = withOthers.length ? Math.round(avg(withOthers.map((s) => s.talkShare), withOthers.map((s) => s.minutes))) : 0;
  const wpm = Math.round(avg(list.filter((s) => s.wpm).map((s) => s.wpm), list.filter((s) => s.wpm).map((s) => s.words)));
  const fill = avg(list.map((s) => s.fillers), words), hedge = avg(list.map((s) => s.hedges), words);
  const longest = Math.max(...list.map((s) => s.longest));
  const minutes = list.reduce((a, s) => a + s.minutes, 0);
  const questions = list.reduce((a, s) => a + s.questions, 0);
  const interrupted = list.reduce((a, s) => a + s.interrupted, 0);
  const commitments = list.reduce((a, s) => a + s.commitments, 0), dated = list.reduce((a, s) => a + s.dated, 0);
  const long = list.filter((s) => s.minutes >= 10 && s.others);
  const closed = long.filter((s) => s.closing).length;
  const topFillers = [...new Set(list.flatMap((s) => s.fillerList))].slice(0, 4).join(', ');

  if (share) {
    if (share > 65) work.push(T('You spoke {n}% of the time. Hold back: ask for opinions and let silences work.', { n: share }));
    else if (share < 15) work.push(T('You spoke only {n}% of the time. Prepare one or two points before each meeting so your voice is heard.', { n: share }));
    else good.push(T('Balanced talking time ({n}% yours).', { n: share }));
  }
  if (wpm > 175) work.push(T('You speak fast ({n} words per minute). Aim for 130–160 and pause after the key point.', { n: wpm }));
  else if (wpm >= 100) good.push(T('A clear pace ({n} words per minute).', { n: wpm }));
  if (longest > 90) work.push(T('Your longest turn lasted {n} seconds. Cut long answers into pieces and check in with a question.', { n: longest }));
  if (fill > 4) work.push(T('Fillers: {n} per 100 words ({list}). Replace them with a short pause.', { n: Math.round(fill * 10) / 10, list: topFillers || '—' }));
  else good.push(T('Few fillers ({n} per 100 words).', { n: Math.round(fill * 10) / 10 }));
  if (hedge > 4) work.push(T('Softening words are {n} per 100 words («maybe», «I think», «just», «sorry»). State your point first and then add any doubt.', { n: Math.round(hedge * 10) / 10 }));
  else if (words.reduce((a, b) => a + b, 0) >= 200) good.push(T('You sound direct: few softening words.'));
  if (minutes >= 15 && withOthers.length) {
    if (questions === 0) work.push(T('You asked no questions. Asking one open question per topic invites others in.'));
    else if (questions / minutes >= 0.1) good.push(T('You ask questions ({n} in total): that keeps the conversation open.', { n: questions }));
  }
  if (interrupted >= Math.max(2, n)) work.push(T('You started talking over someone {n} times. Wait for the end of the sentence and then answer.', { n: interrupted }));
  if (commitments >= 2 && dated / commitments < 0.5) work.push(T('Only {a} of your {b} commitments had a date. Add «by Friday» or a time to every promise.', { a: dated, b: commitments }));
  else if (commitments >= 2) good.push(T('Your commitments come with a date ({a} of {b}).', { a: dated, b: commitments }));
  if (long.length) {
    if (closed < long.length / 2) work.push(T('In {a} of {b} longer meetings you did not close with a recap. Finish with: decisions, who does what, by when.', { a: long.length - closed, b: long.length }));
    else good.push(T('You close meetings with a recap or next steps.'));
  }
  return { good, work };
}

/** Resumen de tus últimas reuniones: una fila por reunión (con sus consejos) y los hábitos de conjunto. */
export function coachOverview(meetings: Meeting[], max = 12): CoachOverview {
  const rows: CoachRow[] = [];
  let skipped = 0;
  for (const m of meetings.slice().sort((a, b) => b.startedAt - a.startedAt)) {
    if (rows.length >= max) break;
    const stats = meetingStats(m);
    if (!stats) { skipped++; continue; }
    rows.push({ id: m.id, title: m.topic || m.title, startedAt: m.startedAt, stats, tips: coachTips([stats]) });
  }
  return { meetings: rows, habits: coachTips(rows.map((r) => r.stats)), skipped };
}

// ───────────────────────── Preparar una reunión ─────────────────────────
export type MeetingKind = 'decision' | 'status' | 'brainstorm' | 'oneonone';

const A = {
  en: {
    open: (goal: string, mins: number) => `Thanks for joining. The goal of this meeting is: ${goal}. We have ${mins} minutes.`,
    agenda: (topics: string[]) => `We will cover: ${topics.join('; ')}.`,
    rule: 'I will keep us on time and write down decisions and owners.',
    opening: 'Opening: goal, agenda and how long it will take',
    wrap: 'Wrap-up: decisions, owners and dates',
    roles: ['Facilitator: keeps time and the agenda', 'Note-taker: writes down decisions and actions', 'Decision maker: confirms what was decided'],
    close: ['Read back every decision out loud', 'Each action has one owner and a date', 'What was left open and who follows it up', 'Agree when you will meet again or where the notes will be shared'],
    note: {
      decision: (i: number) => (i === 0 ? 'Owner states the decision needed and the options (2 min), then discuss and decide.' : 'State the options, discuss, decide, and write down who will do what.'),
      status: () => 'Short update by the owner: what is done, what is next, what is blocked.',
      brainstorm: () => 'Write ideas silently for 2 minutes, share them, then group and choose the best two.',
      oneonone: () => 'Their agenda first, then yours. Ask what would help and agree one next step.',
    },
    qs: { decision: ['What would change your mind?', 'What is the risk if we wait?', 'Who needs to agree before we can go ahead?'], status: ['What is blocking you and who can help?', 'Is the date still realistic?'], brainstorm: ['What would we do if we had no constraints?', 'What is the smallest first step?'], oneonone: ['What is going well and what is getting in your way?', 'What support do you need from me?'] },
  },
  es: {
    open: (goal: string, mins: number) => `Gracias por venir. El objetivo de esta reunión es: ${goal}. Tenemos ${mins} minutos.`,
    agenda: (topics: string[]) => `Vamos a ver: ${topics.join('; ')}.`,
    rule: 'Yo cuido el tiempo y apunto las decisiones y los responsables.',
    opening: 'Apertura: objetivo, agenda y cuánto va a durar',
    wrap: 'Cierre: decisiones, responsables y fechas',
    roles: ['Moderación: cuida el tiempo y la agenda', 'Actas: apunta decisiones y tareas', 'Quien decide: confirma lo acordado'],
    close: ['Leer en voz alta cada decisión', 'Cada tarea tiene un responsable y una fecha', 'Qué quedó abierto y quién le da seguimiento', 'Acordar cuándo se vuelven a reunir o dónde se comparten las notas'],
    note: {
      decision: (i: number) => (i === 0 ? 'Quien lo lleva expone la decisión necesaria y las opciones (2 min); luego se discute y se decide.' : 'Plantear las opciones, discutir, decidir y apuntar quién hace qué.'),
      status: () => 'Actualización breve de quien lo lleva: qué está hecho, qué sigue y qué está bloqueado.',
      brainstorm: () => 'Escribir ideas en silencio 2 minutos, compartirlas, agruparlas y elegir las dos mejores.',
      oneonone: () => 'Primero su agenda y luego la tuya. Pregunta qué le ayudaría y acordad un siguiente paso.',
    },
    qs: { decision: ['¿Qué te haría cambiar de opinión?', '¿Cuál es el riesgo de esperar?', '¿Quién tiene que estar de acuerdo para seguir adelante?'], status: ['¿Qué te está frenando y quién puede ayudar?', '¿Sigue siendo realista la fecha?'], brainstorm: ['¿Qué haríamos si no tuviéramos restricciones?', '¿Cuál es el primer paso más pequeño?'], oneonone: ['¿Qué va bien y qué se te está atravesando?', '¿Qué apoyo necesitas de mí?'] },
  },
} as const;

export interface AgendaOpts { goal: string; topics: string[]; minutes: number; kind: MeetingKind; lang: Lang }

/** Agenda con tiempos para cada punto, frases para abrir, roles, preguntas útiles y lista de cierre. */
export function buildAgenda(o: AgendaOpts): AgendaPlan {
  const t = A[o.lang === 'es' ? 'es' : 'en'];
  const minutes = Math.min(240, Math.max(10, Math.round(o.minutes) || 30));
  const topics = o.topics.map((x) => x.trim()).filter(Boolean).slice(0, 8);
  const goal = o.goal.trim() || (o.lang === 'es' ? 'alinearnos y salir con acuerdos claros' : 'align and leave with clear agreements');
  const kind: MeetingKind = (['decision', 'status', 'brainstorm', 'oneonone'] as const).includes(o.kind) ? o.kind : 'decision';
  const open = Math.min(5, Math.max(1, Math.round(minutes * 0.08))), wrap = Math.min(10, Math.max(2, Math.round(minutes * 0.12)));
  const body = Math.max(topics.length || 1, minutes - open - wrap);
  const names = topics.length ? topics : [o.lang === 'es' ? 'Tema principal' : 'Main topic'];
  const each = Math.floor(body / names.length);
  const items = [
    { minutes: open, title: t.opening, note: '' },
    ...names.map((title, i) => ({ minutes: i === names.length - 1 ? body - each * (names.length - 1) : each, title, note: t.note[kind](i) })),
    { minutes: minutes - open - body, title: t.wrap, note: '' },
  ];
  return {
    title: goal, minutes, items,
    opening: [t.open(goal, minutes), ...(topics.length ? [t.agenda(topics)] : []), t.rule],
    questions: [...t.qs[kind]],
    roles: [...t.roles], closing: [...t.close],
  };
}

export function agendaMarkdown(p: AgendaPlan, lang: Lang): string {
  const es = lang === 'es';
  const h = es ? { agenda: 'Agenda', say: 'Frases para abrir', qs: 'Preguntas útiles', roles: 'Roles', close: 'Antes de cerrar', min: 'min' } : { agenda: 'Agenda', say: 'How to open', qs: 'Useful questions', roles: 'Roles', close: 'Before you close', min: 'min' };
  let at = 0;
  const L = [`# ${p.title}`, '', `*${p.minutes} ${h.min}*`, '', `## ${h.agenda}`, ''];
  for (const it of p.items) { L.push(`- **${String(at).padStart(2, '0')}–${String(at + it.minutes).padStart(2, '0')} ${h.min}** · ${it.title}${it.note ? `\n  - ${it.note}` : ''}`); at += it.minutes; }
  L.push('', `## ${h.say}`, '', ...p.opening.map((x) => `> ${x}`), '', `## ${h.qs}`, '', ...p.questions.map((x) => `- ${x}`), '', `## ${h.roles}`, '', ...p.roles.map((x) => `- ${x}`), '', `## ${h.close}`, '', ...p.closing.map((x) => `- [ ] ${x}`), '');
  return L.join('\n');
}
