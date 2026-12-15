// Pestaña Estudio: tus apuntes, tarjetas, cuestionario, preguntas a los apuntes, tareas y fecha del examen.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../../shared';
import { getLang, T, translateRendered } from '../../i18n';
import { Chat, esc, type BotMsg, type Mode } from '../chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from '../guide';
import type { VoiceReport } from '../voice';
import { $, SetupField, api, bindDocForm, btn, celebrate, covHtml, days, errMsg, gainXp, gradeBtns, gradedLine, highlight, newSession, on, openPanel, p, renderDocs, saveFields, scoreBar, sel, sessionSetup, stemW, tags, words } from './common';
import { offerSave } from './interview';

// ═══════════════════════════ ESTUDIO ═══════════════════════════
export let stChat: Chat;
export let subject = '';
export let libDocs: DocMeta[] = [];
export const STUDY_KINDS = ['notes', 'qa', 'assignment'];

export async function loadSubjects() {
  libDocs = (await api.invoke('prep:docs:list', 'study')).filter((d: DocMeta) => STUDY_KINDS.includes(d.kind));
  const subs = [...new Set(libDocs.map((d) => d.subject).filter(Boolean))].sort();
  if (subject && !subs.includes(subject)) subject = '';
  sel('st-subject').innerHTML = `<option value="">${esc(T('All subjects'))}</option>` + subs.map((s) => `<option value="${esc(s)}"${s === subject ? ' selected' : ''}>${esc(s)}</option>`).join('');
  $('stl-subjects').innerHTML = subs.map((s) => `<option value="${esc(s)}"></option>`).join('');
}

export let stCounts: { due: number; fresh: number; total: number } | null = null;
export async function stRefresh() {
  await loadSubjects();
  const si = $<HTMLInputElement>('stl-subject');
  if (!si.value && subject) si.value = subject;                 // los apuntes nuevos van a la materia que estás viendo
  renderDocs($('stl-list'), libDocs, () => void stRefresh());
  try { stCounts = await api.invoke('prep:st:stats', subject); } catch { stCounts = null; }
  try { stExam = await api.invoke('prep:exam:get'); } catch { stExam = null; }
  stStatsLine();
}

// ---------- Fecha del examen: cuenta atrás y cuántas tarjetas repasar cada día ----------
export interface ExamPlan { date: string; days: number; total: number; perDay: number }
export let stExam: ExamPlan | null = null;
export const examText = (e: ExamPlan) => {
  if (e.days < 0) return T('The exam date has passed. Choose a new one or clear it.');
  if (e.days === 0) return T('The exam is today. Good luck! A quick review of the hardest cards helps.');
  const when = e.days === 1 ? T('Exam tomorrow.') : T('Exam in {d} days.', { d: e.days });
  if (!e.total) return when + ' ' + T('Add your notes and make flashcards: I will tell you how many to review each day.');
  if (!e.perDay) return when + ' ' + T('You are up to date with your cards: keep reviewing them when they come back.');
  if (e.days === 1) return when + ' ' + (e.perDay === 1 ? T('Review the pending card today.') : T('Review the {n} pending cards today.', { n: e.perDay }));
  return when + ' ' + (e.perDay === 1 ? T('Review about 1 card a day to cover all your notes.') : T('Review about {n} cards a day to cover all your notes.', { n: e.perDay }));
};
export function stStatsLine() {
  const s = stCounts, e = stExam;
  const exam = !e || e.days < 0 ? '' : (e.days === 0 ? T('Exam <b>today</b>') : e.days === 1 ? T('Exam <b>tomorrow</b>') : T('Exam in <b>{d}</b> days', { d: e.days })) + ' · ';
  $('st-stats').innerHTML = s && s.total ? exam + T('To review today: <b>{due}</b> · New: <b>{fresh}</b> · Cards: <b>{total}</b>', { due: s.due, fresh: s.fresh, total: s.total }) : exam.replace(/ · $/, '');
  const inp = $<HTMLInputElement>('st-exam');
  if (document.activeElement !== inp) inp.value = e?.date ?? '';
  $('st-exam-plan').textContent = e ? examText(e) : T('Set the date of your exam and I will tell you how many cards to review each day, with a daily reminder.');
}

export const notesMissing = () => `${p(T('You have no notes yet. Add them in the side panel (paste text or drop .txt, .md, .docx or .pdf files): definitions, key sentences and Q&A pairs become flashcards and quiz questions.'))}
  <div class="row">${btn('addnotes', T('Add your notes'), true)}</div>`;
export const teachNotesMissing = () => `${p(T('You have no notes yet. Add them in the side panel (paste text or drop .txt, .md, .docx or .pdf files) and every heading becomes a topic you can teach.'))}
  <div class="row">${btn('addnotes', T('Add your notes'), true)}</div>`;
export const wireNotes = (tabId: string, textId: string) => (el: HTMLElement) => on(el, { addnotes: () => openPanel(tabId, textId) });

// ---------- Tarjetas ----------
export interface CardTurn { c: Card; n: number; of: number; tried?: string; revealed: boolean; grade?: number; msg?: BotMsg; hint?: 0 | 1 | 2 }

/** Cuánto de lo que escribiste antes de girar coincide con la respuesta (palabras con contenido en común). */
export function recall(tried: string, back: string): number | null {
  const want = contentWords(back, 12);
  if (!want.length) return null;
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const got = new Set((norm(tried).match(/[\p{L}\p{N}]{5,}/gu) ?? []).map((w) => w.slice(0, 6)));
  return Math.round((100 * want.filter((w) => got.has(norm(w).slice(0, 6))).length) / want.length);
}
export let deck: Card[] = [];
export let cardAt = -1, cardDone = 0;
export let curCard: CardTurn | null = null;

export async function stcStart(cram: boolean) {
  const cards: Card[] = await api.invoke('prep:st:cards', { subject, count: 20, cram });
  if (!cards.length) {
    const total = stCounts?.total ?? 0;
    stChat.bot(() => (total ? `${p(T('Nothing due right now. Come back later or use «Cram».'))}<div class="row">${btn('cram', T('Cram: shuffle everything'), true)}</div>` : notesMissing()),
      (el) => on(el, { cram: () => void stcStart(true), addnotes: () => openPanel('tab-study', 'stl-text') }));
    return;
  }
  deck = cards; cardAt = -1; cardDone = 0;
  const n = deck.length;
  stChat.bot(() => p(cram ? T('Cram session: {n} random cards. Try to remember each answer before you flip it.', { n }) : T('{n} cards to review. Try to remember each answer before you flip it.', { n })));
  stcNext();
}

export function stcNext() {
  if (++cardAt >= deck.length) { stcEnd(); return; }
  const t: CardTurn = { c: deck[cardAt], n: cardAt + 1, of: deck.length, revealed: false };
  curCard = t;
  t.msg = stChat.bot(() => cardHtml(t), (el) => {
    on(el, { flip: () => stcReveal(t), hint: () => { if (t === curCard && !t.revealed && (t.hint ?? 0) < 2) { t.hint = ((t.hint ?? 0) + 1) as 1 | 2; t.msg?.update(); } } });
    el.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) => (b.onclick = () => void stcGrade(t, Number(b.dataset.g))));
  }, async () => { if (t.c.hint) t.c.hint = translateRendered(t.c.hint, getLang()) ?? t.c.hint; });
  stChat.setMode(cardMode());
  stChat.focus();
}

export function cardHtml(t: CardTurn) {
  const c = t.c;
  const typeName = c.type === 'def' ? T('Definition') : c.type === 'cloze' ? T('Fill in the blank') : c.type === 'topic' ? T('Explain it') : T('Question');
  const src = c.section && c.section !== c.doc ? `${c.doc} › ${c.section}` : c.doc;
  const back = c.type === 'cloze' ? esc(c.front).replace('_____', `<mark>${esc(c.back)}</mark>`) : esc(c.back);
  return `<div class="qhead"><span class="chip">${esc(typeName)}</span>
      ${c.status === 'due' ? `<span class="chip hot">${esc(T('review'))}</span>` : c.status === 'new' ? `<span class="chip">${esc(T('new'))}</span>` : ''}
      <span class="grow"></span><span class="chip">${t.n} / ${t.of}</span></div>
    <div class="fc-front">${esc(c.front)}</div>
    ${c.hint ? `<p class="muted small">💡 ${esc(c.hint)}</p>` : ''}
    ${!t.revealed && t.hint ? `<div class="box hintbox"><h4>${esc(T('Hint {n} of 2', { n: t.hint }))}</h4><p>${esc(cardHint(c.back, t.hint))}</p></div>` : ''}
    ${!t.revealed ? `<div class="row">${btn('flip', T('Show answer'), true)}${(t.hint ?? 0) < 2 ? btn('hint', T('💡 Give me a hint')) : ''}</div>`
      : `<div class="box good"><div class="fc-back">${back}</div></div>
        ${(() => { const r = t.tried ? recall(t.tried, c.back) : null; return r === null ? '' : `<p class="verdict ${r >= 70 ? 'good' : r >= 40 ? 'mid' : 'low'}">${esc(r >= 70 ? T('Great memory! You remembered {n}% of the key words.', { n: r }) : T('You remembered {n}% of the key words.', { n: r }))}</p>`; })()}
        ${t.grade === undefined ? `<h4 class="ask">${esc(T('How well did you remember it?'))}</h4>${gradeBtns(undefined, true)}` : gradedLine(t.grade)}`}
    <p class="src">📄 ${esc(src)}</p>`;
}

export const cardMode = (): Mode => {
  const t = curCard;
  if (t && t.revealed) return {
    placeholder: () => T('Press 1–4 to rate how well you remembered it'),
    key: (e, text) => { if (!text.trim() && /^[1-4]$/.test(e.key)) { e.preventDefault(); void stcGrade(t, Number(e.key) - 1); return true; } return false; },
  };
  return {
    placeholder: () => T('Type what you remember, or just press Enter to flip the card'),
    send: (text) => { if (t) { stChat.me(text); t.tried = text; stcReveal(t); } },
    key: (e, text) => { if (e.key === 'Enter' && !e.shiftKey && !text.trim() && t) { e.preventDefault(); stcReveal(t); return true; } return false; },
  };
};

export function stcReveal(t: CardTurn) {
  if (t.revealed || t !== curCard) return;
  t.revealed = true;
  t.msg?.update();
  stChat.setMode(cardMode());
  stChat.scroll(true);
}

export async function stcGrade(t: CardTurn, g: number) {
  if (t.grade !== undefined || t !== curCard || !t.revealed) return;
  t.grade = g;
  t.msg?.update();
  try { await api.invoke('prep:st:grade', { id: t.c.id, grade: g }); } catch { /* se sigue con la siguiente */ }
  cardDone++;
  gainXp(g >= 2 ? (t.hint ? 2 : 3) : 1);                // sin pistas vale un poco más
  if (g === 0) deck.push(t.c);                          // lo que falla vuelve a salir en esta misma sesión
  stcNext();
}

export function stcEnd() {
  curCard = null;
  const n = cardDone;
  stChat.bot(() => `<h3>${esc(T('Session complete'))}</h3>${p(T('{n} cards reviewed.', { n }))}
    <p class="verdict good">${esc(T('Come back tomorrow: the cards that were hard return sooner.'))}</p>
    <div class="row">${btn('quiz', T('Now take the quiz'), true)}</div>`, (el) => on(el, { quiz: () => void stqStart() }));
  stChat.setMode(null);
  void stRefresh();
}

// ---------- Cuestionario ----------
export interface QuizTurn { it: QuizItem; n: number; of: number; pick?: number; msg?: BotMsg; gone?: number[]; combo?: number }
export let quiz: QuizItem[] = [];
export let quizAt = -1, quizOk = 0;
export let combo = 0, fiftyUsed = false;                      // aciertos seguidos y comodín 50/50 (uno por cuestionario)
export let curQuiz: QuizTurn | null = null;
export const wrong: QuizItem[] = [];

export async function stqStart() {
  quiz = await api.invoke('prep:st:quiz', { subject, n: Number(sel('stq-n').value) });
  if (!quiz.length) {
    const has = libDocs.length > 0;
    stChat.bot(() => (has ? p(T('Not enough material for a quiz yet: add more notes with definitions («X is…») or full sentences.')) : notesMissing()), wireNotes('tab-study', 'stl-text'));
    return;
  }
  quizAt = -1; quizOk = 0; wrong.length = 0; combo = 0; fiftyUsed = false;
  const n = quiz.length;
  stChat.bot(() => p(T('Quiz: {n} multiple-choice questions from your notes. Pick an answer or type its letter.', { n })) +
    p(T('You have one 50/50 lifeline, and three right answers in a row give you bonus points. Good luck!')));
  stqNext();
}

export function stqNext() {
  if (++quizAt >= quiz.length) { stqEnd(); return; }
  const t: QuizTurn = { it: quiz[quizAt], n: quizAt + 1, of: quiz.length };
  curQuiz = t;
  t.msg = stChat.bot(() => quizHtml(t), (el) => {
    el.querySelectorAll<HTMLButtonElement>('.opt').forEach((b) => (b.onclick = () => stqPick(t, Number(b.dataset.i))));
    on(el, {
      next: () => { if (t === curQuiz) stqNext(); },
      fifty: () => { if (t === curQuiz && t.pick === undefined && !fiftyUsed) { fiftyUsed = true; t.gone = fiftyFifty(t.it.options.length, t.it.answer); t.msg?.update(); } },
    });
  });
  stChat.setMode(quizMode());
}

export function quizHtml(t: QuizTurn) {
  const it = t.it, done = t.pick !== undefined, ok = t.pick === it.answer;
  return `<div class="qhead"><span class="chip">${esc(it.kind === 'def' ? T('Definition') : T('Fill in the blank'))}</span><span class="grow"></span><span class="chip">${t.n} / ${t.of}</span></div>
    <div class="qtext">${esc(it.prompt)}</div>
    <div class="opts">${it.options.map((o, i) => { const gone = !done && !!t.gone?.includes(i); return `<button class="opt${done && i === it.answer ? ' right' : done && i === t.pick ? ' wrong' : ''}${gone ? ' gone' : ''}" data-i="${i}" type="button"${done || gone ? ' disabled' : ''}><span class="opt-k">${'ABCD'[i] ?? i + 1}</span>${esc(o)}</button>`; }).join('')}</div>
    ${!done && t === curQuiz && !fiftyUsed && it.options.length > 2 ? `<div class="row">${btn('fifty', T('🎯 50/50 lifeline'))}</div>` : ''}
    ${done ? `${ok && (t.combo ?? 0) >= 3 ? `<p class="verdict good">${esc(T('🔥 {n} in a row! Bonus points.', { n: t.combo ?? 0 }))}</p>` : ''}
      <div class="box ${ok ? 'good' : ''}"><h4>${esc(ok ? T('Correct') : T('Not quite'))}</h4><p>${esc(it.explain)}</p><p class="src">📄 ${esc(it.source)}</p></div>
      ${t === curQuiz ? `<div class="row">${btn('next', t.n < t.of ? T('Next') : T('See result'), true)}</div>` : ''}` : ''}`;
}

export const quizMode = (): Mode => {
  const t = curQuiz;
  if (t && t.pick !== undefined) return {
    placeholder: () => T('Press Enter for the next question'),
    key: (e) => { if (e.key === 'Enter' && t === curQuiz) { e.preventDefault(); stqNext(); return true; } return false; },
  };
  return {
    placeholder: () => T('Type the letter of your answer (A, B, C or D) or click it above'),
    send: (text) => {
      const k = text.trim().toLowerCase();
      const i = /^[a-d]$/.test(k) ? k.charCodeAt(0) - 97 : /^[1-4]$/.test(k) ? Number(k) - 1 : -1;
      if (t && i >= 0 && i < t.it.options.length) stqPick(t, i);
      else void stDefaultSend(text);                   // no es una letra: se busca en tus apuntes sin perder el cuestionario
    },
  };
};

export function stqPick(t: QuizTurn, i: number) {
  if (t.pick !== undefined || t !== curQuiz || t.gone?.includes(i)) return;
  t.pick = i;
  const ok = i === t.it.answer;
  if (ok) { quizOk++; combo++; t.combo = combo; gainXp(5 + (combo >= 3 ? 2 : 0)); } else { wrong.push(t.it); combo = 0; gainXp(1); }
  void api.invoke('prep:st:quizResult', { cardId: t.it.cardId, ok });
  t.msg?.update();
  stChat.setMode(quizMode());
  stChat.scroll(true);
}

export function stqEnd() {
  curQuiz = null;
  const ok = quizOk, n = quiz.length, bad = [...wrong];
  if (n && ok === n) celebrate();
  stChat.bot(() => `<h3>${esc(T('Quiz complete'))}</h3>${scoreBar(ok, n)}
    ${bad.length ? `<h4 class="ask">${esc(T('Review these'))}</h4>${bad.map((w) => `<div class="passage"><b>${esc(w.prompt)}</b>${esc(w.explain)}<div class="src">📄 ${esc(w.source)}</div></div>`).join('')}` : p(T('Perfect score!'))}
    <div class="row">${btn('cards', T('Review the flashcards'), true)}${btn('again', T('Another quiz'))}</div>`,
  (el) => on(el, { cards: () => void stcStart(false), again: () => void stqStart() }));
  stChat.setMode(null);
}

// ---------- Preguntar a tus apuntes y desglosar tareas ----------
export const passageHtml = (ps: Passage, stems: string[]) => `<div class="passage"><b>${esc(ps.doc)}${ps.heading ? ' › ' + esc(ps.heading) : ''}</b>${highlight(ps.snippet, stems)}
  ${ps.text.length > ps.snippet.length + 20 ? `<details><summary>${esc(T('Show the whole passage'))}</summary><p>${highlight(ps.text, stems)}</p></details>` : ''}</div>`;

export async function stAsk(q: string) {
  try {
    const r: { hits: Passage[]; stems: string[] } = await api.invoke('prep:st:ask', { q, subject });
    stChat.bot(() => (r.hits.length ? `<p class="muted small">${esc(T('The passages of your notes that best match your question:'))}</p>${r.hits.map((h) => passageHtml(h, r.stems)).join('')}
        <div class="row">${btn('explain', T('✨ Explain it simply (AI)'))}</div>`
      : libDocs.length ? p(T('Nothing found in your notes. Try other words, or add more notes in the Library.')) : notesMissing()),
    (el) => on(el, { addnotes: () => openPanel('tab-study', 'stl-text'), explain: (b) => void stExplain(q, b) }));
  } catch (e) { stChat.error(errMsg(e)); }
}

/** La IA explica con palabras sencillas lo que dicen tus apuntes sobre la pregunta (solo se envían esos fragmentos). */
export async function stExplain(q: string, b: HTMLButtonElement) {
  b.disabled = true;
  let r: { text: string; sources: string[] } | null = null, err = '';
  const msg = stChat.bot(() => (err ? `<p class="error">${esc(err)}</p>` : !r ? `<p class="muted">${esc(T('✨ Thinking about how to explain it…'))}</p>`
    : `<h4 class="ask">${esc(T('✨ In simple words'))}</h4>${r.text.split(/\n+/).filter(Boolean).map((x) => p(x.replace(/^\s*[-*•]\s*/, '• '))).join('')}
      <p class="src">📄 ${r.sources.map((s, i) => `[${i + 1}] ${esc(s)}`).join(' · ')}</p>
      <p class="muted small">${esc(T('Sent to your AI provider: your question and these excerpts from your notes.'))}</p>`));
  try { r = await api.invoke('prep:ai:explain', { q, subject }); } catch (e) { err = errMsg(e); }
  msg.update();
  b.disabled = false;
}

export async function stDefaultSend(text: string) {
  stChat.me(text);
  if (words(text) >= 60) {
    offerSave(stChat, 'study', text, [['notes', T('Notes')], ['qa', T('Q&A')], ['assignment', T('Assignment')]], () => stRefresh(),
      { label: () => T('Break it down as an assignment'), run: () => void stBreakdown(text) });
    return;
  }
  await stAsk(text);
}

export const assignMode = (): Mode => ({
  placeholder: () => T('Paste the assignment or exam questions and press Enter'),
  send: (text) => { stChat.me(text); stChat.setMode(null); void stBreakdown(text); },
});

export function stAssignPrompt() {
  const saved = libDocs.filter((d) => d.kind === 'assignment');
  stChat.bot(() => `${p(T('Paste the assignment or the exam questions below and I will break them down: how to structure each answer, which ideas from your notes to cover and where to find them. I will not write the answer for you.'))}
    ${saved.length ? `<p class="muted small">${esc(T('Or pick a saved assignment:'))}</p><div class="row">${saved.map((d, i) => btn('a' + i, d.title)).join('')}</div>` : ''}`,
  (el) => {
    const acts: Record<string, () => void> = {};
    saved.forEach((d, i) => (acts['a' + i] = async () => {
      const doc = await api.invoke('prep:docs:get', d.id);
      stChat.me(d.title);
      stChat.setMode(null);
      if (doc?.text) void stBreakdown(doc.text);
    }));
    on(el, acts);
  });
  stChat.setMode(assignMode());
  stChat.focus();
}

export async function stBreakdown(text: string) {
  try {
    const items: AssignItem[] = await api.invoke('prep:st:assign', { text, subject });
    const cov: (Coverage | null)[] = items.map(() => null);
    const msg = stChat.bot(() => (items.length ? items.map((it, i) => `<div class="item-card">
        <h3>${esc(it.n)}. ${esc(it.text)}</h3>
        <div class="box"><h4>${esc(T('How to structure your answer'))}</h4><ol>${it.shape.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>
        ${it.ideas.length ? `<div class="box"><h4>${esc(T('Ideas to cover'))}</h4>${tags(it.ideas)}</div>` : ''}
        <div class="box"><h4>${esc(T('Where to look in your notes'))}</h4>${it.passages.length ? it.passages.map((ps) => passageHtml(ps, it.ideas.map(stemW))).join('')
          : `<p class="muted">${esc(T('No passage found. Add your notes in the Library to get pointers here.'))}</p>`}</div>
        ${it.ideas.length ? `<div class="row">${btn('d' + i, T('Check my draft against these ideas'))}</div>` : ''}
        ${cov[i] ? covHtml(cov[i]!) : ''}</div>`).join('') : p(T('I could not find questions in that text. Number them (1., 2., …) or put each one on its own line.'))),
    (el) => {
      const acts: Record<string, () => void> = {};
      items.forEach((it, i) => (acts['d' + i] = () => {
        stChat.bot(() => p(T('Paste or write your draft for question {n} below and I will check which ideas it covers.', { n: it.n })));
        stChat.setMode({
          placeholder: () => T('Your draft for question {n}…', { n: it.n }),
          send: async (draft) => {
            stChat.me(draft);
            stChat.setMode(null);
            const c: Coverage = await api.invoke('prep:st:check', { answer: draft, ideas: it.ideas });
            stChat.bot(() => covHtml(c));
            cov[i] = c; msg.update();
          },
        });
        stChat.focus();
      }));
      on(el, acts);
    });
  } catch (e) { stChat.error(errMsg(e)); }
}

/** Bienvenida de Estudio y el inicio de la sesión: pegas tus apuntes y empiezan las tarjetas. */
export function stWelcome() {
  stChat.bot(() => `<h3>${esc(T('Study with your notes'))}</h3>
    ${p(T('Ask me anything about your notes and I will find the passages that answer it. I can also quiz you with flashcards and multiple-choice questions made from them, or break down an assignment.'))}
    ${p(T('Flashcards have hints, the quiz has a 50/50 lifeline and streak bonuses, and I can explain your notes in simple words.'))}`);
  const fields: SetupField[] = [
    { key: 'subject', label: () => T('Subject or exam (optional)'), placeholder: () => T('E.g. Biology, final exam') },
    { key: 'notes', kind: 'notes', rows: 4, label: () => T('Your notes'), placeholder: () => T('Paste your notes or the material of the test (you can also drop files in the side panel)') },
  ];
  sessionSetup(stChat, {
    tab: 'study', fields,
    title: () => T('Start a study session'),
    intro: () => T('Paste the notes of the subject or test you are preparing and press «Start session»: I will turn them into flashcards straight away.'),
    startLabel: () => T('▶ Start session'),
    start: async (vals) => {
      const subj = (vals.subject ?? '').trim();
      const saved = await saveFields('study', fields, vals, subj);
      await stRefresh();
      if (!libDocs.length) return T('There are no notes in this session yet: paste some above in a new session or add them in the side panel.');
      void stcStart(false);
      return saved.length ? T('Using in this session: {list}.', { list: saved.map((d) => d.title).join(', ') }) : T('Using the notes already in this session.');
    },
  });
}

export function initStudy() {
  const root = $('tab-study').querySelector<HTMLElement>('.chat-main')!;
  stChat = new Chat(root, () => ({ placeholder: () => T('Ask your notes anything, e.g. how do muscle cells get their energy?'), send: stDefaultSend }));
  stChat.setChips([
    { label: () => T('Review flashcards'), run: () => void stcStart(false), primary: true },
    { label: () => T('Take a quiz'), run: () => void stqStart() },
    { label: () => T('Cram: shuffle everything'), run: () => void stcStart(true) },
    { label: () => T('Break down an assignment'), run: () => stAssignPrompt() },
    { label: () => T('Add notes'), run: () => openPanel('tab-study', 'stl-text') },
  ]);
  stWelcome();
  $('tab-study').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('study', stChat, () => {
    curCard = null; curQuiz = null; deck = []; subject = '';
    stChat.clear(); stChat.setMode(null); stWelcome(); void stRefresh();
  });
  bindDocForm({ tab: 'study', kind: 'stl-kind', title: 'stl-title', subject: 'stl-subject', text: 'stl-text', add: 'stl-add', imp: 'stl-import', msg: 'stl-msg' }, () => stRefresh());
  $<HTMLInputElement>('st-exam').addEventListener('change', async (e) => {
    try { stExam = await api.invoke('prep:exam:set', (e.target as HTMLInputElement).value); } catch (err) { stChat.error(errMsg(err)); }
    stStatsLine();
    if (stExam && stExam.days >= 0) { const ex = stExam; stChat.bot(() => p('📅 ' + examText(ex))); }
  });
  sel('st-subject').addEventListener('change', (e) => {
    subject = (e.target as HTMLSelectElement).value;
    curCard = null; curQuiz = null; stChat.setMode(null);      // otra materia: tarjetas y cuestionario empiezan de cero
    const s = subject;
    stChat.bot(() => p(s ? T('Now studying: {s}.', { s }) : T('Now studying: all subjects.')));
    void stRefresh();
  });
  void stRefresh();
}
