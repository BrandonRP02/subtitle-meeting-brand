// Pestaña Enseñar: plan de clase con tus apuntes, ensayo de la explicación y preguntas de alumnos.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../../shared';
import { getLang, T, translateRendered } from '../../i18n';
import { Chat, esc, type BotMsg, type Mode } from '../chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from '../guide';
import type { VoiceReport } from '../voice';
import { $, SetupField, api, bindDocForm, btn, bullets, busy, celebrate, covHtml, errMsg, gainXp, narrow, newSession, normW, on, openPanel, p, renderDocs, saveFields, sel, sessionSetup, stemW, timelineHtml, voiceHtml, words } from './common';
import { loadSubjects, subject, teachNotesMissing, wireNotes } from './study';

// ═══════════════════════════ ENSEÑAR ═══════════════════════════
export let tcChat: Chat;
export let tcSubject = '';
export let tcHasNotes = false;
export let tcTopics: LessonTopic[] = [];
export let tcLast: { plan: LessonPlan; markdown: string; args: TcArgs } | null = null;
export interface TcArgs { subject: string; topic: string; minutes: number; audience: string }
export const audName = (a: string) => (a === 'beginners' ? T('Beginners') : a === 'advanced' ? T('Advanced') : T('General audience'));
export const tcArgs = (topic?: string): TcArgs => ({ subject: tcSubject, topic: topic ?? sel('tc-topic').value, minutes: Number(sel('tc-min').value), audience: sel('tc-aud').value });

export async function tcLoad() {
  await loadSubjects();                              // la lista de materias (sugerencias) que comparte con Estudio
  // Los apuntes de la sesión de Enseñar (cada pestaña tiene su sesión)
  const docs = (await api.invoke('prep:docs:list', 'teach') as DocMeta[]).filter((d) => d.kind === 'notes' || d.kind === 'qa');
  tcHasNotes = docs.length > 0;
  const subs = [...new Set(docs.map((d) => d.subject).filter(Boolean))].sort();
  if (tcSubject && !subs.includes(tcSubject)) tcSubject = '';
  sel('tc-subject').innerHTML = `<option value="">${esc(T('All subjects'))}</option>` + subs.map((s) => `<option value="${esc(s)}"${s === tcSubject ? ' selected' : ''}>${esc(s)}</option>`).join('');
  tcTopics = await api.invoke('prep:teach:topics', tcSubject);
  const ts = sel('tc-topic'), keep = ts.value;
  ts.innerHTML = `<option value="">${esc(T('The whole subject'))}</option>` + tcTopics.map((t) => `<option value="${esc(t.id)}">${esc(t.heading)} · ${esc(t.doc)}</option>`).join('');
  ts.value = tcTopics.some((t) => t.id === keep) ? keep : '';
  renderDocs($('tcn-list'), docs, () => void tcLoad());
  const si = $<HTMLInputElement>('tcn-subject');
  if (!si.value && tcSubject) si.value = tcSubject;  // los apuntes nuevos van a la materia que estás viendo
  $('tc-stats').innerHTML = tcTopics.length ? T('<b>{n}</b> topics in your notes', { n: tcTopics.length }) : '';
}

/** El tema de tus apuntes que más se parece a lo que escribiste (por palabras en común con su título). */
export function matchTopic(text: string): LessonTopic | null {
  const ws = new Set((normW(text).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2).map(stemW));
  let best: LessonTopic | null = null, top = 0;
  for (const t of tcTopics) {
    const hw = (normW(t.heading).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2).map(stemW);
    const score = hw.filter((w) => ws.has(w)).length / Math.max(1, Math.sqrt(hw.length));
    if (score > top) { top = score; best = t; }
  }
  return top > 0 ? best : null;
}

export async function tcPlan(args: TcArgs) {
  try {
    let r: { plan: LessonPlan; markdown: string } = await api.invoke('prep:teach:plan', args);
    tcLast = { ...r, args };
    let msgTxt = '';
    tcChat.bot(() => planHtml(r.plan), (el) => {
      const say = (t: string) => { msgTxt = t; const m = el.querySelector('[data-msg]'); if (m) m.textContent = t; };
      on(el, {
        copy: async () => { try { await api.invoke('clipboard:copy', r.markdown); say(T('Copied.')); } catch (e) { say(errMsg(e)); } },
        save: async (b) => { try { const f = await busy(b, () => api.invoke('prep:teach:save', args) as Promise<string | null>); if (f) say(T('Saved to {path}', { path: f })); } catch (e) { say(errMsg(e)); } },
        rehearse: () => { tcChat.setMode(null); tcChat.focus(); },
      });
      if (msgTxt) say(msgTxt);
    }, async () => { r = await api.invoke('prep:teach:plan', args); if (tcLast?.args === args) tcLast = { ...r, args }; });
    tcChat.setMode(null);
  } catch (e) {
    const m = errMsg(e);
    tcChat.bot(() => (tcTopics.length ? p(m) : teachNotesMissing()), wireNotes('tab-teach', 'tcn-text'));
  }
}

export function planHtml(pl: LessonPlan) {
  const fit = pl.fit.verdict === 'long' ? T('Your notes for this topic take about {a} minutes to explain, and you have {b} for the explanation: choose a narrower topic or a longer class.', { a: pl.fit.spoken, b: pl.fit.direct })
    : pl.fit.verdict === 'short' ? (pl.fit.spoken < 2 ? T('Your notes cover less than 2 minutes of the {b} you have for the explanation: add examples or activities to your notes, or choose a wider topic.', { b: pl.fit.direct })
      : T('Your notes cover about {a} minutes of the {b} you have for the explanation: add examples or activities to your notes, or choose a wider topic.', { a: pl.fit.spoken, b: pl.fit.direct }))
    : T('Your notes fit the {b} minutes of explanation (about {a} minutes of talking).', { a: pl.fit.spoken, b: pl.fit.direct });
  return `<h3>${esc(pl.title)}</h3>
    <div class="qhead"><span class="chip">${esc(T('{n} min', { n: pl.minutes }))}</span><span class="chip">${esc(audName(pl.audience))}</span>${pl.subject ? `<span class="chip hot">${esc(pl.subject)}</span>` : ''}</div>
    <p class="flow-title">${esc(T('🕒 Your class at a glance'))}</p>${timelineHtml(pl.steps.map((s) => ({ label: s.phase, min: s.minutes })))}
    <p class="muted small">${esc(fit)} ${esc(T('This plan is built from your notes with fixed rules: adapt it to your class.'))}</p>
    <div class="box good"><h4>${esc(T('Objectives'))}</h4><p class="muted small">${esc(T('By the end of the lesson, students will be able to:'))}</p>${bullets(pl.objectives)}</div>
    ${pl.steps.map((s, i) => { const say = sayIt(s.phase); return `<div class="item-card"><h3>${i + 1}. ${esc(s.phase)} · ${esc(T('{n} min', { n: s.minutes }))}</h3>${bullets(s.points)}
      ${say.length ? `<details class="tip say"><summary>${esc(T('💬 What you could say'))}</summary>${bullets(say)}</details>` : ''}</div>`; }).join('')}
    ${pl.vocabulary.length ? `<div class="box"><h4>${esc(T('Vocabulary'))}</h4><ul>${pl.vocabulary.map((v) => `<li><b>${esc(v.term)}</b>: ${esc(v.def)}</li>`).join('')}</ul></div>` : ''}
    ${pl.checks.length ? `<div class="box"><h4>${esc(T('Questions to ask during the lesson'))}</h4>${pl.checks.map((c) => `<details class="tip"><summary>${esc(c.q)}</summary><p>${esc(c.a)}</p></details>`).join('')}</div>` : ''}
    ${pl.exit.length ? `<div class="box"><h4>${esc(T('Exit ticket'))}</h4>${pl.exit.map((q, i) => `<p><b>${i + 1}. ${esc(q.q)}</b></p>${bullets(q.options.map((o, j) => `${'abcd'[j] ?? j + 1}) ${o}${j === q.answer ? ' ✓' : ''}`))}`).join('')}</div>` : ''}
    ${pl.studentQs.length ? `<div class="box"><h4>${esc(T('Questions students may ask'))}</h4>${bullets(pl.studentQs)}</div>` : ''}
    ${pl.homework.length ? `<div class="box"><h4>${esc(T('Follow-up tasks'))}</h4>${bullets(pl.homework)}</div>` : ''}
    <div class="box"><h4>${esc(T('Sources'))}</h4>${bullets(pl.sources)}</div>
    <div class="row">${btn('copy', T('Copy as Markdown'), true)}${btn('save', T('Save as file…'))}${btn('rehearse', T('Rehearse the explanation'))}<span class="muted small" data-msg></span></div>`;
}

/** Lo que escribes en Enseñar: un tema corto prepara una clase; una explicación larga (con un plan ya hecho) se compara con tus apuntes. */
export async function tcDefaultSend(text: string, voice?: VoiceReport) {
  tcChat.me(text, !!voice);
  if (tcLast && words(text) >= 25) {
    const ideas = tcLast.plan.ideas;
    const c: Coverage = await api.invoke('prep:st:check', { answer: text, ideas });
    tcChat.bot(() => `<h4 class="ask">${esc(T('Your explanation against your notes'))}</h4>${covHtml(c)}${voice ? voiceHtml(voice) : ''}`);
    gainXp(Math.round(c.pct / 10) + (voice ? 3 : 0));
    if (c.pct >= 80) celebrate();
    return;
  }
  if (!tcTopics.length) { tcChat.bot(teachNotesMissing, wireNotes('tab-teach', 'tcn-text')); return; }
  const t = matchTopic(text);
  if (t) sel('tc-topic').value = t.id;
  const heading = t?.heading ?? '';
  if (!t) tcChat.bot(() => p(T('I did not find that topic in your notes, so I will plan the whole subject. Pick a topic in the side panel to narrow it down.')));
  else tcChat.bot(() => p(T('Preparing a class on «{t}».', { t: heading })));
  await tcPlan(tcArgs(t?.id ?? ''));
}

/** Un «alumno» te hace las preguntas del plan: respondes como en clase y ves una buena respuesta sacada de tus apuntes. */
export async function tcStudents() {
  if (!tcLast) { tcChat.bot(() => p(T('Prepare a class first: then a student will ask you questions about it.'))); return; }
  const plan = tcLast.plan, subj = tcLast.args.subject;
  const items: { q: string; a?: string }[] = [...plan.checks.map((c) => ({ q: c.q, a: c.a })), ...plan.studentQs.map((q) => ({ q }))].slice(0, 6);
  if (!items.length) { tcChat.bot(() => p(T('Your notes are too short to make up student questions. Add more notes and prepare the class again.'))); return; }
  const pcts: number[] = [];
  tcChat.bot(() => p(T('Let us rehearse the class! I am a student and I will ask you {n} questions. Answer as you would in class; after each one I will show you a good answer from your notes.', { n: items.length })));
  const ask = (i: number) => {
    const it = items[i];
    let shown = false;
    const msg = tcChat.bot(() => `<p class="step-n">${esc(T('Question {a} of {b}', { a: i + 1, b: items.length }))}</p>
      <p>${esc(T('🙋 A student asks:'))}</p><div class="qtext">${esc(it.q)}</div>
      ${shown ? '' : `<div class="row">${btn('show', T('Show me a good answer'))}${btn('skip', T('Skip'))}</div>`}`,
    (el) => on(el, { show: () => { if (!shown) void answer(''); }, skip: () => { if (!shown) { shown = true; msg.update(); next(); } } }));
    const answer = async (text: string, voice?: VoiceReport) => {
      if (shown) return;
      shown = true; msg.update();
      tcChat.setMode(null);
      let good = it.a ?? '';
      if (!good) { try { const r: { hits: Passage[] } = await api.invoke('prep:st:ask', { q: it.q, subject: subj }); good = r.hits[0]?.snippet ?? ''; } catch { /* sin pasaje */ } }
      const c: Coverage | null = text && good ? await api.invoke('prep:st:check', { answer: text, ideas: contentWords(good) }) : null;
      if (c && c.words >= 3) { pcts.push(c.pct); gainXp(1 + Math.round(c.pct / 20)); }
      tcChat.bot(() => `${c && c.words >= 3 ? covHtml(c) : ''}
        <div class="box good"><h4>${esc(T('A good answer from your notes'))}</h4><p>${esc(good || T('Your notes do not answer this one: it is a good question to prepare before class.'))}</p></div>
        ${voice ? voiceHtml(voice) : ''}
        <div class="row">${btn('next', i + 1 < items.length ? T('Next question') : T('Finish'), true)}</div>`, (el) => on(el, { next: () => next() }));
    };
    tcChat.setMode({
      placeholder: () => T('Answer the student as you would in class…'),
      send: (text) => { tcChat.me(text); void answer(text); },
      voice: { lang: () => getLang(), onResult: (text, rep) => { tcChat.me(text, true); void answer(text, rep); } },
    });
    tcChat.focus();
    let moved = false;
    const next = () => { if (moved) return; moved = true; if (i + 1 < items.length) ask(i + 1); else end(); };
  };
  const end = () => {
    tcChat.setMode(null);
    const avg = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
    if (avg !== null && avg >= 70) celebrate();
    tcChat.bot(() => `<h3>${esc(T('Class rehearsal complete'))}</h3>
      ${avg === null ? '' : `<div class="tiles"><div class="tile"><b>${pcts.length}</b><span>${esc(T('questions answered'))}</span></div><div class="tile"><b>${avg}%</b><span>${esc(T('of the key ideas covered'))}</span></div></div>`}
      <p class="verdict ${avg === null ? '' : avg >= 70 ? 'good' : avg >= 40 ? 'mid' : 'low'}">${esc(avg !== null && avg >= 70 ? T('You are ready for the class!') : T('Read the good answers again and try once more: each round you will remember more.'))}</p>
      <div class="row">${btn('again', T('Practice again'), true)}</div>`, (el) => on(el, { again: () => void tcStudents() }));
  };
  ask(0);
}

/** Bienvenida de Enseñar y el inicio de la sesión: pegas lo que vas a enseñar y se prepara la clase. */
export function tcWelcome() {
  tcChat.bot(() => `<h3>${esc(T('Prepare a class'))}</h3>
    ${p(T('Tell me a topic from your notes, or choose one in the side panel, and I will build a lesson plan: objectives, a minute-by-minute plan, questions to ask, an exit ticket and follow-up tasks. Then you can rehearse your explanation here.'))}
    ${p(T('Each step of the plan comes with phrases you could say, and a student can ask you questions so you practice answering them. You can rehearse by voice too.'))}`);
  const fields: SetupField[] = [
    { key: 'subject', label: () => T('Subject (optional)'), placeholder: () => T('E.g. Biology') },
    { key: 'notes', kind: 'notes', rows: 4, label: () => T('What you are going to teach'), placeholder: () => T('Paste your notes about the topic (titles like «# Photosynthesis» become topics)') },
  ];
  sessionSetup(tcChat, {
    tab: 'teach', fields,
    title: () => T('Start a class session'),
    intro: () => T('Paste the notes of the class you are going to give and press «Start session»: I will prepare the lesson plan straight away.'),
    startLabel: () => T('▶ Start session'),
    start: async (vals) => {
      const subj = (vals.subject ?? '').trim();
      const saved = await saveFields('teach', fields, vals, subj);
      await tcLoad();
      if (!tcHasNotes) return T('There are no notes in this session yet: paste some above in a new session or add them in the side panel.');
      void tcPlan(tcArgs(''));
      return saved.length ? T('Using in this session: {list}.', { list: saved.map((d) => d.title).join(', ') }) : T('Using the notes already in this session.');
    },
  });
}

export function initTeach() {
  const root = $('tab-teach').querySelector<HTMLElement>('.chat-main')!;
  tcChat = new Chat(root, () => ({
    placeholder: () => (tcLast ? T('Explain the topic to rehearse it, or type another topic') : T('Type a topic from your notes, e.g. photosynthesis')),
    send: (text) => tcDefaultSend(text),
    voice: { lang: () => getLang(), onResult: (text, rep) => tcDefaultSend(text, rep) },
  }));
  tcChat.setChips([
    { label: () => T('Prepare the class'), run: () => void tcPlan(tcArgs()), primary: true },
    { label: () => T('Rehearse the explanation'), run: () => { tcChat.bot(() => p(tcLast ? T('Explain the topic below as you would to the class and I will tell you which ideas from your notes you covered.') : T('Prepare a class first, then rehearse your explanation here.'))); tcChat.focus(); } },
    { label: () => T('Practice student questions'), run: () => void tcStudents() },
    { label: () => T('Add notes'), run: () => openPanel('tab-teach', 'tcn-text') },
  ]);
  tcWelcome();
  $('tab-teach').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('teach', tcChat, () => {
    tcLast = null; tcSubject = '';
    tcChat.clear(); tcChat.setMode(null); tcWelcome(); void tcLoad();
  });
  $('tc-go').onclick = () => void tcPlan(tcArgs());
  sel('tc-subject').addEventListener('change', (e) => { tcSubject = (e.target as HTMLSelectElement).value; void tcLoad(); });
  bindDocForm({ tab: 'teach', kind: 'tcn-kind', title: 'tcn-title', subject: 'tcn-subject', text: 'tcn-text', add: 'tcn-add', imp: 'tcn-import', msg: 'tcn-msg' }, () => tcLoad());
  void tcLoad();
}
