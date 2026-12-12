// Pestañas «Interview» y «Study»: práctica de entrevista, documentos, progreso, tarjetas, cuestionarios, búsqueda en tus
// apuntes y desglose de tareas. Toda la lógica (preguntas, evaluación, repaso) vive en el proceso principal y no usa IA.
import type { AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../shared';
import { getLang, T } from '../i18n';

const api = window.api;
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const errMsg = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const tags = (items: string[], cls = '') => (items.length ? `<div class="tags">${items.map((x) => `<span class="tag ${cls}">${esc(x)}</span>`).join('')}</div>` : '');

const levelName = (l: number) => (l === 1 ? T('Basic') : l === 2 ? T('Intermediate') : T('Advanced'));
const catName = (c: string) => ({
  intro: T('About you'), behavioral: T('Behavioral (STAR)'), situational: T('Situational'), thinking: T('Problem solving'),
  closing: T('Closing'), meeting: T('Work meetings'), docs: T('From my CV and job posting'), custom: T('My own question banks'),
} as Record<string, string>)[c] ?? c;
const kindName = (k: string) => (k === 'cv' ? T('CV') : k === 'job' ? T('Job posting') : k === 'iq' ? T('Question bank') : k === 'qa' ? T('Q&A') : k === 'assignment' ? T('Assignment') : T('Notes'));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// ---------- Resaltado de las palabras buscadas (misma raíz de 5 letras que usa la búsqueda) ----------
const normW = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const stemW = (w: string) => { const n = normW(w); return n.length > 5 ? n.slice(0, 5) : n; };
function highlight(text: string, stems: string[]): string {
  const set = new Set(stems);
  let out = '', last = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    out += esc(text.slice(last, m.index)) + (set.has(stemW(m[0])) ? `<mark>${esc(m[0])}</mark>` : esc(m[0]));
    last = (m.index ?? 0) + m[0].length;
  }
  return out + esc(text.slice(last));
}

// ---------- Pestañas internas (Práctica · Documentos · Progreso…) ----------
function segments(segId: string, prefix: string, onShow: (p: string) => void) {
  const root = $(segId);
  const show = (p: string) => {
    root.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
    root.closest('.tab')!.querySelectorAll<HTMLElement>('.pane').forEach((el) => el.classList.toggle('on', el.id === `${prefix}-${p}`));
    onShow(p);
  };
  root.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => show(b.dataset.p!)));
  return show;
}
const activePane = (segId: string) => $(segId).querySelector<HTMLButtonElement>('button.on')?.dataset.p ?? '';
const tabActive = (id: string) => $(id).classList.contains('active');

// Evita pulsar «Guardar» dos veces mientras llega la respuesta
async function busy<T2>(btn: HTMLButtonElement, fn: () => Promise<T2>): Promise<T2 | undefined> {
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

// ═══════════════════════════ ENTREVISTA ═══════════════════════════
let ivQs: Question[] = [];
let ivI = 0;
let ivTimer: number | undefined;
let ivT0 = 0;
const ivScores: number[] = [];
const ivMisses = new Map<string, { n: number; msg: string }>();
let ivLast = { level: 'mix', cat: 'all', lang: 'ui', count: 10 };

const stage = () => $('iv-stage');

function ivStatsLine(s: InterviewStats) {
  $('iv-stats').innerHTML = T('To review today: <b>{due}</b> · New: <b>{fresh}</b> · Streak: <b>{streak}</b> days', { due: s.due, fresh: s.fresh, streak: s.streak });
}
async function ivRefreshState() {
  try { ivStatsLine(await api.invoke('prep:iv:state', { lang: ($('iv-lang') as HTMLSelectElement).value })); } catch { /* sin datos todavía */ }
}

function ivIdle() {
  clearInterval(ivTimer);
  stage().innerHTML = `<div class="empty"><svg viewBox="0 0 24 24"><path d="M3 8h18v11H3zM9 8V5h6v3M3 13h18M11 13h2"/></svg><p>${esc(T('Choose the level and type of question, then press «Start practice».'))}</p></div>`;
}

async function ivStart() {
  const sel = (id: string) => ($(id) as HTMLSelectElement).value;
  ivLast = { level: sel('iv-level'), cat: sel('iv-cat'), lang: sel('iv-lang'), count: Number(sel('iv-count')) };
  const r: { questions: Question[]; stats: InterviewStats } = await api.invoke('prep:iv:start', ivLast);
  ivStatsLine(r.stats);
  ivQs = r.questions; ivI = 0; ivScores.length = 0; ivMisses.clear();
  if (!ivQs.length) {
    stage().innerHTML = `<div class="empty"><p>${esc(T('No questions match. Add your CV or a job posting under «My documents», or choose another type.'))}</p></div>`;
    return;
  }
  ivShow();
}

function ivShow() {
  const q = ivQs[ivI];
  clearInterval(ivTimer);
  ivT0 = Date.now();
  stage().innerHTML = `
    <div class="qhead">
      <span class="chip lv${q.level}">${esc(levelName(q.level))}</span>
      <span class="chip">${esc(catName(q.cat))}</span>
      ${q.from ? `<span class="chip hot" title="${esc(q.from)}">📄 ${esc(q.from.length > 28 ? q.from.slice(0, 28) + '…' : q.from)}</span>` : ''}
      <span class="grow"></span><span class="qtime" id="iv-time">0:00</span>
      <span class="chip">${ivI + 1} / ${ivQs.length}</span>
    </div>
    <div class="qtext">${esc(q.text)}</div>
    <details class="tip"><summary>${esc(T('What are they looking for?'))}</summary><p>${esc(q.tip)}</p></details>
    <textarea class="answer" id="iv-ans" spellcheck="true" placeholder="${esc(T('Answer as if you were saying it out loud. Ctrl+Enter to check it.'))}"></textarea>
    <div class="row">
      <button class="cta small" id="iv-eval" type="button">${esc(T('Check my answer'))}</button>
      <button class="ghost" id="iv-reveal" type="button">${esc(T('Show a model structure'))}</button>
      <span class="grow"></span>
      <button class="ghost" id="iv-skip" type="button">${esc(T('Skip'))}</button>
    </div>
    <div id="iv-fb"></div>`;
  const tick = () => { const el = document.getElementById('iv-time'); if (el) el.textContent = mmss(Math.floor((Date.now() - ivT0) / 1000)); };
  ivTimer = window.setInterval(tick, 1000);
  const ans = $<HTMLTextAreaElement>('iv-ans');
  ans.focus();
  ans.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void ivEvaluate(); } });
  $('iv-eval').onclick = () => void ivEvaluate();
  $('iv-reveal').onclick = () => ivGrading(q, undefined, undefined);
  $('iv-skip').onclick = () => ivNext();
}

async function ivEvaluate() {
  const q = ivQs[ivI];
  const ans = $<HTMLTextAreaElement>('iv-ans').value;
  const btn = $<HTMLButtonElement>('iv-eval');
  try {
    const r = await busy(btn, () => api.invoke('prep:iv:evaluate', { id: q.id, answer: ans }) as Promise<{ feedback: Feedback; grade: number }>);
    if (!r) return;
    ivGrading(q, r.feedback, r.grade);
  } catch (e) { $('iv-fb').innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; }
}

/** Resultado de la evaluación (o solo la estructura modelo) y los botones de «¿cómo te fue?», que fijan cuándo vuelve a salir. */
function ivGrading(q: Question, fb: Feedback | undefined, suggested: number | undefined) {
  clearInterval(ivTimer);
  $<HTMLTextAreaElement>('iv-ans').readOnly = true;
  $<HTMLButtonElement>('iv-eval').hidden = true;
  $<HTMLButtonElement>('iv-reveal').hidden = true;
  $<HTMLButtonElement>('iv-skip').hidden = true;
  let html = '';
  if (fb && fb.checks.length > 1) {
    const cls = fb.score >= 75 ? 'good' : fb.score >= 50 ? 'mid' : 'low';
    for (const c of fb.checks) if (!c.ok) { const e = ivMisses.get(c.id) ?? { n: 0, msg: c.msg }; ivMisses.set(c.id, { n: e.n + 1, msg: c.msg }); }
    html += `<div class="score ${cls}"><div class="score-num">${fb.score}<small> / 100</small></div><div class="meter"><i style="width:${fb.score}%"></i></div></div>
      <ul class="checks">${fb.checks.map((c) => `<li class="${c.ok ? 'ok' : 'bad'}"><span>${esc(c.msg)}</span><span class="pts">${c.points}/${c.max}</span></li>`).join('')}</ul>`;
    if (fb.misses.length) html += `<div class="box"><h4>${esc(T('Ideas worth adding'))}</h4>${tags(fb.misses, 'bad')}</div>`;
    if (fb.hits.length) html += `<div class="box"><h4>${esc(T('Ideas you covered'))}</h4>${tags(fb.hits, 'ok')}</div>`;
    html += `<p class="muted small">${esc(T('This is a checklist of form (structure, figures, key ideas, wording), not a judge of whether your content is good or true. Use it to rehearse.'))}</p>`;
  }
  html += `<div class="box good"><h4>${esc(q.src === 'custom' ? T('Your model answer') : T('Structure of a strong answer'))}</h4><p>${esc(q.outline)}</p></div>
    <div class="box"><h4>${esc(T('How did it go? This decides when you will see this question again'))}</h4>
      <div class="grades">${[0, 1, 2, 3].map((g) => `<button class="ghost g${g}${g === suggested ? ' sug' : ''}" data-g="${g}" type="button">${esc(g === 0 ? T('Again') : g === 1 ? T('Hard') : g === 2 ? T('Good') : T('Easy'))}</button>`).join('')}</div></div>`;
  $('iv-fb').innerHTML = html;
  $('iv-fb').querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      const stats: InterviewStats = await api.invoke('prep:iv:grade', { id: q.id, grade: Number(b.dataset.g), ...(fb && fb.checks.length > 1 ? { score: fb.score } : {}) });
      if (fb && fb.checks.length > 1) ivScores.push(fb.score);
      ivStatsLine(stats);
      ivNext();
    } catch (e) { b.disabled = false; $('iv-fb').insertAdjacentHTML('afterbegin', `<p class="error">${esc(errMsg(e))}</p>`); }
  }));
  $('iv-fb').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function ivNext() {
  if (++ivI < ivQs.length) { ivShow(); return; }
  clearInterval(ivTimer);
  const avg = ivScores.length ? Math.round(ivScores.reduce((a, b) => a + b, 0) / ivScores.length) : null;
  const worst = [...ivMisses.values()].sort((a, b) => b.n - a.n).slice(0, 3);
  stage().innerHTML = `<h2 style="margin:0 0 8px">${esc(T('Practice complete'))}</h2>
    <div class="tiles"><div class="tile"><b>${ivQs.length}</b><span>${esc(T('questions'))}</span></div>
      ${avg === null ? '' : `<div class="tile"><b>${avg}</b><span>${esc(T('average score'))}</span></div>`}</div>
    ${worst.length ? `<h3 class="sec">${esc(T('What to work on first'))}</h3><ul class="checks">${worst.map((w) => `<li class="bad"><span>${esc(w.msg)}</span><span class="pts">×${w.n}</span></li>`).join('')}</ul>` : ''}
    <p class="muted small">${esc(T('The questions you rated «Again» or «Hard» come back soon; the easy ones wait longer.'))}</p>
    <div class="row"><button class="cta small" id="iv-again" type="button">${esc(T('Practice again'))}</button></div>`;
  $('iv-again').onclick = () => void ivStart().catch((e) => { stage().innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; });
}

// ---------- Mis documentos (CV, oferta, bancos de preguntas) ----------
const IV_KINDS = ['cv', 'job', 'iq'];

async function ivdRender() {
  const docs: DocMeta[] = (await api.invoke('prep:docs:list')).filter((d: DocMeta) => IV_KINDS.includes(d.kind));
  const gap: { gap: GapReport; job?: string; cv?: string } | null = await api.invoke('prep:iv:gap');
  let html = `<div class="card-head"><h2>${esc(T('Your documents'))}</h2></div>`;
  html += docs.length ? docs.map((d) => `<div class="doc-row"><div class="grow"><div class="t">${esc(d.title)}</div><small>${esc(kindName(d.kind))} · ${T('{n} words', { n: d.words })}</small></div>
      <button class="ghost danger" data-del="${d.id}" type="button">${esc(T('Delete'))}</button></div>`).join('')
    : `<p class="muted">${esc(T('Nothing here yet. Paste a job posting and your CV on the left.'))}</p>`;
  if (gap) {
    const g = gap.gap;
    const named = (a: { name: string; n: number }[]) => a.map((x) => (x.n > 1 ? `${x.name} ×${x.n}` : x.name));
    html += `<h3 class="sec">${esc(T('Your CV against the job posting'))}</h3>
      <p class="muted small">${esc(T('Job posting: {job}', { job: gap.job ?? '' }))}${gap.cv ? ' · ' + esc(T('CV: {cv}', { cv: gap.cv })) : ''}</p>`;
    if (!gap.cv) html += `<p class="hint-box">${esc(T('Add your CV to see which of the skills they ask for are missing from it.'))}</p>`;
    if (g.matched.length) html += `<div class="box"><h4>${esc(T('They ask for it and your CV shows it'))}</h4>${tags(named(g.matched), 'ok')}</div>`;
    if (g.missing.length) html += `<div class="box"><h4>${esc(gap.cv ? T('They ask for it and your CV does not mention it') : T('Skills they ask for'))}</h4>${tags(named(g.missing), gap.cv ? 'bad' : '')}</div>`;
    if (gap.cv && g.keywords.lack.length) html += `<div class="box"><h4>${esc(T('Topics that repeat in the posting and are missing from your CV'))}</h4>${tags(g.keywords.lack, 'bad')}</div>`;
    if (gap.cv && g.extra.length) html += `<div class="box"><h4>${esc(T('On your CV but not asked for'))}</h4>${tags(g.extra)}</div>`;
    html += `<div class="row"><button class="cta small" id="ivd-practice" type="button">${esc(T('Practice with questions from these documents'))}</button></div>
      <p class="muted small">${esc(T('Add the missing skills to your CV only if you really have them: be ready to explain the gaps honestly.'))}</p>`;
  }
  $('ivd-side').innerHTML = html;
  $('ivd-side').querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm(T('Delete this document?'))) return;
    await api.invoke('prep:docs:delete', b.dataset.del);
    void ivdRender();
  }));
  const go = document.getElementById('ivd-practice');
  if (go) go.onclick = () => {
    ($('iv-cat') as HTMLSelectElement).value = 'docs';
    ($('iv-level') as HTMLSelectElement).value = 'all';
    showIv('practice');
    void ivStart().catch((e) => { stage().innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; });
  };
}

function bindDocForm(p: { kind: string; title: string; subject?: string; text: string; add: string; imp: string; msg: string }, after: () => void | Promise<void>) {
  const msg = $(p.msg);
  const say = (m: string, good = false) => { msg.textContent = m; msg.className = 'key-state ' + (good ? 'good' : 'muted'); };
  $<HTMLButtonElement>(p.add).onclick = async (ev) => {
    const text = $<HTMLTextAreaElement>(p.text).value;
    if (!text.trim()) { $(p.text).focus(); return; }
    try {
      await busy(ev.currentTarget as HTMLButtonElement, () => api.invoke('prep:docs:add', {
        kind: ($(p.kind) as HTMLSelectElement).value, title: $<HTMLInputElement>(p.title).value, subject: p.subject ? $<HTMLInputElement>(p.subject).value : '', text }));
      $<HTMLTextAreaElement>(p.text).value = ''; $<HTMLInputElement>(p.title).value = '';
      say(T('Added ✓'), true);
      await after();
    } catch (e) { say(errMsg(e)); }
  };
  const report = async (r: { added: DocMeta[]; errors: string[] }) => {
    say(r.errors.length ? r.errors.join(' · ') : r.added.length ? T('{n} file(s) added ✓', { n: r.added.length }) : '', !r.errors.length && r.added.length > 0);
    if (r.added.length) await after();
  };
  const kindVal = () => ($(p.kind) as HTMLSelectElement).value;
  const subjectVal = () => (p.subject ? $<HTMLInputElement>(p.subject).value : '');
  $<HTMLButtonElement>(p.imp).onclick = async (ev) => {
    try {
      const r = await busy(ev.currentTarget as HTMLButtonElement, () => api.invoke('prep:docs:import', kindVal(), subjectVal()) as Promise<{ added: DocMeta[]; errors: string[] }>);
      if (r) await report(r);
    } catch (e) { say(errMsg(e)); }
  };
  // Arrastrar archivos (.txt, .md, .docx, .pdf) sobre el formulario: se leen aquí y viajan como bytes
  const zone = $(p.add).closest<HTMLElement>('.form')!;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  zone.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); zone.classList.add('drop'); } });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget as Node | null)) zone.classList.remove('drop'); });
  zone.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    zone.classList.remove('drop');
    const files = [...(e.dataTransfer?.files ?? [])];
    const res: { added: DocMeta[]; errors: string[] } = { added: [], errors: [] };
    for (const f of files) {
      try { res.added.push(await api.invoke('prep:docs:importData', { name: f.name, kind: kindVal(), subject: subjectVal(), data: new Uint8Array(await f.arrayBuffer()) })); }
      catch (err) { res.errors.push(`${f.name}: ${errMsg(err)}`); }
    }
    await report(res);
  });
}

// ---------- Progreso ----------
async function ivProgress() {
  const s: InterviewStats = await api.invoke('prep:iv:state', { lang: ($('iv-lang') as HTMLSelectElement).value });
  const body = $('ivp-body');
  if (!s.answered) {
    body.innerHTML = `<div class="empty"><p>${esc(T('No practice yet. Your scores will show up here.'))}</p></div>`;
    return;
  }
  const bar = (label: string, e: { n: number; avg: number }) => `<div class="bar-row"><span>${esc(label)}</span><div class="meter"><i style="width:${e.avg}%"></i></div><small>${e.avg} · ${T('{n} answers', { n: e.n })}</small></div>`;
  const lv = [1, 2, 3].filter((l) => s.byLevel[l]).map((l) => bar(levelName(l), s.byLevel[l]));
  const ct = Object.keys(s.byCat).sort().map((c) => bar(catName(c), s.byCat[c]));
  body.innerHTML = `<div class="card-head"><h2>${esc(T('Your progress'))}</h2></div>
    <div class="tiles">
      <div class="tile"><b>${s.answered}</b><span>${esc(T('questions practiced'))}</span></div>
      <div class="tile"><b>${s.streak}</b><span>${esc(T('day streak'))}</span></div>
      <div class="tile"><b>${s.due}</b><span>${esc(T('to review today'))}</span></div>
      <div class="tile"><b>${s.fresh}</b><span>${esc(T('new questions'))}</span></div>
    </div>
    ${s.recent.length ? `<h3 class="sec">${esc(T('Your last scores'))}</h3><div class="spark">${s.recent.map((v) => `<i style="height:${Math.max(4, v)}%" title="${v}"></i>`).join('')}</div>` : ''}
    ${lv.length ? `<h3 class="sec">${esc(T('Average score by level'))}</h3><div class="bars">${lv.join('')}</div>` : ''}
    ${ct.length ? `<h3 class="sec">${esc(T('Average score by type'))}</h3><div class="bars">${ct.join('')}</div>` : ''}
    <div class="row"><button class="ghost danger" id="ivp-reset" type="button">${esc(T('Reset interview progress'))}</button></div>`;
  $('ivp-reset').onclick = async () => {
    if (!confirm(T('Delete your interview history and review schedule? This can\'t be undone.'))) return;
    await api.invoke('prep:reset', 'interview');
    void ivProgress(); void ivRefreshState();
  };
}

const showIv = segments('iv-seg', 'iv', (p) => {
  if (p === 'practice') void ivRefreshState();
  if (p === 'docs') void ivdRender();
  if (p === 'progress') void ivProgress();
});
$('iv-start').onclick = (ev) => void busy(ev.currentTarget as HTMLButtonElement, ivStart).catch((e) => { stage().innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; });
$('iv-lang').addEventListener('change', () => void ivRefreshState());
bindDocForm({ kind: 'ivd-kind', title: 'ivd-title', text: 'ivd-text', add: 'ivd-add', imp: 'ivd-import', msg: 'ivd-msg' }, () => ivdRender());
ivIdle();

// ═══════════════════════════ ESTUDIO ═══════════════════════════
const STUDY_KINDS = ['notes', 'qa', 'assignment'];
let subject = '';
let libDocs: DocMeta[] = [];

async function loadSubjects() {
  libDocs = (await api.invoke('prep:docs:list')).filter((d: DocMeta) => STUDY_KINDS.includes(d.kind));
  const subs = [...new Set(libDocs.map((d) => d.subject).filter(Boolean))].sort();
  const sel = $<HTMLSelectElement>('st-subject');
  if (subject && !subs.includes(subject)) subject = '';
  sel.innerHTML = `<option value="">${esc(T('All subjects'))}</option>` + subs.map((s) => `<option value="${esc(s)}"${s === subject ? ' selected' : ''}>${esc(s)}</option>`).join('');
  $('stl-subjects').innerHTML = subs.map((s) => `<option value="${esc(s)}"></option>`).join('');
  const as = $<HTMLSelectElement>('stx-doc');
  const keep = as.value;
  as.innerHTML = '<option value="">—</option>' + libDocs.filter((d) => d.kind === 'assignment').map((d) => `<option value="${d.id}">${esc(d.title)}</option>`).join('');
  as.value = keep;
}

// ---------- Tarjetas ----------
let cards: Card[] = [];
let cardI = 0;
let revealed = false;
let cardDone = 0;
const cstage = () => $('stc-stage');

async function stcHome() {
  const st: { due: number; fresh: number; total: number } = await api.invoke('prep:st:stats', subject);
  if (!st.total) {
    cstage().innerHTML = `<div class="empty"><svg viewBox="0 0 24 24"><path d="M3 9l9-4 9 4-9 4zM7 11v5c0 1.4 2.2 2.6 5 2.6s5-1.2 5-2.6v-5"/></svg>
      <p>${esc(T('No cards yet. Add notes in the «Library» tab: definitions, key sentences and question/answer pairs become flashcards.'))}</p></div>`;
    return;
  }
  cstage().innerHTML = `<div class="card-head"><h2>${esc(T('Flashcards'))}</h2></div>
    <div class="tiles"><div class="tile"><b>${st.due}</b><span>${esc(T('to review today'))}</span></div><div class="tile"><b>${st.fresh}</b><span>${esc(T('new cards'))}</span></div><div class="tile"><b>${st.total}</b><span>${esc(T('cards in total'))}</span></div></div>
    <p class="muted">${esc(T('Cards are made from your notes: «What is…?» definitions, sentences with a blank, topics to explain and your own Q&A pairs. What you get wrong comes back sooner.'))}</p>
    <div class="row"><button class="cta small" id="stc-go" type="button">${esc(T('Start review'))}</button>
      <button class="ghost" id="stc-cram" type="button" title="${esc(T('Random cards, ignoring the schedule (for the day before the exam)'))}">${esc(T('Cram: shuffle everything'))}</button></div>`;
  $('stc-go').onclick = () => void stcStart(false);
  $('stc-cram').onclick = () => void stcStart(true);
}

async function stcStart(cram: boolean) {
  cards = await api.invoke('prep:st:cards', { subject, count: 20, cram });
  cardI = 0; cardDone = 0;
  if (!cards.length) { cstage().innerHTML = `<div class="empty"><p>${esc(T('Nothing due right now. Come back later or use «Cram».'))}</p></div>`; return; }
  stcShow();
}

function stcShow() {
  const c = cards[cardI];
  revealed = false;
  const typeName = c.type === 'def' ? T('Definition') : c.type === 'cloze' ? T('Fill in the blank') : c.type === 'topic' ? T('Explain it') : T('Question');
  const src = c.section && c.section !== c.doc ? `${c.doc} › ${c.section}` : c.doc;
  cstage().innerHTML = `<div class="qhead"><span class="chip">${esc(typeName)}</span>
      ${c.status === 'due' ? `<span class="chip hot">${esc(T('review'))}</span>` : c.status === 'new' ? `<span class="chip">${esc(T('new'))}</span>` : ''}
      <span class="grow"></span><span class="chip">${cardI + 1} / ${cards.length}</span></div>
    <div class="fc-front">${esc(c.front)}</div>
    ${c.hint ? `<p class="muted small">💡 ${esc(c.hint)}</p>` : ''}
    <div id="stc-back"></div>
    <div class="row"><button class="cta small" id="stc-show" type="button">${esc(T('Show answer'))}</button><span class="muted small">${esc(T('Space to flip · 1–4 to rate'))}</span></div>
    <p class="src">📄 ${esc(src)}</p>`;
  $('stc-show').onclick = stcReveal;
}

function stcReveal() {
  const c = cards[cardI];
  if (!c || revealed) return;
  revealed = true;
  const body = c.type === 'cloze' ? esc(c.front).replace('_____', `<mark>${esc(c.back)}</mark>`) : esc(c.back);
  $('stc-back').innerHTML = `<div class="box good"><div class="fc-back">${body}</div></div>
    <div class="grades">${[0, 1, 2, 3].map((g) => `<button class="ghost g${g}" data-g="${g}" type="button">${g + 1} · ${esc(g === 0 ? T('Again') : g === 1 ? T('Hard') : g === 2 ? T('Good') : T('Easy'))}</button>`).join('')}</div>`;
  ($('stc-show').parentElement as HTMLElement).hidden = true;
  $('stc-back').querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) => (b.onclick = () => void stcGrade(Number(b.dataset.g))));
}

async function stcGrade(g: number) {
  const c = cards[cardI];
  if (!c || !revealed) return;
  revealed = false;
  try { await api.invoke('prep:st:grade', { id: c.id, grade: g }); } catch { /* se sigue con la siguiente */ }
  cardDone++;
  if (g === 0) cards.push(c);                          // lo que falla vuelve a salir en esta misma sesión
  if (++cardI < cards.length) { stcShow(); return; }
  cstage().innerHTML = `<h2 style="margin:0 0 8px">${esc(T('Session complete'))}</h2><p class="muted">${esc(T('{n} cards reviewed.', { n: cardDone }))}</p>
    <div class="row"><button class="cta small" id="stc-again" type="button">${esc(T('Back'))}</button></div>`;
  $('stc-again').onclick = () => void stcHome();
}

document.addEventListener('keydown', (e) => {
  if (!tabActive('tab-study') || activePane('st-seg') !== 'cards' || !cards.length) return;
  const t = e.target as HTMLElement;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
  if (!document.getElementById('stc-show')) return;
  if ((e.key === ' ' || e.key === 'Enter') && !revealed) { e.preventDefault(); stcReveal(); }
  else if (revealed && /^[1-4]$/.test(e.key)) void stcGrade(Number(e.key) - 1);
});

// ---------- Cuestionario ----------
let quiz: QuizItem[] = [];
let quizI = 0;
let quizOk = 0;
const wrongItems: QuizItem[] = [];
const qstage = () => $('stq-stage');

function stqHome() {
  qstage().innerHTML = `<div class="card-head"><h2>${esc(T('Quiz'))}</h2></div>
    <p class="muted">${esc(T('Multiple-choice questions built from the definitions and key sentences in your notes. The wrong ones go back into your flashcards.'))}</p>
    <div class="row"><label class="pick">${esc(T('Questions'))}<select id="stq-n"><option>5</option><option selected>10</option><option>20</option></select></label>
      <button class="cta small" id="stq-go" type="button">${esc(T('Start quiz'))}</button></div>`;
  $('stq-go').onclick = async () => {
    quiz = await api.invoke('prep:st:quiz', { subject, n: Number($<HTMLSelectElement>('stq-n').value) });
    quizI = 0; quizOk = 0; wrongItems.length = 0;
    if (!quiz.length) { qstage().insertAdjacentHTML('beforeend', `<p class="hint-box">${esc(T('Not enough material for a quiz yet: add more notes with definitions («X is…») or full sentences.'))}</p>`); return; }
    stqShow();
  };
}

function stqShow() {
  const it = quiz[quizI];
  qstage().innerHTML = `<div class="qhead"><span class="chip">${esc(it.kind === 'def' ? T('Definition') : T('Fill in the blank'))}</span><span class="grow"></span><span class="chip">${quizI + 1} / ${quiz.length}</span></div>
    <div class="qtext">${esc(it.prompt)}</div>
    <div class="opts">${it.options.map((o, i) => `<button class="opt" data-i="${i}" type="button">${esc(o)}</button>`).join('')}</div>
    <div id="stq-fb"></div>`;
  qstage().querySelectorAll<HTMLButtonElement>('.opt').forEach((b) => (b.onclick = () => {
    const pick = Number(b.dataset.i), ok = pick === it.answer;
    qstage().querySelectorAll<HTMLButtonElement>('.opt').forEach((x, i) => { x.disabled = true; if (i === it.answer) x.classList.add('right'); else if (i === pick) x.classList.add('wrong'); });
    if (ok) quizOk++; else wrongItems.push(it);
    void api.invoke('prep:st:quizResult', { cardId: it.cardId, ok });
    $('stq-fb').innerHTML = `<div class="box ${ok ? 'good' : ''}"><h4>${esc(ok ? T('Correct') : T('Not quite'))}</h4><p>${esc(it.explain)}</p><p class="src">📄 ${esc(it.source)}</p></div>
      <div class="row"><button class="cta small" id="stq-next" type="button">${esc(quizI + 1 < quiz.length ? T('Next') : T('See result'))}</button></div>`;
    $('stq-next').onclick = () => { if (++quizI < quiz.length) stqShow(); else stqEnd(); };
  }));
}

function stqEnd() {
  const pct = Math.round((100 * quizOk) / quiz.length);
  qstage().innerHTML = `<h2 style="margin:0 0 8px">${esc(T('Quiz complete'))}</h2>
    <div class="score ${pct >= 75 ? 'good' : pct >= 50 ? 'mid' : 'low'}"><div class="score-num">${quizOk}<small> / ${quiz.length}</small></div><div class="meter"><i style="width:${pct}%"></i></div></div>
    ${wrongItems.length ? `<h3 class="sec">${esc(T('Review these'))}</h3>${wrongItems.map((w) => `<div class="passage"><b>${esc(w.prompt)}</b>${esc(w.explain)}<div class="src">📄 ${esc(w.source)}</div></div>`).join('')}` : `<p class="muted">${esc(T('Perfect score!'))}</p>`}
    <div class="row"><button class="cta small" id="stq-again" type="button">${esc(T('Back'))}</button></div>`;
  $('stq-again').onclick = stqHome;
}

// ---------- Preguntar a tus apuntes ----------
const passageHtml = (p: Passage, stems: string[]) => `<div class="passage"><b>${esc(p.doc)}${p.heading ? ' › ' + esc(p.heading) : ''}</b>${highlight(p.snippet, stems)}
  ${p.text.length > p.snippet.length + 20 ? `<details><summary>${esc(T('Show the whole passage'))}</summary><p>${highlight(p.text, stems)}</p></details>` : ''}</div>`;

$('sta-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $<HTMLInputElement>('sta-q').value.trim();
  if (!q) return;
  try {
    const r: { hits: Passage[]; stems: string[] } = await api.invoke('prep:st:ask', { q, subject });
    $('sta-out').innerHTML = r.hits.length ? `<p class="muted small">${esc(T('The passages of your notes that best match your question:'))}</p>${r.hits.map((h) => passageHtml(h, r.stems)).join('')}`
      : `<div class="empty"><p>${esc(T('Nothing found in your notes. Try other words, or add more notes in the «Library» tab.'))}</p></div>`;
  } catch (err) { $('sta-out').innerHTML = `<p class="error">${esc(errMsg(err))}</p>`; }
});

// ---------- Tareas y enunciados ----------
$('stx-go').onclick = async (ev) => {
  let text = $<HTMLTextAreaElement>('stx-text').value;
  const id = $<HTMLSelectElement>('stx-doc').value;
  const out = $('stx-out');
  try {
    if (id) text = (await api.invoke('prep:docs:get', id))?.text ?? text;
    if (!text.trim()) { $('stx-text').focus(); return; }
    const items = await busy(ev.currentTarget as HTMLButtonElement, () => api.invoke('prep:st:assign', { text, subject }) as Promise<AssignItem[]>);
    if (!items) return;
    out.innerHTML = items.map((it, i) => `<div class="item-card">
      <h3>${esc(it.n)}. ${esc(it.text)}</h3>
      <div class="box"><h4>${esc(T('How to structure your answer'))}</h4><ol>${it.shape.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>
      ${it.ideas.length ? `<div class="box"><h4>${esc(T('Ideas to cover'))}</h4>${tags(it.ideas)}</div>` : ''}
      <div class="box"><h4>${esc(T('Where to look in your notes'))}</h4>${it.passages.length ? it.passages.map((p) => passageHtml(p, it.ideas.map(stemW))).join('')
        : `<p class="muted">${esc(T('No passage found. Add your notes in the «Library» tab to get pointers here.'))}</p>`}</div>
      <details class="tip"><summary>${esc(T('Check my draft against these ideas'))}</summary>
        <textarea class="answer" data-draft="${i}" rows="5" placeholder="${esc(T('Paste or write your answer here…'))}"></textarea>
        <div class="row"><button class="ghost hot" data-check="${i}" type="button">${esc(T('Check'))}</button></div><div data-cov="${i}"></div></details></div>`).join('');
    out.querySelectorAll<HTMLButtonElement>('[data-check]').forEach((b) => (b.onclick = async () => {
      const i = Number(b.dataset.check);
      const draft = out.querySelector<HTMLTextAreaElement>(`[data-draft="${i}"]`)!.value;
      const c: Coverage = await api.invoke('prep:st:check', { answer: draft, ideas: items[i].ideas });
      out.querySelector(`[data-cov="${i}"]`)!.innerHTML = c.words < 3 ? '' : `<div class="score ${c.pct >= 70 ? 'good' : c.pct >= 40 ? 'mid' : 'low'}"><div class="score-num">${c.pct}<small>%</small></div><div class="meter"><i style="width:${c.pct}%"></i></div></div>
        <p class="muted small">${esc(T('of the ideas are in your draft ({n} words).', { n: c.words }))}</p>
        ${c.miss.length ? `<div class="box"><h4>${esc(T('Missing from your draft'))}</h4>${tags(c.miss, 'bad')}</div>` : ''}
        ${c.hit.length ? `<div class="box"><h4>${esc(T('Already covered'))}</h4>${tags(c.hit, 'ok')}</div>` : ''}`;
    }));
  } catch (e) { out.innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; }
};

// ---------- Biblioteca ----------
async function stlRender() {
  await loadSubjects();
  const box = $('stl-list');
  const bySub = new Map<string, DocMeta[]>();
  for (const d of libDocs) bySub.set(d.subject, [...(bySub.get(d.subject) ?? []), d]);
  let html = `<div class="card-head"><h2>${esc(T('Your library'))}</h2></div>`;
  if (!libDocs.length) html += `<p class="muted">${esc(T('Nothing here yet. Paste your notes or import a file on the left.'))}</p>`;
  for (const [sub, docs] of [...bySub].sort((a, b) => a[0].localeCompare(b[0]))) {
    html += `<h3 class="sec">${esc(sub || T('No subject'))}</h3>` + docs.map((d) => `<div class="doc-row"><div class="grow"><div class="t">${esc(d.title)}</div>
      <small>${esc(kindName(d.kind))} · ${T('{n} words', { n: d.words })} · ${new Date(d.addedAt).toLocaleDateString(getLang())}</small></div>
      <button class="ghost danger" data-del="${d.id}" type="button">${esc(T('Delete'))}</button></div>`).join('');
  }
  box.innerHTML = html;
  box.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm(T('Delete this document?'))) return;
    await api.invoke('prep:docs:delete', b.dataset.del);
    void stlRender();
  }));
}

bindDocForm({ kind: 'stl-kind', title: 'stl-title', subject: 'stl-subject', text: 'stl-text', add: 'stl-add', imp: 'stl-import', msg: 'stl-msg' }, () => stlRender());

const showSt = segments('st-seg', 'st', (p) => {
  if (p === 'cards') void stcHome();
  if (p === 'quiz') stqHome();
  if (p === 'assign' || p === 'lib') void loadSubjects();
  if (p === 'lib') void stlRender();
});
$('st-subject').addEventListener('change', (e) => {
  subject = (e.target as HTMLSelectElement).value;
  showSt(activePane('st-seg'));
});

// ---------- Al entrar en cada pestaña y al cambiar de idioma ----------
document.querySelector('nav button[data-tab="interview"]')!.addEventListener('click', () => { showIv(activePane('iv-seg')); });
document.querySelector('nav button[data-tab="study"]')!.addEventListener('click', () => { void loadSubjects().then(() => showSt(activePane('st-seg'))); });
// Al cambiar el idioma se repintan solo las pantallas de reposo (sin perder una práctica, un repaso o un desglose a medias).
// Se espera un instante: app.ts es quien cambia el idioma al recibir el mismo evento.
let shownLang = getLang();
api.on('settings', () => setTimeout(() => {
  if (getLang() === shownLang) return;
  shownLang = getLang();
  if (!ivQs.length) ivIdle();
  void ivRefreshState();
  if (tabActive('tab-interview')) { const p = activePane('iv-seg'); if (p === 'docs' || p === 'progress') showIv(p); }
  void loadSubjects();
  if (tabActive('tab-study')) {
    const p = activePane('st-seg');
    if (p === 'lib' || (p === 'cards' && document.getElementById('stc-go')) || (p === 'quiz' && document.getElementById('stq-go'))) showSt(p);
  }
}, 0));

// ═══════════════════════════ ENSEÑAR ═══════════════════════════
// El plan de clase se construye en el proceso principal con tus apuntes (sin IA); aquí solo se muestra y se ensaya.
const audName = (a: string) => (a === 'beginners' ? T('Beginners') : a === 'advanced' ? T('Advanced') : T('General audience'));
const bullets = (items: string[]) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const covHtml = (c: Coverage) => (c.words < 3 ? '' : `<div class="score ${c.pct >= 70 ? 'good' : c.pct >= 40 ? 'mid' : 'low'}"><div class="score-num">${c.pct}<small>%</small></div><div class="meter"><i style="width:${c.pct}%"></i></div></div>
  <p class="muted small">${esc(T('of the ideas are in your draft ({n} words).', { n: c.words }))}</p>
  ${c.miss.length ? `<div class="box"><h4>${esc(T('Missing from your draft'))}</h4>${tags(c.miss, 'bad')}</div>` : ''}
  ${c.hit.length ? `<div class="box"><h4>${esc(T('Already covered'))}</h4>${tags(c.hit, 'ok')}</div>` : ''}`);

let tcSubject = '';
let tcShown = false;                      // hay un plan en pantalla
const tstage = () => $('tc-stage');
const tcArgs = () => ({ subject: tcSubject, topic: $<HTMLSelectElement>('tc-topic').value, minutes: Number($<HTMLSelectElement>('tc-min').value), audience: $<HTMLSelectElement>('tc-aud').value });

function tcIdle(hasNotes: boolean) {
  tcShown = false;
  tstage().innerHTML = `<div class="empty"><svg viewBox="0 0 24 24"><path d="M3 4h18v12H3zM8 20h8M12 16v4M7 8h6M7 11h4"/></svg>
    <p>${esc(hasNotes ? T('Choose a topic and the length of the class, then press «Prepare the class».') : T('No notes yet. Add your notes in Study › Library (type, paste or drop .txt, .md, .docx and .pdf files) and every heading becomes a topic you can teach.'))}</p></div>`;
}

async function tcLoad() {
  const docs: DocMeta[] = (await api.invoke('prep:docs:list')).filter((d: DocMeta) => d.kind === 'notes');
  const subs = [...new Set(docs.map((d) => d.subject).filter(Boolean))].sort();
  if (tcSubject && !subs.includes(tcSubject)) tcSubject = '';
  $('tc-subject').innerHTML = `<option value="">${esc(T('All subjects'))}</option>` + subs.map((s) => `<option value="${esc(s)}"${s === tcSubject ? ' selected' : ''}>${esc(s)}</option>`).join('');
  const topics: LessonTopic[] = await api.invoke('prep:teach:topics', tcSubject);
  const sel = $<HTMLSelectElement>('tc-topic');
  const keep = sel.value;
  sel.innerHTML = `<option value="">${esc(T('The whole subject'))}</option>` + topics.map((t) => `<option value="${esc(t.id)}">${esc(t.heading)} · ${esc(t.doc)} (${esc(T('{n} words', { n: t.words }))})</option>`).join('');
  sel.value = topics.some((t) => t.id === keep) ? keep : '';
  if (!tcShown) tcIdle(topics.length > 0);
}

async function tcGenerate() {
  try {
    const r: { plan: LessonPlan; markdown: string } = await api.invoke('prep:teach:plan', tcArgs());
    tcRender(r.plan, r.markdown);
  } catch (e) { tcShown = false; tstage().innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; }
}

function tcRender(p: LessonPlan, md: string) {
  tcShown = true;
  const fit = p.fit.verdict === 'long' ? T('Your notes for this topic take about {a} minutes to explain, and you have {b} for the explanation: choose a narrower topic or a longer class.', { a: p.fit.spoken, b: p.fit.direct })
    : p.fit.verdict === 'short' ? T('Your notes cover about {a} minutes of the {b} you have for the explanation: add examples or activities to your notes, or choose a wider topic.', { a: p.fit.spoken, b: p.fit.direct })
    : T('Your notes fit the {b} minutes of explanation (about {a} minutes of talking).', { a: p.fit.spoken, b: p.fit.direct });
  tstage().innerHTML = `
    <div class="card-head"><h2>${esc(p.title)}</h2></div>
    <div class="qhead"><span class="chip">${esc(T('{n} min', { n: p.minutes }))}</span><span class="chip">${esc(audName(p.audience))}</span>${p.subject ? `<span class="chip hot">${esc(p.subject)}</span>` : ''}</div>
    <div class="row"><button class="cta small" id="tc-copy" type="button">${esc(T('Copy as Markdown'))}</button><button class="ghost" id="tc-save" type="button">${esc(T('Save as file…'))}</button><span class="muted small" id="tc-msg"></span></div>
    <p class="hint-box">${esc(fit)} ${esc(T('This plan is built from your notes with fixed rules: adapt it to your class.'))}</p>
    <div class="box good"><h4>${esc(T('Objectives'))}</h4><p class="muted small">${esc(T('By the end of the lesson, students will be able to:'))}</p>${bullets(p.objectives)}</div>
    ${p.steps.map((s, i) => `<div class="item-card"><h3>${i + 1}. ${esc(s.phase)} · ${esc(T('{n} min', { n: s.minutes }))}</h3>${bullets(s.points)}</div>`).join('')}
    ${p.vocabulary.length ? `<div class="box"><h4>${esc(T('Vocabulary'))}</h4><ul>${p.vocabulary.map((v) => `<li><b>${esc(v.term)}</b>: ${esc(v.def)}</li>`).join('')}</ul></div>` : ''}
    ${p.checks.length ? `<div class="box"><h4>${esc(T('Questions to ask during the lesson'))}</h4>${p.checks.map((c) => `<details class="tip"><summary>${esc(c.q)}</summary><p>${esc(c.a)}</p></details>`).join('')}</div>` : ''}
    ${p.exit.length ? `<div class="box"><h4>${esc(T('Exit ticket'))}</h4>${p.exit.map((q, i) => `<p><b>${i + 1}. ${esc(q.q)}</b></p>${bullets(q.options.map((o, j) => `${'abcd'[j] ?? j + 1}) ${o}${j === q.answer ? ' ✓' : ''}`))}`).join('')}</div>` : ''}
    ${p.studentQs.length ? `<div class="box"><h4>${esc(T('Questions students may ask'))}</h4>${bullets(p.studentQs)}</div>` : ''}
    ${p.homework.length ? `<div class="box"><h4>${esc(T('Follow-up tasks'))}</h4>${bullets(p.homework)}</div>` : ''}
    <div class="box"><h4>${esc(T('Sources'))}</h4>${bullets(p.sources)}</div>
    <details class="tip"><summary>${esc(T('Rehearse the class: check your explanation against your notes'))}</summary>
      <textarea class="answer" id="tc-reh" rows="6" placeholder="${esc(T('Explain the topic as you would to the class. Type it or paste what you wrote…'))}"></textarea>
      <div class="row"><button class="ghost hot" id="tc-check" type="button">${esc(T('Check'))}</button></div><div id="tc-cov"></div></details>`;
  const msg = (t: string) => { const el = document.getElementById('tc-msg'); if (el) el.textContent = t; };
  $('tc-copy').onclick = async () => { try { await api.invoke('clipboard:copy', md); msg(T('Copied.')); } catch (e) { msg(errMsg(e)); } };
  $('tc-save').onclick = async (ev) => {
    try {
      const f = await busy(ev.currentTarget as HTMLButtonElement, () => api.invoke('prep:teach:save', tcArgs()) as Promise<string | null>);
      if (f) msg(T('Saved to {path}', { path: f }));
    } catch (e) { msg(errMsg(e)); }
  };
  $('tc-check').onclick = async () => {
    const c: Coverage = await api.invoke('prep:st:check', { answer: $<HTMLTextAreaElement>('tc-reh').value, ideas: p.ideas });
    $('tc-cov').innerHTML = covHtml(c);
  };
}

$('tc-go').onclick = (ev) => void busy(ev.currentTarget as HTMLButtonElement, tcGenerate);
$('tc-subject').addEventListener('change', (e) => { tcSubject = (e.target as HTMLSelectElement).value; tcShown = false; void tcLoad(); });
$('tc-topic').addEventListener('change', () => { if (tcShown) void tcGenerate(); });

// ═══════════════════════════ REUNIONES DE TRABAJO ═══════════════════════════
const spark = (vals: number[], max: number, label: string) => `<div class="spark" title="${esc(label)}">${vals.map((v) => `<i style="height:${Math.max(6, Math.round((Math.min(v, max) / max) * 100))}%" title="${v}"></i>`).join('')}</div>`;
const tipBoxes = (t: CoachTips) => `${t.work.length ? `<div class="box"><h4>${esc(T('To work on'))}</h4>${bullets(t.work)}</div>` : ''}${t.good.length ? `<div class="box good"><h4>${esc(T('Already working well'))}</h4>${bullets(t.good)}</div>` : ''}`;

async function cohRender() {
  const o: CoachOverview = await api.invoke('prep:coach:overview');
  const box = $('coh-stage');
  if (!o.meetings.length) {
    box.innerHTML = `<div class="empty"><svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/></svg>
      <p>${esc(T('Not enough of your own speech yet. Record a few meetings in the Live tab with your microphone on (at least {n} words from you in each) and your habits will show up here.', { n: 30 }))}</p>
      ${o.skipped ? `<p class="muted small">${esc(T('{n} saved meetings had too little of your speech to measure.', { n: o.skipped }))}</p>` : ''}</div>`;
    return;
  }
  const rows = o.meetings, S = rows.map((r) => r.stats);
  const n = S.length, avg = (f: (s: CoachStats) => number) => S.reduce((a, s) => a + f(s), 0) / n;
  const withOthers = S.filter((s) => s.others);
  const share = withOthers.length ? Math.round(withOthers.reduce((a, s) => a + s.talkShare, 0) / withOthers.length) : 0;
  const chrono = rows.slice().reverse();
  box.innerHTML = `<div class="card-head"><h2>${esc(T('Your habits in your last meetings'))}</h2></div>
    <div class="tiles">
      <div class="tile"><b>${n}</b><span>${esc(T('meetings measured'))}</span></div>
      <div class="tile"><b>${withOthers.length ? share + '%' : '—'}</b><span>${esc(T('of the talking time was yours'))}</span></div>
      <div class="tile"><b>${(Math.round(avg((s) => s.fillers) * 10) / 10)}</b><span>${esc(T('fillers per 100 words'))}</span></div>
      <div class="tile"><b>${S.reduce((a, s) => a + s.questions, 0)}</b><span>${esc(T('questions you asked'))}</span></div>
    </div>
    ${tipBoxes(o.habits)}
    <div class="box"><h4>${esc(T('Fillers per 100 words, oldest to newest'))}</h4>${spark(chrono.map((r) => r.stats.fillers), 10, T('Fillers per 100 words, oldest to newest'))}</div>
    <h3 class="sec">${esc(T('Meeting by meeting'))}</h3>
    ${rows.map((r) => `<details class="tip"><summary>${esc(new Date(r.startedAt).toLocaleDateString(getLang()))} · ${esc(r.title)}</summary>
      <div class="tags"><span class="tag">${esc(T('{n} min', { n: r.stats.minutes }))}</span>
        ${r.stats.others ? `<span class="tag">${esc(T('{n}% talking', { n: r.stats.talkShare }))}</span>` : ''}
        ${r.stats.wpm ? `<span class="tag">${esc(T('{n} words/min', { n: r.stats.wpm }))}</span>` : ''}
        <span class="tag">${esc(T('{n} fillers/100', { n: r.stats.fillers }))}</span>
        <span class="tag">${esc(T('{n} questions', { n: r.stats.questions }))}</span>
        <span class="tag">${esc(T('longest turn {n}', { n: mmss(r.stats.longest) }))}</span>
        ${r.stats.commitments ? `<span class="tag">${esc(T('{a} of {b} promises with a date', { a: r.stats.dated, b: r.stats.commitments }))}</span>` : ''}
        ${r.stats.others ? `<span class="tag ${r.stats.closing ? 'ok' : ''}">${esc(r.stats.closing ? T('closed with a recap') : T('no closing recap'))}</span>` : ''}</div>
      ${tipBoxes(r.tips)}</details>`).join('')}
    <p class="muted small">${esc(T('Only what you said is measured, from your saved transcripts and on your PC. A speech-to-text transcript can miss fillers and questions, so treat the numbers as a guide, not a grade.'))}</p>`;
}

// ---------- Preparar una reunión ----------
async function copAgenda() {
  const g = (id: string) => ($(id) as HTMLInputElement).value;
  const args = { goal: g('cop-goal'), topics: g('cop-topics').split('\n'), minutes: Number(g('cop-min')), kind: g('cop-kind'), lang: g('cop-lang') };
  const out = $('cop-stage');
  try {
    const r: { plan: AgendaPlan; markdown: string } = await api.invoke('prep:coach:agenda', args);
    copShown = true;
    const p = r.plan;
    let at = 0;
    out.innerHTML = `<div class="card-head"><h2>${esc(p.title)}</h2></div>
      <div class="row"><button class="cta small" id="cop-copy" type="button">${esc(T('Copy as Markdown'))}</button><button class="ghost" id="cop-save" type="button">${esc(T('Save as file…'))}</button><span class="muted small" id="cop-msg"></span></div>
      <div class="box good"><h4>${esc(T('Agenda'))}</h4>${p.items.map((it) => { const s = at; at += it.minutes; return `<div class="doc-row"><span class="chip">${s}–${at} min</span><div class="grow"><div class="t">${esc(it.title)}</div>${it.note ? `<small>${esc(it.note)}</small>` : ''}</div></div>`; }).join('')}</div>
      <div class="box"><h4>${esc(T('How to open'))}</h4>${p.opening.map((x) => `<p>«${esc(x)}»</p>`).join('')}</div>
      <div class="box"><h4>${esc(T('Useful questions'))}</h4>${bullets(p.questions)}</div>
      <div class="box"><h4>${esc(T('Roles'))}</h4>${bullets(p.roles)}</div>
      <div class="box"><h4>${esc(T('Before you close'))}</h4>${bullets(p.closing)}</div>`;
    const msg = (t: string) => { const el = document.getElementById('cop-msg'); if (el) el.textContent = t; };
    $('cop-copy').onclick = async () => { try { await api.invoke('clipboard:copy', r.markdown); msg(T('Copied.')); } catch (e) { msg(errMsg(e)); } };
    $('cop-save').onclick = async (ev) => {
      try {
        const f = await busy(ev.currentTarget as HTMLButtonElement, () => api.invoke('prep:coach:save', args) as Promise<string | null>);
        if (f) msg(T('Saved to {path}', { path: f }));
      } catch (e) { msg(errMsg(e)); }
    };
  } catch (e) { out.innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; }
}
$('cop-go').onclick = (ev) => void busy(ev.currentTarget as HTMLButtonElement, copAgenda);
let copShown = false;
function copIdle() {
  copShown = false;
  $('cop-stage').innerHTML = `<div class="empty"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H8l-4 4zM8 9h8M8 12h5"/></svg><p>${esc(T('Write the goal and the topics, then press «Build the agenda». You get a timed agenda, what to say to open, useful questions, roles and a checklist to close.'))}</p></div>`;
}
copIdle();

// ---------- Ensayar situaciones: reutiliza la práctica de entrevistas con el tipo «Work meetings» ----------
$('cop-practice').onclick = () => {
  document.querySelector<HTMLButtonElement>('nav button[data-tab="interview"]')!.click();
  showIv('practice');
  ($('iv-level') as HTMLSelectElement).value = 'all';
  ($('iv-cat') as HTMLSelectElement).value = 'meeting';
  ($('iv-count') as HTMLSelectElement).value = '10';
  void ivStart().catch((e) => { stage().innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; });
};

const showCo = segments('co-seg', 'co', (p) => { if (p === 'habits') void cohRender().catch((e) => { $('coh-stage').innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; }); });
document.querySelector('nav button[data-tab="teach"]')!.addEventListener('click', () => { void tcLoad(); });
document.querySelector('nav button[data-tab="coach"]')!.addEventListener('click', () => { showCo(activePane('co-seg')); });
let langSeenByNewTabs = getLang();
// Al cambiar el idioma: el plan de clase se rehace solo si no estás ensayando; los hábitos se repintan
api.on('settings', () => setTimeout(() => {
  if (getLang() === langSeenByNewTabs) return;
  langSeenByNewTabs = getLang();
  void tcLoad();
  if (tcShown && !($('tc-reh') as HTMLTextAreaElement | null)?.value) void tcGenerate();
  if (tabActive('tab-coach') && activePane('co-seg') === 'habits') showCo('habits');
  if (!copShown) copIdle();
}, 0));
