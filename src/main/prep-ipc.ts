// Canales entre la interfaz y los motores de entrevista y estudio. Todo es local y determinista: sin IA y sin red.
import { dialog, ipcMain, type BrowserWindow } from 'electron';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, win32 } from 'node:path';
import type { Audience, Card, DocKind, Feedback, GapReport, PrepDoc, PrepTab, Question } from '../shared';
import { randomUUID } from 'node:crypto';
import { getLang, T } from '../i18n';
import { schedule, suggestedGrade, isDue, type Grade } from './srs';
import { fromBank, pickQuestions, type PickOpts } from './questions';
import { analyze } from './answer';
import { gapAnalysis, questionsFromDocs, questionsFromPack } from './docs';
import { IMPORT_EXTS, extractText } from './extract';
import { analyzeAssignment, buildCards, buildQuiz, coverage, searchDocs, STUDY_KINDS, type StudyDoc } from './study';
import { interviewStats, recordAttempt, studyStats } from './progress';
import { addDoc, deleteDoc, endSession, getDoc, inSession, listDocs, loadPrep, purgeTrash, savePrep, sessionDocs, undoable, undoSession, type PrepSession, type PrepState } from './prep-store';
import { Notification } from 'electron';
import { htmlToPdf } from './export';
import { buildLesson, lessonMarkdown, lessonTopics } from './teach';
import { agendaMarkdown, buildAgenda, coachOverview, type MeetingKind } from './coach';
import { allMeetings } from './store';
import { shuffle } from './util';
import { exampleAnswers, explainNotes } from './tutor';
import type { Settings } from '../shared';

type L = 'en' | 'es';
let state: PrepState = { srs: {}, history: [] };      // se carga al registrar los canales (con la app ya lista)
// Preguntas entregadas a la interfaz (para evaluarlas por su id). Con Entrevista y Reuniones en pantalla a la vez, empezar una práctica
// no borra las de la otra: solo se descartan las más antiguas cuando hay demasiadas.
const session = new Map<string, Question>();
const SESSION_MAX = 400;

const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);
const int = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const practiceLang = (v: unknown): L => (v === 'en' || v === 'es' ? v : getLang());
const latest = (docs: PrepDoc[], kind: DocKind) => docs.filter((d) => d.kind === kind).sort((a, b) => b.addedAt - a.addedAt)[0];
const toStudy = (d: PrepDoc): StudyDoc => ({ id: d.id, title: d.title, subject: d.subject, kind: d.kind, text: d.text });

// ---------- Sesiones: cada pestaña usa solo los documentos de su sesión actual; una sesión nueva empieza de cero ----------
const TABS: PrepTab[] = ['interview', 'study', 'teach', 'coach'];
const tabOf = (v: unknown): PrepTab | null => (TABS.includes(v as PrepTab) ? v as PrepTab : null);
function sessionOf(tab: PrepTab): PrepSession {
  state.sessions ??= {};
  let s = state.sessions[tab];
  if (!s) { s = state.sessions[tab] = { id: randomUUID(), startedAt: Date.now(), legacy: true }; savePrep(state); }
  return s;
}
const docsOf = (tab: PrepTab, kinds?: DocKind[], subject?: string) => sessionDocs(tab, sessionOf(tab), kinds, subject);
/** Etiqueta un documento nuevo con la pestaña y la sesión en que se añade (sin pestaña: documento general, como antes). */
const tagFor = (tab: unknown) => { const t = tabOf(tab); return t ? { tab: t, session: sessionOf(t).id } : {}; };

const MAX_FILE = 25_000_000;
/** Lee un archivo (texto, Word o PDF) y lo guarda en la biblioteca con el nombre del archivo como título. */
const importFile = (name: string, buf: Buffer, kind: unknown, subject: unknown, tab?: unknown) =>
  addDoc({ title: basename(name, extname(name)), subject: str(subject, 100), kind: str(kind, 20), text: extractText(name, buf), ...tagFor(tab) });

/** Guarda un documento Markdown donde elija el usuario. Devuelve la ruta, o null si cancela. */
async function saveMarkdown(win: BrowserWindow | null, title: string, md: string): Promise<string | null> {
  const name = title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'document';
  const opts: Electron.SaveDialogOptions = { defaultPath: `${name}.md`, filters: [{ name: 'Markdown', extensions: ['md'] }] };
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  if (r.canceled || !r.filePath) return null;
  writeFileSync(r.filePath, md, 'utf8');
  return r.filePath;
}

/** Banco + preguntas generadas con tu CV y la oferta + tus propios bancos de preguntas. */
let poolKey = '', poolCache: Question[] = [];
function buildPool(practice: L): Question[] {
  const docs = docsOf('interview', ['cv', 'job', 'iq']);
  const key = `${practice}|${getLang()}|` + docs.map((d) => `${d.id}:${d.text.length}`).join(',');
  if (key === poolKey) return poolCache;                       // se pide al entrar en la pestaña y tras cada respuesta: solo se rehace si cambian los documentos
  const job = latest(docs, 'job'), cv = latest(docs, 'cv');
  const gen = job || cv ? questionsFromDocs({ job: job?.text, cv: cv?.text, lang: practice, jobTitle: job?.title, cvTitle: cv?.title }) : [];
  const custom = docs.filter((d) => d.kind === 'iq').flatMap((d) => questionsFromPack(d.text, d.title));
  const seen = new Set<string>();
  poolKey = key;
  return (poolCache = [...fromBank(practice, getLang()), ...gen, ...custom].filter((q) => !seen.has(q.id) && !!seen.add(q.id)));
}

let cardKey = '', cardCache: Card[] = [];
function cardsFor(subject?: string): Card[] {
  const docs = docsOf('study', STUDY_KINDS, subject).map(toStudy);
  const key = `${getLang()}|${subject ?? ''}|` + docs.map((d) => `${d.id}:${d.text.length}`).join(',');
  if (key !== cardKey) { cardCache = buildCards(docs); cardKey = key; }
  return cardCache;
}

const withStatus = (c: Card): Card => ({ ...c, status: !state.srs[c.id] ? 'new' : isDue(state.srs[c.id]) ? 'due' : 'later' });

export function registerPrepIpc(getWin: () => BrowserWindow | null, getSettings?: () => Settings) {
  state = loadPrep();
  // ---------- Ayudas con IA: solo cuando el usuario pulsa el botón (lo demás funciona sin IA) ----------
  const needSettings = () => { const s = getSettings?.(); if (!s) throw new Error(T('AI help is not available.')); return s; };
  ipcMain.handle('prep:ai:examples', async (_, o: { id?: string; lang?: string; useCv?: boolean }) => {
    const q = session.get(str(o?.id, 40));
    if (!q) throw new Error(T('Start a practice first.'));
    const docs = o?.useCv ? docsOf('interview', ['cv', 'job']) : [];
    const cv = latest(docs, 'cv'), job = latest(docs, 'job');
    return exampleAnswers(needSettings(), q, practiceLang(o?.lang), { cv: cv?.text, job: job?.text });
  });
  ipcMain.handle('prep:ai:explain', async (_, o: { q?: string; subject?: string }) => {
    const q = str(o?.q, 400);
    const { hits } = searchDocs(notes(o?.subject, 'study'), q, 4);
    if (!hits.length) throw new Error(T('Nothing found in your notes to explain.'));
    const text = await explainNotes(needSettings(), q, hits.map((h) => `${h.doc}${h.heading ? ' › ' + h.heading : ''}: ${h.text}`), getLang());
    return { text, sources: hits.map((h) => `${h.doc}${h.heading ? ' › ' + h.heading : ''}`) };
  });
  // ---------- Sesiones ----------
  try { purgeTrash(); } catch { /* sin papelera todavía */ }
  ipcMain.handle('prep:session:info', (_, tab: unknown) => {
    const t = tabOf(tab) ?? 'interview', s = sessionOf(t);
    return { startedAt: s.startedAt, docs: listDocs().filter((m) => inSession(m, t, s)), undo: undoable(t, s) };
  });
  /** Sesión nueva desde cero: los documentos de la sesión anterior van a la papelera (se puede deshacer 7 días). */
  ipcMain.handle('prep:session:new', (_, tab: unknown) => {
    const t = tabOf(tab);
    if (!t) throw new Error(T('Unknown tab'));
    const old = sessionOf(t);
    const next: PrepSession = { id: randomUUID(), startedAt: Date.now(), legacy: false };
    state.sessions![t] = next;
    savePrep(state);
    return { removed: endSession(t, old, state.sessions!, next) };
  });
  ipcMain.handle('prep:session:undo', (_, tab: unknown) => {
    const t = tabOf(tab);
    if (!t) throw new Error(T('Unknown tab'));
    const r = undoSession(t, sessionOf(t));
    if (!r) throw new Error(T('There is nothing to undo (the previous session is only kept for 7 days).'));
    state.sessions![t] = r.session;
    savePrep(state);
    return { restored: r.restored };
  });

  // ---------- Informe de la entrevista simulada en PDF ----------
  ipcMain.handle('prep:report:pdf', (_, o: { title?: string; html?: string }) => {
    const html = str(o?.html, 2_000_000);
    if (!/^<!doctype html>/i.test(html)) throw new Error(T('The report is empty.'));
    return htmlToPdf(getWin(), str(o?.title, 120), html);
  });

  // ---------- Puntos de experiencia ----------
  ipcMain.handle('prep:xp:get', () => state.xp ?? 0);
  ipcMain.handle('prep:xp:add', (_, n: unknown) => { state.xp = (state.xp ?? 0) + int(n, 0, 500, 0); savePrep(state); return state.xp; });

  // ---------- Estudio: fecha del examen y plan de repaso hasta ese día ----------
  const examPlan = () => {
    const date = sessionOf('study').exam;
    if (!date) return null;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const days = Math.round((new Date(date + 'T00:00:00').getTime() - start.getTime()) / 86400000);   // días de calendario: hoy = 0, mañana = 1
    const cards = cardsFor().map(withStatus);
    const pending = cards.filter((c) => c.status !== 'later').length;
    return { date, days, total: cards.length, perDay: days > 0 ? Math.ceil(pending / days) : pending };
  };
  ipcMain.handle('prep:exam:get', () => examPlan());
  ipcMain.handle('prep:exam:set', (_, date: unknown) => {
    const d = str(date, 10);
    const s = sessionOf('study');
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) s.exam = d; else delete s.exam;
    savePrep(state);
    return examPlan();
  });

  // ---------- Recordatorio diario de repaso (aviso de Windows, una vez al día entre las 9 y las 21 h) ----------
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const remind = () => {
    try {
      const s = getSettings?.();
      if (!s || s.prepReminders === false || !Notification.isSupported()) return;
      const h = new Date().getHours();
      if (h < 9 || h >= 21 || state.lastReminder === today()) return;
      const cards = studyStats(cardsFor(), state.srs).due;
      const questions = state.history.length ? interviewStats(state.history, state.srs, buildPool(practiceLang(undefined))).due : 0;
      const exam = examPlan();
      const soon = exam && exam.days >= 0 && exam.days <= 14;
      if (!cards && !questions && !soon) return;
      const lines = [
        cards || questions ? T('To review today: {c} flashcards and {q} interview questions.', { c: cards, q: questions }) : '',
        !soon ? '' : exam!.days === 0 ? T('Your exam is today. A quick review now helps!')
          : (exam!.days === 1 ? T('Your exam is tomorrow.') : T('Your exam is in {d} days.', { d: exam!.days })) + (exam!.perDay ? ' ' + T('Review about {n} cards a day.', { n: exam!.perDay }) : ''),
      ].filter(Boolean);
      const n = new Notification({ title: T('Time to practice ✨'), body: lines.join('\n'), silent: false });
      n.on('click', () => { const w = getWin(); if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); w.webContents.send('open-tab', cards || soon ? 'study' : 'interview'); } });
      n.show();
      state.lastReminder = today();
      savePrep(state);
    } catch { /* un aviso que falla no debe molestar */ }
  };
  setTimeout(remind, 90_000).unref?.();
  setInterval(remind, 3_600_000).unref?.();

  // ---------- Biblioteca de documentos (con `tab`: solo los de la sesión actual de esa pestaña) ----------
  ipcMain.handle('prep:docs:list', (_, tab?: unknown) => { const t = tabOf(tab); return t ? listDocs().filter((m) => inSession(m, t, sessionOf(t))) : listDocs(); });
  ipcMain.handle('prep:docs:get', (_, id: string) => getDoc(str(id, 64)));
  ipcMain.handle('prep:docs:add', (_, d: { title?: string; subject?: string; kind: string; text: string; tab?: string }) =>
    addDoc({ title: str(d?.title, 200), subject: str(d?.subject, 100), kind: str(d?.kind, 20), text: str(d?.text, 700_000), ...tagFor(d?.tab) }));
  ipcMain.handle('prep:docs:delete', (_, id: string) => deleteDoc(str(id, 64)));
  ipcMain.handle('prep:docs:import', async (_, kind: string, subject: string, tab?: string) => {
    const win = getWin();
    const opts: Electron.OpenDialogOptions = {
      title: T('Import documents'), properties: ['openFile', 'multiSelections'],
      filters: [{ name: T('Text, Word and PDF documents'), extensions: IMPORT_EXTS }],
    };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const added = [] as ReturnType<typeof addDoc>[], errors: string[] = [];
    for (const file of r.canceled ? [] : r.filePaths) {
      try {
        if (statSync(file).size > MAX_FILE) throw new Error(T('The file is too large (25 MB maximum).'));
        added.push(importFile(basename(file), readFileSync(file), kind, subject, tab));
      } catch (e) { errors.push(`${basename(file)}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    return { added, errors };
  });
  // Archivos arrastrados a la ventana: llegan como bytes (el proceso de la interfaz no ve rutas) y se tratan igual que los elegidos en el cuadro
  ipcMain.handle('prep:docs:importData', (_, o: { name?: string; kind?: string; subject?: string; data?: Uint8Array; tab?: string }) => {
    const d = o?.data;
    if (!(d instanceof Uint8Array)) throw new Error(T('Unsupported file type. Use .txt, .md, .docx or .pdf, or paste the text.'));
    if (d.byteLength > MAX_FILE) throw new Error(T('The file is too large (25 MB maximum).'));
    return importFile(win32.basename(str(o?.name, 260)), Buffer.from(d.buffer, d.byteOffset, d.byteLength), o?.kind, o?.subject, o?.tab);
  });

  // ---------- Entrevistas ----------
  let gapKey = '', gapCache: { gap: GapReport; job?: string; cv?: string } | null = null;
  ipcMain.handle('prep:iv:gap', (): { gap: GapReport; job?: string; cv?: string } | null => {
    const docs = docsOf('interview', ['cv', 'job']);
    const job = latest(docs, 'job'), cv = latest(docs, 'cv');
    if (!job) return null;
    const key = `${getLang()}|${job.id}:${job.text.length}|${cv ? cv.id + ':' + cv.text.length : ''}`;
    if (key !== gapKey) { gapCache = { gap: gapAnalysis(job.text, cv?.text ?? '', getLang()), job: job.title, cv: cv?.title }; gapKey = key; }
    return gapCache;
  });
  ipcMain.handle('prep:iv:state', (_, o?: { lang?: string }) => interviewStats(state.history, state.srs, buildPool(practiceLang(o?.lang))));
  ipcMain.handle('prep:iv:start', (_, o: { level?: unknown; cat?: unknown; count?: unknown; lang?: unknown }) => {
    const lang = practiceLang(o?.lang);
    const level = o?.level === 'mix' || o?.level === 'all' ? o.level : ([1, 2, 3] as const).find((n) => n === Number(o?.level)) ?? 'all';
    const cats = ['intro', 'behavioral', 'situational', 'thinking', 'closing', 'meeting', 'docs', 'custom'];
    const cat = cats.includes(String(o?.cat)) ? (o.cat as PickOpts['cat']) : 'all';
    const pool = buildPool(lang);
    const questions = pickQuestions(pool, state.srs, { level, cat, count: int(o?.count, 1, 30, 10) });
    for (const q of questions) { session.delete(q.id); session.set(q.id, q); }
    while (session.size > SESSION_MAX) session.delete(session.keys().next().value as string);
    return { questions, stats: interviewStats(state.history, state.srs, pool) };
  });
  // Cambio de idioma a mitad de una práctica: las mismas preguntas, con su texto, consejo y estructura en el idioma nuevo (null: no hay equivalente)
  ipcMain.handle('prep:iv:relang', (_, o: { ids?: unknown; lang?: unknown }): ({ q: Question } | null)[] => {
    const pool = buildPool(practiceLang(o?.lang));
    const byId = new Map(pool.map((q) => [q.id, q] as const));
    const byRef = new Map(pool.filter((q) => q.ref).map((q) => [q.ref as string, q] as const));
    const ids = Array.isArray(o?.ids) ? o.ids.slice(0, 40).map((x) => str(x, 40)) : [];
    return ids.map((id) => {
      const q = byId.get(id) ?? byRef.get(session.get(id)?.ref ?? '');
      if (!q) return null;
      session.delete(q.id); session.set(q.id, q);
      return { q };
    });
  });
  ipcMain.handle('prep:iv:evaluate', (_, o: { id: string; answer: string }): { feedback: Feedback; grade: Grade } => {
    const q = session.get(str(o?.id, 40));
    if (!q) throw new Error(T('Start a practice first.'));
    const feedback = analyze(str(o?.answer, 8000), q, getLang());
    return { feedback, grade: suggestedGrade(feedback.score) };
  });
  ipcMain.handle('prep:iv:grade', (_, o: { id: string; grade: number; score?: number }) => {
    const q = session.get(str(o?.id, 40));
    const grade = int(o?.grade, 0, 3, 2) as Grade;
    if (!q) throw new Error(T('Start a practice first.'));
    const now = Date.now();
    state.srs[q.id] = schedule(state.srs[q.id], grade, now);
    state.history = recordAttempt(state.history, { t: now, qid: q.id, level: q.level, cat: q.cat, score: o?.score === undefined ? -1 : int(o.score, 0, 100, 0), grade });
    savePrep(state);
    return interviewStats(state.history, state.srs, buildPool(practiceLang(undefined)));
  });

  // ---------- Estudio ----------
  ipcMain.handle('prep:st:stats', (_, subject?: string) => studyStats(cardsFor(str(subject, 100) || undefined), state.srs));
  ipcMain.handle('prep:st:cards', (_, o: { subject?: string; count?: number; cram?: boolean }) => {
    const cards = cardsFor(str(o?.subject, 100) || undefined).map(withStatus);
    const count = int(o?.count, 1, 60, 20);
    if (o?.cram) return shuffle(cards).slice(0, count);
    const due = cards.filter((c) => c.status === 'due').sort((a, b) => state.srs[a.id].due - state.srs[b.id].due);
    const fresh = shuffle(cards.filter((c) => c.status === 'new'));
    return [...due, ...fresh].slice(0, count);
  });
  ipcMain.handle('prep:st:grade', (_, o: { id: string; grade: number }) => {
    const id = str(o?.id, 40);
    if (!/^k[0-9a-z]{1,10}$/.test(id)) throw new Error(T('Unknown card'));
    state.srs[id] = schedule(state.srs[id], int(o?.grade, 0, 3, 2) as Grade);
    savePrep(state);
    return true;
  });
  ipcMain.handle('prep:st:quiz', (_, o: { subject?: string; n?: number }) => buildQuiz(cardsFor(str(o?.subject, 100) || undefined), int(o?.n, 1, 30, 10)));
  ipcMain.handle('prep:st:quizResult', (_, o: { cardId: string; ok: boolean }) => {
    const id = str(o?.cardId, 40);
    if (!/^k[0-9a-z]{1,10}$/.test(id)) return;
    state.srs[id] = schedule(state.srs[id], o?.ok ? 2 : 0);
    savePrep(state);
  });
  const notes = (subject?: unknown, tab: PrepTab = 'study') => docsOf(tab, ['notes', 'qa'], str(subject, 100) || undefined).map(toStudy);
  ipcMain.handle('prep:st:ask', (_, o: { q: string; subject?: string }) => searchDocs(notes(o?.subject), str(o?.q, 400), 6));
  ipcMain.handle('prep:st:assign', (_, o: { text: string; subject?: string }) => analyzeAssignment(str(o?.text, 20000), notes(o?.subject)));
  ipcMain.handle('prep:st:check', (_, o: { answer: string; ideas: string[] }) =>
    coverage(str(o?.answer, 20000), (Array.isArray(o?.ideas) ? o.ideas : []).slice(0, 40).map((x) => str(x, 60))));

  // ---------- Enseñar: plan de clase con tus apuntes ----------
  const lessonFor = (o: { topic?: string; subject?: string; minutes?: number; audience?: string }) => {
    const audience: Audience = o?.audience === 'beginners' || o?.audience === 'advanced' ? o.audience : 'general';
    const plan = buildLesson(notes(o?.subject, 'teach'), { topic: str(o?.topic, 80), subject: str(o?.subject, 100), minutes: int(o?.minutes, 10, 180, 45), audience });
    if (!plan) throw new Error(T('No notes to plan a lesson from. Add your notes in «Your notes» first.'));
    return plan;
  };
  ipcMain.handle('prep:teach:topics', (_, subject?: string) => lessonTopics(notes(subject, 'teach')));
  ipcMain.handle('prep:teach:plan', (_, o: { topic?: string; subject?: string; minutes?: number; audience?: string }) => {
    const plan = lessonFor(o);
    return { plan, markdown: lessonMarkdown(plan) };
  });
  ipcMain.handle('prep:teach:save', async (_, o: { topic?: string; subject?: string; minutes?: number; audience?: string }) => {
    const plan = lessonFor(o);
    return saveMarkdown(getWin(), plan.title, lessonMarkdown(plan));
  });

  // ---------- Reuniones: tus hábitos y la agenda ----------
  ipcMain.handle('prep:coach:overview', () => coachOverview(allMeetings()));
  const agendaFor = (o: { goal?: string; topics?: unknown; minutes?: number; kind?: string; lang?: string }) => {
    const lang = practiceLang(o?.lang);
    const kind = (['decision', 'status', 'brainstorm', 'oneonone'] as const).find((k) => k === o?.kind) ?? 'decision';
    const topics = (Array.isArray(o?.topics) ? o.topics : str(o?.topics, 2000).split('\n')).slice(0, 12).map((x) => str(x, 120));
    const plan = buildAgenda({ goal: str(o?.goal, 200), topics, minutes: int(o?.minutes, 10, 240, 30), kind: kind as MeetingKind, lang });
    return { plan, markdown: agendaMarkdown(plan, lang) };
  };
  ipcMain.handle('prep:coach:agenda', (_, o: Parameters<typeof agendaFor>[0]) => agendaFor(o));
  ipcMain.handle('prep:coach:save', async (_, o: Parameters<typeof agendaFor>[0]) => {
    const a = agendaFor(o);
    return saveMarkdown(getWin(), a.plan.title, a.markdown);
  });

  ipcMain.handle('prep:reset', (_, scope: string) => {
    const study = (k: string) => k.startsWith('k');
    if (scope === 'study') for (const k of Object.keys(state.srs)) { if (study(k)) delete state.srs[k]; }
    else if (scope === 'interview') { for (const k of Object.keys(state.srs)) { if (!study(k)) delete state.srs[k]; } state.history = []; }
    savePrep(state);
  });
}
