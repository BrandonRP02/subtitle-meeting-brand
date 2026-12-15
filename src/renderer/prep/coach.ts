// Pestaña Coach: tus hábitos en las reuniones, agendas y ensayos de situaciones de trabajo.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../../shared';
import { getLang, T, translateRendered } from '../../i18n';
import { Chat, esc, type BotMsg, type Mode } from '../chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from '../guide';
import type { VoiceReport } from '../voice';
import { $, SetupField, api, btn, bullets, busy, errMsg, gainXp, mmss, newSession, on, openPanel, p, sel, sessionSetup, tags, timelineHtml, words } from './common';
import { makePractice } from './practice';

// ═══════════════════════════ COACH ═══════════════════════════
export let coChat: Chat;
export let coPractice: ReturnType<typeof makePractice>;
export const spark = (vals: number[], max: number, label: string) => `<div class="spark" title="${esc(label)}">${vals.map((v) => `<i style="height:${Math.max(6, Math.round((Math.min(v, max) / max) * 100))}%" title="${v}"></i>`).join('')}</div>`;
export const tipBoxes = (t: CoachTips) => `${t.work.length ? `<div class="box"><h4>${esc(T('To work on'))}</h4>${bullets(t.work)}</div>` : ''}${t.good.length ? `<div class="box good"><h4>${esc(T('Already working well'))}</h4>${bullets(t.good)}</div>` : ''}`;

export async function coHabits() {
  let o: CoachOverview = await api.invoke('prep:coach:overview');
  coChat.bot(() => habitsHtml(o), undefined, async () => { o = await api.invoke('prep:coach:overview'); });
}

export function habitsHtml(o: CoachOverview) {
  if (!o.meetings.length) return `${p(T('Not enough of your own speech yet. Record a few meetings in the Live tab with your microphone on (at least {n} words from you in each) and your habits will show up here.', { n: 30 }))}
    ${o.skipped ? `<p class="muted small">${esc(T('{n} saved meetings had too little of your speech to measure.', { n: o.skipped }))}</p>` : ''}`;
  const rows = o.meetings, S = rows.map((r) => r.stats);
  const n = S.length, avg = (f: (s: CoachStats) => number) => S.reduce((a, s) => a + f(s), 0) / n;
  const withOthers = S.filter((s) => s.others);
  const share = withOthers.length ? Math.round(withOthers.reduce((a, s) => a + s.talkShare, 0) / withOthers.length) : 0;
  const chrono = rows.slice().reverse();
  return `<h3>${esc(T('Your habits in your last meetings'))}</h3>
    <div class="tiles">
      <div class="tile"><b>${n}</b><span>${esc(T('meetings measured'))}</span></div>
      <div class="tile"><b>${withOthers.length ? share + '%' : '—'}</b><span>${esc(T('of the talking time was yours'))}</span></div>
      <div class="tile"><b>${Math.round(avg((s) => s.fillers) * 10) / 10}</b><span>${esc(T('fillers per 100 words'))}</span></div>
      <div class="tile"><b>${S.reduce((a, s) => a + s.questions, 0)}</b><span>${esc(T('questions you asked'))}</span></div>
    </div>
    ${tipBoxes(o.habits)}
    <details class="tip"><summary>${esc(T('What is a good number?'))}</summary>${bullets([
      T('Talking time: 40–60% is balanced in a discussion; much more leaves little room for the others.'),
      T('Fillers: under 4 per 100 words sounds natural. A short pause works better than «um».'),
      T('Questions: one or two per meeting show you are listening.'),
      T('Promises: say who does what and by when.')])}</details>
    <div class="box"><h4>${esc(T('Fillers per 100 words, oldest to newest'))}</h4>${spark(chrono.map((r) => r.stats.fillers), 10, T('Fillers per 100 words, oldest to newest'))}</div>
    <details class="tip"><summary>${esc(T('Meeting by meeting'))}</summary>
    ${rows.map((r) => `<div class="item-card"><h3>${esc(new Date(r.startedAt).toLocaleDateString(getLang()))} · ${esc(r.title)}</h3>
      <div class="tags"><span class="tag">${esc(T('{n} min', { n: r.stats.minutes }))}</span>
        ${r.stats.others ? `<span class="tag">${esc(T('{n}% talking', { n: r.stats.talkShare }))}</span>` : ''}
        ${r.stats.wpm ? `<span class="tag">${esc(T('{n} words/min', { n: r.stats.wpm }))}</span>` : ''}
        <span class="tag">${esc(T('{n} fillers/100', { n: r.stats.fillers }))}</span>
        <span class="tag">${esc(T('{n} questions', { n: r.stats.questions }))}</span>
        <span class="tag">${esc(T('longest turn {n}', { n: mmss(r.stats.longest) }))}</span>
        ${r.stats.commitments ? `<span class="tag">${esc(T('{a} of {b} promises with a date', { a: r.stats.dated, b: r.stats.commitments }))}</span>` : ''}
        ${r.stats.others ? `<span class="tag ${r.stats.closing ? 'ok' : ''}">${esc(r.stats.closing ? T('closed with a recap') : T('no closing recap'))}</span>` : ''}</div>
      ${tipBoxes(r.tips)}</div>`).join('')}</details>
    <p class="muted small">${esc(T('Only what you said is measured, from your saved transcripts and on your PC. A speech-to-text transcript can miss fillers and questions, so treat the numbers as a guide, not a grade.'))}</p>`;
}

/** La agenda: la primera línea es el objetivo; las demás (o lo que va tras «:» separado por comas), los temas. */
export async function coAgenda(text: string) {
  coChat.me(text);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let goal = lines[0] ?? '', topics = lines.slice(1);
  if (!topics.length && /[:—]/.test(goal)) { const [g, rest] = goal.split(/[:—]/, 2); goal = g.trim(); topics = rest.split(/[,;]/).map((x) => x.trim()).filter(Boolean); }
  const args = { goal, topics, minutes: Number(sel('cop-min').value), kind: sel('cop-kind').value, lang: sel('cop-lang').value };
  try {
    let r: { plan: AgendaPlan; markdown: string } = await api.invoke('prep:coach:agenda', args);
    let msgTxt = '';
    coChat.bot(() => agendaHtml(r.plan), (el) => {
      const say = (t: string) => { msgTxt = t; const m = el.querySelector('[data-msg]'); if (m) m.textContent = t; };
      on(el, {
        copy: async () => { try { await api.invoke('clipboard:copy', r.markdown); say(T('Copied.')); } catch (e) { say(errMsg(e)); } },
        save: async (b) => { try { const f = await busy(b, () => api.invoke('prep:coach:save', args) as Promise<string | null>); if (f) say(T('Saved to {path}', { path: f })); } catch (e) { say(errMsg(e)); } },
      });
      if (msgTxt) say(msgTxt);
    }, async () => { r = await api.invoke('prep:coach:agenda', args); });
    gainXp(3);
  } catch (e) { coChat.error(errMsg(e)); }
}

export function agendaHtml(pl: AgendaPlan) {
  let at = 0;
  return `<h3>${esc(pl.title)}</h3>
    <p class="flow-title">${esc(T('🕒 Your meeting at a glance'))}</p>${timelineHtml(pl.items.map((it) => ({ label: it.title, min: it.minutes })))}
    <div class="box good"><h4>${esc(T('Agenda'))}</h4>${pl.items.map((it) => { const s = at; at += it.minutes; return `<div class="doc-row"><span class="chip">${s}–${at} min</span><div class="grow"><div class="t">${esc(it.title)}</div>${it.note ? `<small>${esc(it.note)}</small>` : ''}</div></div>`; }).join('')}</div>
    <div class="box"><h4>${esc(T('How to open'))}</h4>${pl.opening.map((x) => `<p>«${esc(x)}»</p>`).join('')}</div>
    <div class="box"><h4>${esc(T('Useful questions'))}</h4>${bullets(pl.questions)}</div>
    <div class="box"><h4>${esc(T('Roles'))}</h4>${bullets(pl.roles)}</div>
    <div class="box"><h4>${esc(T('Before you close'))}</h4>${bullets(pl.closing)}</div>
    <div class="row">${btn('copy', T('Copy as Markdown'), true)}${btn('save', T('Save as file…'))}<span class="muted small" data-msg></span></div>`;
}

export function initCoach() {
  const root = $('tab-coach').querySelector<HTMLElement>('.chat-main')!;
  coChat = new Chat(root, () => ({
    placeholder: () => T('Goal of your next meeting, e.g. decide the launch date'),
    note: () => T('Topics on new lines (Shift+Enter) · Enter to build the agenda'),
    send: coAgenda,
  }));
  coPractice = makePractice({
    chat: coChat, level: 'cr-level', cat: 'cr-cat', lang: 'cr-lang', count: 'cr-count',
    intro: (n) => T('Let us rehearse {n} typical work situations. Write what you would say; I will check the structure and the key ideas.', { n }),
  });
  coChat.setChips([
    { label: () => T('My habits'), run: () => void coHabits(), primary: true },
    { label: () => T('Plan a meeting'), run: () => { coChat.bot(() => p(T('Write the goal of the meeting below. Add the topics on new lines (Shift+Enter), or after a colon: «Decide the launch date: budget, risks». Length and type are in the side panel.'))); coChat.focus(); } },
    { label: () => T('Rehearse a situation'), run: () => void coPractice.run() },
    { label: () => T('Options'), run: () => openPanel('tab-coach') },
  ]);
  coWelcome();
  $('tab-coach').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('coach', coChat, () => {
    coPractice.reset(); coChat.clear(); coChat.setMode(null); coWelcome();
  });
}

/** Bienvenida de Coach y el inicio de la sesión: el objetivo y los temas de tu próxima reunión. */
export function coWelcome() {
  coChat.bot(() => `<h3>${esc(T('Meeting coach'))}</h3>
    ${p(T('I can show you how you come across in your saved meetings, build a timed agenda for your next one, or rehearse typical situations with you: being interrupted, disagreeing, giving bad news…'))}`);
  const fields: SetupField[] = [
    { key: 'goal', label: () => T('Goal of the meeting'), placeholder: () => T('E.g. decide the launch date') },
    { key: 'topics', rows: 3, label: () => T('Topics (one per line, optional)'), placeholder: () => T('E.g. Budget, risks, next steps') },
  ];
  sessionSetup(coChat, {
    tab: 'coach', fields,
    title: () => T('Start a meeting session'),
    intro: () => T('Write the goal of your next meeting and its topics and press «Start session»: I will build the agenda, and then you can rehearse what to say.'),
    startLabel: () => T('▶ Start session'),
    start: async (vals) => {
      const goal = (vals.goal ?? '').trim();
      if (!goal) throw new Error(T('Write the goal of the meeting first.'));
      void coAgenda([goal, ...(vals.topics ?? '').split('\n')].join('\n'));
      return T('Meeting: {g}', { g: goal });
    },
  });
}
