// Pestaña Entrevista: sesión con tu CV y la oferta, práctica, tu CV frente a la oferta y tu progreso.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../../shared';
import { getLang, T, translateRendered } from '../../i18n';
import { Chat, esc, type BotMsg, type Mode } from '../chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from '../guide';
import type { VoiceReport } from '../voice';
import { spark } from './coach';
import { $, SetupField, api, bindDocForm, btn, bullets, catName, days, errMsg, kindName, levelName, newSession, normW, on, openPanel, p, renderDocs, saveFields, sel, sessionSetup, tags, words } from './common';
import { mockIntro, mockStop } from './mock';
import { makePractice } from './practice';
import { subject } from './study';

// ═══════════════════════════ ENTREVISTA ═══════════════════════════
export let ivChat: Chat;
export let ivPractice: ReturnType<typeof makePractice>;
export let ivStats: InterviewStats | null = null;

export function ivStatsLine() {
  const s = ivStats;
  $('iv-stats').innerHTML = s ? T('To review today: <b>{due}</b> · New: <b>{fresh}</b> · Streak: <b>{streak}</b>', { due: s.due, fresh: s.fresh, streak: days(s.streak) }) : '';
}
export async function ivRefreshStats() {
  try { ivStats = await api.invoke('prep:iv:state', { lang: sel('iv-lang').value }); } catch { /* sin datos todavía */ }
  ivStatsLine();
}

export async function ivDocs() {
  const all: DocMeta[] = await api.invoke('prep:docs:list', 'interview');
  renderDocs($('ivd-list'), all.filter((d) => ['cv', 'job', 'iq'].includes(d.kind)), () => void ivDocs(), false);
}

/** Tu CV frente a la oferta: lo que piden y tienes, lo que falta y lo que sobra. */
export async function ivGap() {
  let gap: { gap: GapReport; job?: string; cv?: string } | null = await api.invoke('prep:iv:gap');
  ivChat.bot(() => {
    if (!gap) return p(T('Add a job posting first (side panel › My documents). With your CV too, I can tell you which skills they ask for are missing from it.'));
    const g = gap.gap;
    const named = (a: { name: string; n: number }[]) => a.map((x) => (x.n > 1 ? `${x.name} ×${x.n}` : x.name));
    let html = `<h3>${esc(T('Your CV against the job posting'))}</h3>
      <p class="muted small">${esc(T('Job posting: {job}', { job: gap.job ?? '' }))}${gap.cv ? ' · ' + esc(T('CV: {cv}', { cv: gap.cv })) : ''}</p>`;
    if (!gap.cv) html += p(T('Add your CV to see which of the skills they ask for are missing from it.'));
    if (g.matched.length) html += `<div class="box"><h4>${esc(T('They ask for it and your CV shows it'))}</h4>${tags(named(g.matched), 'ok')}</div>`;
    if (g.missing.length) html += `<div class="box"><h4>${esc(gap.cv ? T('They ask for it and your CV does not mention it') : T('Skills they ask for'))}</h4>${tags(named(g.missing), gap.cv ? 'bad' : '')}</div>`;
    if (gap.cv && g.keywords.lack.length) html += `<div class="box"><h4>${esc(T('Topics that repeat in the posting and are missing from your CV'))}</h4>${tags(g.keywords.lack, 'bad')}</div>`;
    if (gap.cv && g.extra.length) html += `<div class="box"><h4>${esc(T('On your CV but not asked for'))}</h4>${tags(g.extra)}</div>`;
    return html + `<p class="muted small">${esc(T('Add the missing skills to your CV only if you really have them: be ready to explain the gaps honestly.'))}</p>
      <div class="row">${btn('practice', T('Practice with questions from these documents'), true)}</div>`;
  }, (el) => on(el, { practice: () => { sel('iv-cat').value = 'docs'; sel('iv-level').value = 'all'; void ivPractice.run(); } }),
  async () => { gap = await api.invoke('prep:iv:gap'); });
}

/** Tu progreso: puntuaciones, racha y medias por nivel y tipo. */
export async function ivProgress() {
  let s: InterviewStats = await api.invoke('prep:iv:state', { lang: sel('iv-lang').value });
  ivChat.bot(() => {
    if (!s.answered) return p(T('No practice yet. Your scores will show up here.'));
    const bar = (label: string, e: { n: number; avg: number }) => `<div class="bar-row"><span>${esc(label)}</span><div class="meter"><i style="width:${e.avg}%"></i></div><small>${e.avg} · ${esc(T('{n} answers', { n: e.n }))}</small></div>`;
    const lv = [1, 2, 3].filter((l) => s.byLevel[l]).map((l) => bar(levelName(l), s.byLevel[l]));
    const ct = Object.keys(s.byCat).sort().map((k) => bar(catName(k), s.byCat[k]));
    return `<h3>${esc(T('Your progress'))}</h3>
      <div class="tiles">
        <div class="tile"><b>${s.answered}</b><span>${esc(T('questions practiced'))}</span></div>
        <div class="tile"><b>${s.streak}</b><span>${esc(T('day streak'))}</span></div>
        <div class="tile"><b>${s.due}</b><span>${esc(T('to review today'))}</span></div>
        <div class="tile"><b>${s.fresh}</b><span>${esc(T('new questions'))}</span></div>
      </div>
      ${s.recent.length ? `<h4 class="ask">${esc(T('Your last scores'))}</h4><div class="spark">${s.recent.map((v) => `<i style="height:${Math.max(4, v)}%" title="${v}"></i>`).join('')}</div>` : ''}
      ${lv.length ? `<h4 class="ask">${esc(T('Average score by level'))}</h4><div class="bars">${lv.join('')}</div>` : ''}
      ${ct.length ? `<h4 class="ask">${esc(T('Average score by type'))}</h4><div class="bars">${ct.join('')}</div>` : ''}
      <div class="row">${btn('reset', T('Reset interview progress'))}</div>`;
  }, (el) => on(el, {
    reset: async () => {
      if (!confirm(T('Delete your interview history and review schedule? This can\'t be undone.'))) return;
      await api.invoke('prep:reset', 'interview');
      ivChat.bot(() => p(T('Interview progress reset.')));
      void ivRefreshStats();
    },
  }), async () => { s = await api.invoke('prep:iv:state', { lang: sel('iv-lang').value }); });
}

/** Sin práctica en marcha, lo que escribes se entiende así: un texto largo es un documento; uno corto, una orden sencilla. */
export async function ivDefaultSend(text: string) {
  ivChat.me(text);
  if (words(text) >= 40) { offerSave(ivChat, 'interview', text, [['job', T('Job posting')], ['cv', T('My CV')], ['iq', T('Question bank')]], async () => { await ivDocs(); await ivRefreshStats(); }); return; }
  const t = normW(text);
  if (/\b(start|go|practi|ready|begin|empez|comenz|practic|listo|vamos)/.test(t)) { void ivPractice.run(); return; }
  if (/(progress|progreso|score|nota|stat|racha|streak)/.test(t)) { void ivProgress(); return; }
  if (/\b(cv|job|oferta|empleo|puesto|compar|gap|skill|habilid|resume)/.test(t)) { void ivGap(); return; }
  ivChat.bot(() => `${p(T('I work without AI, so I understand a few simple requests:'))}
    ${bullets([T('«start» to get interview questions'), T('«progress» to see your scores'), T('«compare» to check your CV against the job posting'), T('paste a CV or a job posting to save it')])}`);
}

/** Un texto largo pegado en el chat: se pregunta qué es y se guarda en la biblioteca. */
export function offerSave(chat: Chat, tab: PrepTab, text: string, kinds: [string, string][], after: () => Promise<void>, extra?: { label: () => string; run: () => void }) {
  let saved: DocMeta | null = null, chosen = '';
  const msg = chat.bot(() => saved
    ? p(T('Saved «{title}» as {kind} ✓', { title: saved.title, kind: kindName(chosen) }))
    : `${p(T('That looks like a document. What is it? I will save it in your library.'))}
      <div class="row">${kinds.map(([k], i) => btn('k' + i, kindName(k), i === 0)).join('')}${extra ? btn('extra', extra.label()) : ''}</div>`,
  (el) => {
    const acts: Record<string, () => void> = {};
    kinds.forEach(([k], i) => (acts['k' + i] = async () => {
      try {
        saved = await api.invoke('prep:docs:add', { kind: k, title: '', subject: '', text, tab });
        chosen = k;
        msg.update();
        await after();
      } catch (e) { chat.error(errMsg(e)); }
    }));
    if (extra) acts.extra = () => extra.run();
    on(el, acts);
  });
}

/** Bienvenida de Entrevista y el inicio de la sesión: pegas la oferta y tu CV (si quieres) y empieza la práctica. */
export function ivWelcome() {
  ivChat.bot(() => `<h3>${esc(T('Interview practice'))}</h3>
    ${p(T('I will ask you interview questions one at a time, from basic to advanced. Answer by writing or by voice (microphone button) and I will check your answer, your tone and show you how to make it stronger.'))}
    ${p(T('Stuck? Under each question you have a picture of the structure, hints, an answer template, a step-by-step builder and example answers. Practicing earns you points and levels.'))}`);
  const fields: SetupField[] = [
    { key: 'job', kind: 'job', rows: 3, label: () => T('Job posting (optional)'), placeholder: () => T('Paste the job posting: the questions will be about this job') },
    { key: 'cv', kind: 'cv', rows: 3, label: () => T('Your CV (optional)'), placeholder: () => T('Paste your CV: the questions will be about your experience') },
  ];
  sessionSetup(ivChat, {
    tab: 'interview', fields,
    title: () => T('Start an interview session'),
    intro: () => T('Paste the job posting and your CV if you have them (or leave them empty for general questions), then press «Start session».'),
    startLabel: () => T('▶ Start session'),
    start: async (vals) => {
      const saved = await saveFields('interview', fields, vals);
      await ivDocs(); await ivRefreshStats();
      void ivPractice.run();
      return saved.length ? T('Using in this session: {list}.', { list: saved.map((d) => kindName(d.kind)).join(', ') }) : T('Using the general question bank (no CV or job posting in this session).');
    },
  });
}

export function initInterview() {
  const root = $('tab-interview').querySelector<HTMLElement>('.chat-main')!;
  ivChat = new Chat(root, () => ({ placeholder: () => T('Type «start» or paste your CV or a job posting'), send: ivDefaultSend }));
  ivPractice = makePractice({
    chat: ivChat, level: 'iv-level', cat: 'iv-cat', lang: 'iv-lang', count: 'iv-count', cv: 'iv-usecv',
    intro: (n) => T('Here we go: {n} questions. Answer each one below as if you were speaking; I will check the structure, the key ideas and the length.', { n }),
    onStats: (s) => { ivStats = s; ivStatsLine(); },
  });
  ivChat.setChips([
    { label: () => T('Start practice'), run: () => { mockStop?.(); void ivPractice.run(); }, primary: true },
    { label: () => T('🎤 Mock interview'), run: () => mockIntro() },
    { label: () => T('Compare my CV with the job'), run: () => void ivGap() },
    { label: () => T('My progress'), run: () => void ivProgress() },
    { label: () => T('Add documents'), run: () => openPanel('tab-interview', 'ivd-text') },
  ]);
  ivWelcome();
  $('tab-interview').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('interview', ivChat, () => {
    mockStop?.(); ivPractice.reset(); ivChat.clear(); ivChat.setMode(null); ivWelcome(); void ivDocs(); void ivRefreshStats();
  });
  bindDocForm({ tab: 'interview', kind: 'ivd-kind', title: 'ivd-title', text: 'ivd-text', add: 'ivd-add', imp: 'ivd-import', msg: 'ivd-msg' }, async () => { await ivDocs(); await ivRefreshStats(); });
  sel('iv-lang').addEventListener('change', () => void ivRefreshStats());
  void ivDocs(); void ivRefreshStats();
}
