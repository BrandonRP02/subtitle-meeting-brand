import { app, BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, Menu, Notification, screen, session, shell, type Rectangle } from 'electron';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import type { CaptionEvent, EngineStatus, Meeting, Settings, SetupProgress, Source, UpcomingEvent, Usage } from '../shared';
import { Whisper, whisperExe, whisperModelPath } from './whisper';
import { ask, briefTerms, currentTurn, suggest, summarize, translate, updateBrief } from './llm';
import { checkGemini, ollamaModels, onAiNotice, resetUsage, setRedactor, unloadOllama, usedOllama, warmGemini, warmupOllama } from './ai';
import { historyText, relatedMeetings } from './memory';
import { allMeetings, deleteMeeting, geminiKeySource, getGeminiKey, getMeeting, getSecret, listMeetings, loadSettings, resPath, saveMeeting, saveSettings, setGeminiKey, setSecret } from './store';
import { applyGlossary as fixTerms, detectLang, near, suggestionRead, words } from './text';
import { SpeakerTracker, voiceprint } from './speakers';
import { Redactor } from './privacy';
import { flushUsage, onUsage, usageToday } from './usage';
import { FullscreenWatch } from './fullscreen';
import { CalendarService } from './calendar';
import type { CalEvent } from './ics';
import { askContext, chunkMeetings, recentChunks, search } from './search';
import { exportEmail, exportMarkdown, exportNotion, exportPdf } from './export';
import { CPU_MODEL, GPU_MODEL, hasNvidia, runSetup, VAD_MODEL } from './setup';
import { installUpdate, startUpdater, type UpdateInfo } from './updater';
import { registerPrepIpc } from './prep-ipc';
import { getLang, locale, setLang, T } from '../i18n';

let win: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
let settings: Settings;
const whisper = new Whisper();

let meeting: Meeting | null = null;
let suggestAbort: AbortController | null = null;
let sugTimer: NodeJS.Timeout | null = null;
let lastGood: string[] = [];          // última tanda de sugerencias completa (se conserva en pantalla)
let lastSugKey = '';                 // texto del turno para el que se generó (evita regenerar lo mismo)
let generating = false;
let keepAlive: NodeJS.Timeout | null = null; // mantiene abierta la conexión con Gemini durante la reunión
let shown: string[] = [];             // sugerencias que se ven ahora en pantalla
let readBuf = '';                    // lo que has dicho (finales) desde que apareció la tanda actual
const lastText: Record<Source, string> = { other: '', me: '' }; // contexto para Whisper (mejora nombres y continuidad)
const speakers = new SpeakerTracker();  // identificación de participantes por la voz
const redactor = new Redactor({ pii: true, terms: [] });
let fullscreen: FullscreenWatch | null = null;
let calendar: CalendarService | null = null;
let updateInfo: UpdateInfo | null = null;
let setupState: SetupProgress | null = null; // descarga del motor de voz en curso (primer arranque)

// ---------- Ventanas ----------
let mini = false;
let pinned = false;
let isMax = false;                 // "maximizado" propio: las ventanas transparentes no se pueden maximizar de forma nativa
let normalBounds: Rectangle | undefined;

const send = (channel: string, payload?: unknown) =>
  [win, overlay].forEach((w) => w && !w.isDestroyed() && w.webContents.send(channel, payload));

const NORMAL_MIN = { w: 760, h: 520 };
const MINI_MIN = { w: 250, h: 210 };
const MINI_SIZE = { w: 320, h: 330 };
const minSize = () => (mini ? MINI_MIN : NORMAL_MIN);

/** Protección de captura deseada para la ventana principal (solo en modo mini y si el ajuste está activo). */
const protectWanted = () => mini && settings.hideOverlayFromCapture;

// ---------- Fondo "cristal esmerilado" ----------
// Windows 10 no puede desenfocar lo que hay detrás de una ventana. Se simula: se captura el escritorio SIN nuestra
// ventana (la protección de captura la excluye un instante), y la interfaz lo muestra difuminado como fondo del cristal.
type Backdrop = { url: string; dx: number; dy: number; dw: number; dh: number };
let lastBackdrop: Backdrop | null = null;
let capturing = false;

/** Con un juego o una app a pantalla completa no se captura el escritorio (competiría con ella por la GPU). */
const fullscreenPause = () => settings.pauseOnFullscreen && !!fullscreen?.active;

async function captureBackdrop() {
  if (!win || win.isDestroyed() || capturing || settings.lowPower || fullscreenPause() || win.isMinimized() || !win.isVisible()) return;
  capturing = true;
  try {
    const disp = screen.getDisplayMatching(win.getBounds());
    win.setContentProtection(true);                       // la ventana deja de aparecer en la captura (no en pantalla)
    await new Promise((r) => setTimeout(r, 45));
    let srcs: Electron.DesktopCapturerSource[] = [];
    try {
      srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(disp.size.width / 2), height: Math.round(disp.size.height / 2) } });
    } finally {
      if (win && !win.isDestroyed()) win.setContentProtection(protectWanted());
    }
    const src = srcs.find((s) => s.display_id === String(disp.id)) ?? srcs[0];
    if (!src || src.thumbnail.isEmpty()) return;
    lastBackdrop = {
      url: 'data:image/jpeg;base64,' + src.thumbnail.toJPEG(72).toString('base64'),
      dx: disp.bounds.x, dy: disp.bounds.y, dw: disp.size.width, dh: disp.size.height,
    };
    win?.webContents.send('backdrop', lastBackdrop);
  } catch { /* sin fondo: la interfaz usa solo el tinte */ }
  finally { capturing = false; }
}
const sendBounds = () => { if (win && !win.isDestroyed()) win.webContents.send('bounds', win.getBounds()); };

function createWindows() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1120, wa.width - 40), height: Math.min(760, wa.height - 40), center: true,
    // Ventana transparente y sin marco: se ve el escritorio a través del cristal.
    transparent: true, frame: false, backgroundColor: '#00000000', hasShadow: false, resizable: false,
    title: 'Subtitle Copilot', icon: join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  lockDown(win);
  win.loadFile(join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; overlay?.close(); });
  win.webContents.on('did-finish-load', () => { sendBounds(); void captureBackdrop(); });
  win.on('move', sendBounds);
  win.on('resize', sendBounds);
  win.on('moved', () => void captureBackdrop());
  win.on('restore', () => void captureBackdrop());
  win.on('resized', () => void captureBackdrop());
  win.on('focus', () => void captureBackdrop());
  setInterval(() => void captureBackdrop(), 40000); // refresco lento por si cambia lo que hay detrás (cada captura cuesta CPU)
}

/** La interfaz solo muestra sus propios archivos locales: ni navega a otras páginas ni abre ventanas nuevas. */
function lockDown(w: BrowserWindow) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
}

/** Maximizar propio (alterna entre el tamaño actual y toda el área de trabajo). */
function toggleMaximize() {
  if (!win || mini) return;
  if (isMax) {
    if (normalBounds) win.setBounds(normalBounds);
    isMax = false;
  } else {
    normalBounds = win.getBounds();
    win.setBounds(screen.getDisplayMatching(normalBounds).workArea);
    isMax = true;
  }
}

/** Modo mini: ventana compacta, siempre visible, anclada abajo a la derecha. */
function setMini(on: boolean) {
  if (!win || on === mini) return;
  if (on) {
    if (!isMax) normalBounds = win.getBounds(); // si estaba maximizada, se conservan los límites previos
    isMax = false;
    mini = true;
    const a = screen.getDisplayMatching(win.getBounds()).workArea;
    win.setBounds({ x: a.x + a.width - MINI_SIZE.w - 16, y: a.y + a.height - MINI_SIZE.h - 16, width: MINI_SIZE.w, height: MINI_SIZE.h });
    win.setAlwaysOnTop(true);
    win.setContentProtection(protectWanted());
    overlay?.close(); // el propio mini ya hace de subtítulos
  } else {
    mini = false;
    win.setAlwaysOnTop(pinned);
    win.setContentProtection(protectWanted());
    if (normalBounds) win.setBounds(normalBounds);
    if (meeting && settings.overlayEnabled) showOverlay();
  }
  send('mini', mini);
  sendBounds();
  setTimeout(() => void captureBackdrop(), 150);
}

function showOverlay() {
  if (mini || (overlay && !overlay.isDestroyed())) return;
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const w = Math.min(980, width - 80);
  overlay = new BrowserWindow({
    width: w, height: 230, x: Math.round((width - w) / 2), y: height - 250,
    transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    resizable: true, focusable: true,
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setContentProtection(settings.hideOverlayFromCapture);
  lockDown(overlay);
  overlay.loadFile(join(__dirname, 'renderer', 'overlay.html'));
  overlay.on('closed', () => (overlay = null));
}

// ---------- Motores ----------
const GEMINI_NAMES: Record<string, string> = {
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite', 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite', 'gemini-3.6-flash': 'Gemini 3.6 Flash',
};
// La comprobación de la clave consulta a Google: se cachea 2 min (o hasta que cambien clave/modelo)
let geminiCheck: { at: number; key: string; model: string; r: { ok: boolean; detail: string } } | null = null;

async function engineStatus(): Promise<EngineStatus> {
  const models = await ollamaModels(settings);
  const localOk = !!models?.some((m) => m === settings.llmModel || m.startsWith(settings.llmModel + ':'));
  const local = { label: T('Local AI · {model}', { model: settings.llmModel }), ok: localOk };
  let ai: EngineStatus['ai'] = { ...local, detail: models === null ? T('Ollama is not running') : localOk ? '' : T('Model not downloaded') };
  let fallback: EngineStatus['fallback'];
  if (settings.llmProvider === 'gemini') {
    const key = getGeminiKey();
    if (!geminiCheck || geminiCheck.key !== key || geminiCheck.model !== settings.geminiModel || Date.now() - geminiCheck.at > 120000) {
      geminiCheck = { at: Date.now(), key, model: settings.geminiModel, r: await checkGemini(settings) };
    }
    ai = { label: GEMINI_NAMES[settings.geminiModel] ?? settings.geminiModel, ok: geminiCheck.r.ok, detail: geminiCheck.r.detail };
    if (settings.localFallback) fallback = { label: T('Local fallback'), ok: localOk };
  }
  return {
    whisperBinary: existsSync(whisperExe()),
    whisperModel: existsSync(whisperModelPath(settings)),
    whisperBackend: whisper.backend,
    ai, fallback,
    hasGeminiKey: !!getGeminiKey(),
    keySource: geminiKeySource(),
  };
}

// ---------- Primer arranque: descarga del motor de voz ----------
/** Qué falta para transcribir (el instalador ya no incluye el motor ni los modelos: se descargan una vez). */
async function setupPlan() {
  const needBinary = !existsSync(whisperExe());
  const needVad = !existsSync(resPath('models', VAD_MODEL));
  let needModel: string | null = existsSync(whisperModelPath(settings)) ? null : settings.whisperModel;
  const gpu = await hasNvidia();
  // Sin GPU NVIDIA, el modelo grande iría lento: se usa uno más pequeño (si el usuario no eligió otro a mano)
  if (needModel === GPU_MODEL && !gpu) {
    settings.whisperModel = CPU_MODEL;
    settings.whisperThreads = Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)));
    saveSettings(settings);
    needModel = existsSync(whisperModelPath(settings)) ? null : CPU_MODEL;
  }
  return { gpu, needBinary, needVad, needModel };
}

let setupRun: Promise<void> | null = null;
function startSetup(): Promise<void> {
  if (setupRun) return setupRun;
  setupRun = (async () => {
    const plan = await setupPlan();
    if (!plan.needBinary && !plan.needModel && !plan.needVad) return;
    await runSetup(plan, (p) => { setupState = p.done ? null : p; send('setup', p); });
  })()
    .catch((e) => { const p = { step: 'error', label: T('Could not download the speech engine: {e}', { e: e instanceof Error ? e.message : String(e) }), error: String(e) }; setupState = p; send('setup', p); })
    .finally(() => { setupRun = null; });
  return setupRun;
}

/** Baja la prioridad de CPU de Ollama para que la reunión no deje lento el resto del PC (la inferencia va por GPU). */
function lowerOllamaPriority() {
  execFile('powershell', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
    "Get-Process | Where-Object { $_.Name -like 'ollama*' } | ForEach-Object { try { $_.PriorityClass = 'BelowNormal' } catch {} }"], { windowsHide: true }, () => {});
}

/** Ruta de ollama.exe: la del instalador (por usuario) o la que esté en el PATH; null si no está instalado. */
const ollamaExe = () => new Promise<string | null>((res) => {
  const def = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe');
  if (existsSync(def)) return res(def);
  execFile('where', ['ollama'], { windowsHide: true, timeout: 3000 }, (err, out) => res(err ? null : String(out).split(/\r?\n/)[0].trim() || null));
});

async function ensureOllama() {
  if (await ollamaModels(settings)) return;
  const exe = await ollamaExe();
  if (!exe) return; // no instalado: no hay nada que arrancar
  // spawn emite 'error' de forma asíncrona: sin este manejador, Electron mostraría un diálogo de error
  try { const p = spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => {}); p.unref(); } catch { /* no arrancó */ }
  for (let i = 0; i < 20; i++) {
    if (await ollamaModels(settings)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Estado de la IA local para el paso a paso de Ajustes. Con `start`, intenta abrir Ollama si está instalado pero cerrado. */
async function ollamaStatus(start = false) {
  if (start) await ensureOllama();
  const models = await ollamaModels(settings);
  const running = models !== null;
  const hasModel = !!models?.some((m) => m === settings.llmModel || m.startsWith(settings.llmModel + ':'));
  const installed = running || !!(await ollamaExe());
  return { installed, running, hasModel, model: settings.llmModel };
}

/** Descarga el modelo de la IA local con la API de Ollama, informando del progreso a la interfaz. */
let ollamaPulling = false;
async function pullOllamaModel() {
  if (ollamaPulling) return;
  const st = await ollamaStatus(true);
  if (!st.running) throw new Error(st.installed ? T('Ollama is not responding. Open it from the Start menu (step 2).') : T('Ollama is not installed: download it first (step 1).'));
  ollamaPulling = true;
  try {
    send('ollama-pull', { got: 0, total: 0 });
    const r = await fetch(`${settings.ollamaUrl}/api/pull`, { method: 'POST', body: JSON.stringify({ model: settings.llmModel, stream: true }) });
    if (!r.ok || !r.body) throw new Error(`Ollama ${r.status}: ${await r.text().catch(() => '')}`);
    const dec = new TextDecoder();
    let buf = '', last = 0;
    // respuesta en NDJSON: una línea por avance ({status, total, completed}) y {status: "success"} al terminar
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      buf += dec.decode(chunk, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const j = JSON.parse(line) as { error?: string; total?: number; completed?: number };
        if (j.error) throw new Error(j.error);
        if (j.total && j.completed !== undefined && Date.now() - last > 300) { last = Date.now(); send('ollama-pull', { got: j.completed, total: j.total }); }
      }
    }
    send('ollama-pull', { done: true });
  } finally { ollamaPulling = false; }
}

/** Menú del clic derecho: cortar, copiar, pegar y seleccionar todo (las ventanas sin marco no traen ninguno). */
function contextMenu(wc: Electron.WebContents) {
  wc.on('context-menu', (_e, p) => {
    const f = p.editFlags;
    const items: Electron.MenuItemConstructorOptions[] = p.isEditable
      ? [
          { role: 'cut', label: T('Cut'), enabled: f.canCut },
          { role: 'copy', label: T('Copy'), enabled: f.canCopy },
          { role: 'paste', label: T('Paste'), enabled: f.canPaste },
          { type: 'separator' },
          { role: 'selectAll', label: T('Select all'), enabled: f.canSelectAll },
        ]
      : p.selectionText.trim()
        ? [{ role: 'copy', label: T('Copy') }, { type: 'separator' }, { role: 'selectAll', label: T('Select all') }]
        : [];
    if (!items.length) return;
    const w = BrowserWindow.fromWebContents(wc);
    Menu.buildFromTemplate(items).popup(w ? { window: w } : {});
  });
}

// ---------- Eco del micrófono ----------
// Si los altavoces suenan, el micrófono recoge a la otra persona y se transcribiría también como "Tú". Se descarta el
// texto del micrófono que coincide en el tiempo y en las palabras con lo que dijo la otra persona.
interface OtherSeg { t0: number; t1: number; text: string; wait: Promise<void>; done: () => void }
const otherSegs = new Map<string, OtherSeg>();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function trackOther(id: string, t0: number, t1: number): OtherSeg {
  let o = otherSegs.get(id);
  if (!o) {
    let done!: () => void;
    const wait = new Promise<void>((r) => (done = r));
    o = { t0, t1, text: '', wait, done };
    otherSegs.set(id, o);
    const now = Date.now();
    for (const [k, v] of otherSegs) if (now - v.t1 > 30000) otherSegs.delete(k);
  }
  o.t1 = t1;
  return o;
}

async function isEcho(text: string, t0: number, t1: number) {
  const mine = words(text);
  if (mine.length < 2) return false;
  const cands = [...otherSegs.values()].filter((o) => o.t1 >= t0 - 700 && o.t0 <= t1 + 700);
  if (!cands.length) return false;
  // Si la otra persona aún se está transcribiendo, espera (máx. 2.5 s) para poder comparar
  await Promise.race([Promise.all(cands.map((c) => c.wait)), sleep(2500)]);
  const theirs = words(cands.map((c) => c.text).join(' '));
  if (!theirs.length) return false;
  const sim = mine.filter((w) => theirs.some((x) => near(w, x))).length / mine.length;
  const overlap = cands.reduce((m, c) => Math.max(m, Math.min(t1, c.t1) - Math.max(t0, c.t0)), 0) / Math.max(1, t1 - t0);
  return sim >= 0.5 || (overlap >= 0.6 && sim >= 0.3);
}

// ---------- Sugerencias ----------
// Las sugerencias solo se quitan cuando terminas de leerlas (suggestionRead, en text.ts).

/** Copia la sugerencia n (0 o 1) al portapapeles: atajos Ctrl+Alt+1 / Ctrl+Alt+2 desde cualquier app. */
function copySuggestion(n: number) {
  const t = shown[n];
  if (!t) return;
  clipboard.writeText(t);
  send('sug-copied', n);
}
const SHORTCUTS = ['CommandOrControl+Alt+1', 'CommandOrControl+Alt+2'];
/** Los atajos globales solo existen durante una reunión (fuera de ella no se le quitan teclas a otras apps). */
function setShortcuts(on: boolean) {
  for (const [i, acc] of SHORTCUTS.entries()) {
    if (!on) { if (globalShortcut.isRegistered(acc)) globalShortcut.unregister(acc); continue; }
    try { if (!globalShortcut.isRegistered(acc)) globalShortcut.register(acc, () => copySuggestion(i)); } catch { /* ocupado por otra app */ }
  }
}

function clearShown(forId: string) {
  shown = []; lastGood = []; readBuf = '';
  send('suggestions', { forId, done: true, clear: true });
}
function setShown(items: string[]) {
  if (items.join('|') !== shown.join('|')) readBuf = ''; // tanda nueva: se empieza a contar desde cero
  shown = items;
}

const cancelSuggestions = () => { if (sugTimer) clearTimeout(sugTimer); sugTimer = null; suggestAbort?.abort(); generating = false; };

/** Interrumpe una generación en curso y devuelve a pantalla la última tanda completa (no se deja texto cortado). */
function interruptSuggestions() {
  if (sugTimer) { clearTimeout(sugTimer); sugTimer = null; }
  if (!generating) return;
  suggestAbort?.abort();
  generating = false;
  lastSugKey = '';
  if (lastGood.length) { setShown(lastGood); send('suggestions', { forId: '', items: lastGood, done: false, pending: true }); }
}

// ---------- Ficha de la reunión (memoria de contexto) ----------
// La IA mantiene en segundo plano una ficha con el tema, el contexto y un glosario de términos tal como se usan en esta
// reunión. Las sugerencias la reciben (así "Antigravity" en una charla de programación es la herramienta, no la física)
// y Whisper recibe el glosario para escribir bien esos nombres.
let meetingTopic = '';
let brief = '';
let terms: string[] = [];
let briefBusy = false;
let briefAt = 0;
let briefIdx = 0; // segmentos ya incorporados a la ficha
let history = '';  // pendientes de reuniones anteriores del mismo tema (continuidad entre sesiones)
let historyFrom = ''; // qué palabras clave se usaron para buscarlas

function refreshBrief(force = false) {
  if (!meeting || !settings.suggestionsEnabled || briefBusy) return;
  const pending = meeting.segments.length - briefIdx;
  // cada 5 frases nuevas, o cada minuto si hay algo nuevo; la primera ficha con conversación real en cuanto hay
  // 2 frases (también si la que hay se hizo solo con el tema escrito, antes de que nadie hablara)
  const due = force || pending >= 5 || (pending >= 2 && (!brief || briefIdx === 0 || Date.now() - briefAt > 60000));
  if (!due) return;
  briefBusy = true;
  const m = meeting;
  const upto = m.segments.length;
  const recent = m.segments.slice(Math.max(0, briefIdx - 4), upto).slice(-40); // lo nuevo + un poco de solape
  void updateBrief(settings, { ...liveCtx(), history }, recent)
    .then((b) => {
      if (!b || meeting !== m) return;
      brief = b; terms = briefTerms(b);
      m.brief = b; saveMeeting(m);
      send('brief', b);
      loadHistory(); // con la ficha ya se sabe el tema: se buscan reuniones anteriores relacionadas
    })
    .catch(() => { /* sin cuota o sin conexión: se reintenta con las siguientes frases */ })
    .finally(() => { briefBusy = false; briefAt = Date.now(); briefIdx = upto; });
}

/** Busca reuniones anteriores del mismo tema (por tema escrito y glosario) y guarda lo que dejaron pendiente. */
function loadHistory() {
  if (!meeting) return;
  const probe = [meeting.topic ?? '', meeting.brief?.match(/(?:TEMA|TOPIC)\s*:\s*(.+)/i)?.[1] ?? ''].join(' ');
  if (!probe.trim() || probe === historyFrom) return;
  historyFrom = probe;
  const prev = relatedMeetings(meeting, listMeetings());
  history = prev.length ? historyText(prev) : '';
}

/** Términos con su forma correcta: los del glosario de la ficha y las palabras con mayúscula del tema que escribiste. */
const knownTerms = () => [...new Set([...terms, ...(meetingTopic.match(/\b\p{Lu}[\p{L}\p{N}]{3,}\b/gu) ?? [])])];

/** Contexto de la reunión en curso para la IA: tema, ficha, nombres de los participantes y asistentes del calendario. */
const liveCtx = () => ({ topic: meetingTopic, brief, names: meeting?.speakers, attendees: meeting?.attendees });

/** Qué datos se ocultan a Google: los ajustes de privacidad + (opcional) los nombres de los participantes. */
function syncRedactor() {
  const extra = settings.redactNames ? [...Object.values(meeting?.speakers ?? {}), ...(meeting?.attendees ?? []).flatMap((a) => [a.name, a.email ?? ''])] : [];
  redactor.setOptions({ pii: settings.redactPII, terms: [...settings.redactTerms.split(','), ...extra].map((x) => x.trim()).filter(Boolean) });
  setRedactor(settings.redactPII || extra.length || settings.redactTerms.trim() ? redactor : null);
}

// ---------- Traducción en vivo ----------
// Las frases de la otra parte se agrupan unos instantes y se traducen juntas (una petición para varias líneas).
let trQueue: { id: string; text: string }[] = [];
let trTimer: NodeJS.Timeout | null = null;
function queueTranslation(id: string, text: string) {
  const to = settings.translateTo;
  if (to === 'off' || detectLang(text) === to) return;
  trQueue.push({ id, text });
  if (!trTimer) trTimer = setTimeout(flushTranslations, 350);
}
function flushTranslations() {
  trTimer = null;
  const batch = trQueue.splice(0, 6);
  if (!batch.length || settings.translateTo === 'off') { trQueue = []; return; }
  const m = meeting;
  void translate(settings, batch.map((b) => b.text), settings.translateTo, knownTerms())
    .then((out) => {
      batch.forEach((b, k) => {
        if (!out[k]) return;
        send('translation', { id: b.id, text: out[k] });
        const seg = m?.segments.find((x) => x.id === b.id);
        if (seg) seg.tr = out[k];
      });
      if (m) saveMeeting(m);
    })
    .catch(() => { /* sin cuota o sin conexión: los subtítulos siguen sin traducción */ })
    .finally(() => { if (trQueue.length && !trTimer) trTimer = setTimeout(flushTranslations, 350); });
}

/** Contexto para Whisper: tema + términos del glosario (cómo se escriben) + lo último dicho por esa persona. */
const whisperPrompt = (source: Source) => {
  const vocab = [meetingTopic, ...terms].filter(Boolean).join(', ').slice(0, 220);
  return (vocab ? vocab + '. ' : '') + lastText[source].slice(-180);
};

/** Genera sugerencias para el turno actual de la otra persona. Las anteriores se mantienen en pantalla hasta que haya nuevas. */
function runSuggestions() {
  sugTimer = null;
  if (!meeting || !settings.suggestionsEnabled) return;
  const key = currentTurn(meeting.segments).texts.join(' ');
  if (!key || key === lastSugKey) return;
  lastSugKey = key;
  const ac = (suggestAbort = new AbortController());
  const forId = meeting.segments[meeting.segments.length - 1].id;
  generating = true;
  let latest: string[] = [];
  send('suggestions', { forId, done: false, pending: true });
  suggest(
    settings, meeting.segments, liveCtx(),
    // el streaming solo reemplaza lo que hay en pantalla cuando ya hay una primera respuesta con cuerpo
    (items) => { latest = items; if (!ac.signal.aborted && items[0] && items[0].length > 12) { setShown(items); send('suggestions', { forId, items, done: false }); } },
    ac.signal,
  ).then(() => {
    if (ac.signal.aborted) return;
    generating = false;
    if (latest.length) { lastGood = latest; setShown(latest); }
    send('suggestions', { forId, items: latest, done: true });
  }).catch((e) => {
    if (ac.signal.aborted) return;
    generating = false;
    lastSugKey = ''; // permitir reintento
    send('error', `LLM: ${e}`);
  });
}

// ---------- Segmentos de audio ----------
async function onSegment(source: Source, id: string, final: boolean, t0: number, t1: number, pcm: Float32Array) {
  if (!meeting) return;

  if (source === 'other') {
    // La otra persona sigue hablando: no se interrumpe lo que se ve, pero se cancela una generación a medias (el turno cambió)
    interruptSuggestions();
  }
  // parciales: se descartan si el motor está ocupado, en modo ahorro o con un juego a pantalla completa (menos GPU)
  if (!final && (whisper.busy || settings.lowPower || fullscreenPause())) return;
  const seg = source === 'other' ? trackOther(id, t0, t1) : null;

  let text = '';
  try { text = await whisper.transcribe(pcm, source === 'me' ? settings.myLanguage : settings.language, { source, final, prompt: whisperPrompt(source) }); }
  catch (e) { send('error', String(e)); seg?.done(); return; }
  text = fixTerms(text, knownTerms());
  if (seg) { seg.text = text; if (final) seg.done(); }
  if (!meeting) return;

  if (source === 'me' && text && final && (await isEcho(text, t0, t1))) text = '';
  if (!meeting) return;

  // Quién habla (solo la otra parte y solo frases finales: la huella de voz necesita la frase entera)
  let speaker: number | undefined;
  if (source === 'other' && final && text && settings.diarization) speaker = speakers.assign(voiceprint(pcm)) || undefined;

  const ev: CaptionEvent = { id, source, text, final, speaker };
  send('caption', ev);

  // ¿Terminaste de leer una sugerencia? (se comprueba también con los parciales para quitarla lo antes posible)
  if (source === 'me' && text && shown.length) {
    const spoken = readBuf + ' ' + text;
    if (shown.some((sg) => suggestionRead(sg, spoken))) clearShown(id);
    else if (final) readBuf = spoken.slice(-600);
  }
  if (!final || !text) return;

  lastText[source] = (lastText[source] + ' ' + text).slice(-300);
  meeting.segments.push({ id, t: Date.now() - meeting.startedAt, source, text, start: t0 - meeting.startedAt, end: t1 - meeting.startedAt, ...(speaker ? { speaker } : {}) });
  if (source === 'other') queueTranslation(id, text);
  saveMeeting(meeting);
  refreshBrief();

  if (source === 'other') {
    // breve margen por si llega otro fragmento enseguida (más largo con la API: cada petición gasta cuota gratuita)
    if (settings.suggestionsEnabled) sugTimer = setTimeout(runSuggestions, 60);
  }
  // Cuando hablas tú NO se tocan las sugerencias: así puedes leerlas mientras respondes. Solo se reemplazan cuando
  // la otra persona dice algo nuevo (y mientras se generan las nuevas, las actuales siguen visibles, atenuadas).
}

// ---------- Resumen con memoria entre sesiones ----------
const summarizing = new Set<string>();
/** Resume una reunión usando como contexto las anteriores del mismo tema, y guarda la memoria para la próxima llamada. */
async function summarizeMeeting(id: string): Promise<string | null> {
  const m = getMeeting(id);
  if (!m || !m.segments.length || summarizing.has(id)) return m?.summary ?? null;
  summarizing.add(id);
  send('summary-status', { id, busy: true });
  try {
    if (settings.llmProvider === 'ollama') await ensureOllama();
    const prior = relatedMeetings(m, listMeetings());
    const r = await summarize(settings, m, prior, historyText(prior));
    const fresh = getMeeting(id) ?? m; // por si se renombró o cambió mientras se resumía
    fresh.summary = r.summary;
    if (r.followup) fresh.followup = r.followup;
    fresh.relatedIds = prior.map((p) => p.id);
    saveMeeting(fresh);
    return fresh.summary;
  } finally {
    summarizing.delete(id);
    send('summary-status', { id, busy: false });
  }
}

// ---------- IPC ----------
function registerIpc() {
  registerPrepIpc(() => win); // entrevistas y estudio: motores locales, sin IA
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:set', (_, s: Settings) => {
    if (s.uiLang !== getLang()) geminiCheck = null; // el estado de la clave se vuelve a describir en el nuevo idioma
    settings = s; saveSettings(s); setLang(s.uiLang);
    send('settings', s);
    if (s.lowPower) lastBackdrop = null; else void captureBackdrop();
    if (s.overlayEnabled && meeting) showOverlay(); else if (!s.overlayEnabled) overlay?.close();
    overlay?.setContentProtection(s.hideOverlayFromCapture);
    win?.setContentProtection(protectWanted());
    syncRedactor();
    if (s.pauseOnFullscreen) fullscreen?.start(); else fullscreen?.stop();
    return s;
  });
  ipcMain.handle('engine:status', engineStatus);

  ipcMain.handle('session:start', async (_, topic?: string) => {
    resetUsage();
    if (setupRun || !existsSync(whisperExe()) || !existsSync(whisperModelPath(settings))) {
      void startSetup();
      throw new Error(T("The speech engine is still downloading (first run only). You'll see the progress above; try again when it finishes."));
    }
    if (settings.llmProvider === 'ollama') {
      await ensureOllama();
      await whisper.start(settings);
      if (settings.suggestionsEnabled) void warmupOllama(settings).then(lowerOllamaPriority);
    } else {
      // Con Gemini no se carga ningún modelo de IA en la GPU. Si hay respaldo local, solo se deja listo el servidor
      // de Ollama (sin cargar el modelo) por si hiciera falta.
      if (settings.localFallback) {
        // Sin clave se sabe de antemano que se usará el respaldo: se precarga para que la primera sugerencia no tarde
        if (!getGeminiKey() && settings.suggestionsEnabled) void ensureOllama().then(() => warmupOllama(settings)).then(lowerOllamaPriority);
        else void ensureOllama();
      }
      // Conexión con Google abierta desde ya (la primera sugerencia no paga la conexión) y mantenida viva cada 50 s
      if (settings.suggestionsEnabled) {
        void warmGemini(settings);
        if (keepAlive) clearInterval(keepAlive);
        keepAlive = setInterval(() => void warmGemini(settings), 50000);
      }
      await whisper.start(settings);
    }
    otherSegs.clear(); lastText.other = ''; lastText.me = ''; lastSugKey = ''; lastGood = []; shown = []; readBuf = '';
    meetingTopic = String(topic ?? '').trim().slice(0, 300); brief = ''; terms = []; briefIdx = 0; briefAt = 0; history = ''; historyFrom = '';
    const now = new Date().toLocaleString(locale());
    meeting = { id: randomUUID(), title: meetingTopic ? `${meetingTopic.slice(0, 60)} · ${now}` : T('Meeting {date}', { date: now }), startedAt: Date.now(), segments: [], ...(meetingTopic ? { topic: meetingTopic } : {}) };
    // Si la reunión coincide con un evento del calendario, se guardan sus asistentes (nombres para el resumen y el correo)
    const ev = calendar?.current();
    if (ev) { meeting.event = ev.title; if (ev.attendees.length) meeting.attendees = ev.attendees; }
    speakers.reset(); trQueue = [];
    syncRedactor();
    setShortcuts(true);
    saveMeeting(meeting);
    loadHistory();
    // Con un tema escrito, la ficha (y su glosario) se prepara ya, antes de que nadie hable
    if (meetingTopic) refreshBrief(true);
    if (settings.overlayEnabled) showOverlay();
    return meeting.id;
  });

  ipcMain.handle('session:stop', async () => {
    cancelSuggestions();
    const m = meeting; meeting = null;
    // Libera VRAM y RAM y detiene la conexión con Gemini (también si el inicio de la reunión falló a medias)
    overlay?.close();
    whisper.stop();
    if (keepAlive) { clearInterval(keepAlive); keepAlive = null; }
    if (settings.llmProvider === 'ollama' || usedOllama) { void unloadOllama(settings); lowerOllamaPriority(); }
    setShortcuts(false);
    if (trTimer) { clearTimeout(trTimer); trTimer = null; } trQueue = [];
    if (!m) return null;
    m.endedAt = Date.now();
    saveMeeting(m);
    // Resumen automático con la memoria para la próxima llamada (si hubo conversación suficiente)
    if (settings.autoSummary && m.segments.length >= 4) {
      void summarizeMeeting(m.id).catch((e) => send('error', T('Could not generate the summary: {e}', { e: e instanceof Error ? e.message : String(e) })));
    }
    return m.id;
  });

  ipcMain.handle('audio:segment', (_, source: Source, id: string, final: boolean, t0: number, t1: number, buf: ArrayBuffer) =>
    onSegment(source, id, final, t0, t1, new Float32Array(buf)));

  ipcMain.handle('meetings:list', listMeetings);
  ipcMain.handle('meetings:summarizing', () => [...summarizing]);
  ipcMain.handle('meetings:get', (_, id: string) => getMeeting(id));
  ipcMain.handle('meetings:delete', (_, id: string) => deleteMeeting(id));
  ipcMain.handle('meetings:summarize', (_, id: string) => summarizeMeeting(id));

  ipcMain.handle('clipboard:copy', (_, t: string) => clipboard.writeText(String(t)));
  ipcMain.handle('suggestion:copy', (_, n: number) => copySuggestion(Number(n)));

  // Participantes: nombre para "Persona N" (en la reunión en curso o en una guardada)
  ipcMain.handle('meetings:speaker', (_, id: string, n: number, name: string) => {
    const k = String(Math.max(1, Math.floor(Number(n)) || 1));
    const clean = String(name ?? '').trim().slice(0, 60);
    const target = meeting && meeting.id === id ? meeting : getMeeting(id);
    if (!target) return null;
    target.speakers = { ...(target.speakers ?? {}) };
    if (clean) target.speakers[k] = clean; else delete target.speakers[k];
    saveMeeting(target);
    if (target === meeting) syncRedactor();
    send('speakers', { id, speakers: target.speakers });
    return target.speakers;
  });

  // Buscar y preguntar en todas las reuniones
  ipcMain.handle('meetings:search', (_, q: string) =>
    search(chunkMeetings(allMeetings()), String(q ?? '').slice(0, 300), 30).map(({ text, ...h }) => h));
  ipcMain.handle('meetings:ask', async (_, q: string) => {
    const question = String(q ?? '').trim().slice(0, 500);
    if (!question) return { answer: '', sources: [] };
    const chunks = chunkMeetings(allMeetings());
    if (!chunks.length) return { answer: T('No saved meetings yet.'), sources: [] };
    // por palabras primero; si nada coincide (otro idioma, sinónimos), la IA lee lo más reciente
    const hits = search(chunks, question, 24);
    const { text, used } = askContext(hits.length ? hits : recentChunks(chunks));
    if (settings.llmProvider === 'ollama') await ensureOllama();
    const answer = await ask(settings, question, text);
    return { answer, sources: used.map(({ text: _t, ...h }) => h) };
  });

  // Exportar
  const loadOr = (id: string) => { const m = getMeeting(id); if (!m) throw new Error(T('Meeting not found')); return m; };
  ipcMain.handle('export:markdown', (_, id: string) => exportMarkdown(win, loadOr(id)));
  ipcMain.handle('export:pdf', (_, id: string) => exportPdf(win, loadOr(id)));
  ipcMain.handle('export:email', (_, id: string) => exportEmail(loadOr(id)));
  ipcMain.handle('export:notion', async (_, id: string) => {
    const url = await exportNotion(loadOr(id), getSecret('notion'), settings.notionParent);
    if (url) void shell.openExternal(url);
    return url;
  });
  ipcMain.handle('notion:setToken', (_, t: string) => { setSecret('notion', String(t ?? '')); return !!getSecret('notion'); });
  ipcMain.handle('notion:status', () => !!getSecret('notion'));

  // Calendario (enlace privado iCal; se guarda cifrado)
  ipcMain.handle('calendar:setUrl', async (_, u: string) => { setSecret('calendar', String(u ?? '')); const err = await calendar?.refresh(); return { has: !!getSecret('calendar'), error: err ?? '' }; });
  ipcMain.handle('calendar:status', () => ({ has: !!getSecret('calendar'), error: calendar?.lastError ?? '' }));
  ipcMain.handle('calendar:upcoming', () => upcomingEvents());

  // Cuota de Gemini, motor de voz y actualizaciones
  ipcMain.handle('usage:get', usageInfo);
  ipcMain.handle('setup:state', () => setupState);
  ipcMain.handle('setup:run', () => { void startSetup(); });
  ipcMain.handle('update:get', () => updateInfo);
  ipcMain.handle('update:install', () => installUpdate());
  ipcMain.handle('update:open', () => updateInfo && shell.openExternal(updateInfo.url));
  ipcMain.handle('fullscreen:get', () => ({ active: !!fullscreen?.active, game: !!fullscreen?.game }));

  // Clave de Gemini: se guarda cifrada y nunca se devuelve a la interfaz
  ipcMain.handle('ai:setKey', (_, key: string) => { setGeminiKey(String(key ?? '')); geminiCheck = null; return engineStatus(); });
  ipcMain.handle('meeting:topic', (_, topic: string) => {
    meetingTopic = String(topic ?? '').trim().slice(0, 300);
    if (meeting) { meeting.topic = meetingTopic || undefined; saveMeeting(meeting); refreshBrief(true); }
  });
  ipcMain.handle('ai:openKeyPage', () => shell.openExternal('https://aistudio.google.com/apikey'));
  ipcMain.handle('ai:openOllamaPage', () => shell.openExternal('https://ollama.com/download/windows'));
  ipcMain.handle('ollama:status', (_, start?: boolean) => ollamaStatus(!!start));
  ipcMain.handle('ollama:pull', async () => {
    let error = '';
    try { await pullOllamaModel(); }
    catch (e) { error = T('Could not download the model: {e}', { e: e instanceof Error ? e.message : String(e) }); }
    return { ...(await ollamaStatus()), error };
  });

  // Controles de la ventana (la barra de título es propia)
  ipcMain.handle('win:state', () => ({ mini, pinned }));
  ipcMain.handle('win:minimize', () => win?.minimize());
  ipcMain.handle('win:maximize', toggleMaximize);
  // Redimensionado manual (las ventanas transparentes de Windows no tienen bordes para arrastrar)
  ipcMain.handle('win:bounds', () => win?.getBounds());
  ipcMain.handle('backdrop:get', () => ({ backdrop: lastBackdrop, bounds: win?.getBounds() }));
  ipcMain.handle('win:setBounds', (_, r: Rectangle) => {
    if (!win) return;
    const m = minSize();
    const x = Math.round(r.x), y = Math.round(r.y);
    const w = Math.max(m.w, Math.round(r.width)), h = Math.max(m.h, Math.round(r.height));
    // al fijar el tamaño mínimo contra el borde izquierdo/superior, el origen no debe desplazarse
    const cur = win.getBounds();
    win.setBounds({ x: r.x !== cur.x && w === m.w ? cur.x + cur.width - w : x, y: r.y !== cur.y && h === m.h ? cur.y + cur.height - h : y, width: w, height: h });
    isMax = false;
  });
  ipcMain.handle('win:close', () => win?.close());
  ipcMain.handle('win:mini', (_, on?: boolean) => setMini(on ?? !mini));
  ipcMain.handle('win:pin', () => {
    pinned = !pinned;
    if (!mini) win?.setAlwaysOnTop(pinned);
    send('pin', pinned);
    return pinned;
  });
}

// ---------- Calendario ----------
/** Próximas reuniones del calendario, cada una con lo que quedó pendiente en reuniones anteriores del mismo tema. */
function upcomingEvents(): UpcomingEvent[] {
  const all = listMeetings();
  return (calendar?.upcoming() ?? []).slice(0, 6).map((e) => ({
    uid: e.uid, title: e.title, start: e.start, end: e.end, attendees: e.attendees,
    pending: pendingFor(e, all),
  }));
}
function pendingFor(e: CalEvent, all = listMeetings()): string[] {
  const probe = { id: '', title: e.title, topic: `${e.title} ${e.description ?? ''}`, startedAt: e.start + 1 };
  return relatedMeetings(probe, all, 2).flatMap((m) => [...(m.followup?.nextCall ?? []), ...(m.followup?.pending ?? [])]).slice(0, 5);
}
function notifySoon(e: CalEvent) {
  if (!Notification.isSupported()) return;
  const mins = Math.max(0, Math.round((e.start - Date.now()) / 60000));
  const pending = pendingFor(e);
  const n = new Notification({
    title: mins ? T('In {n} min: {title}', { n: mins, title: e.title }) : T('Starting now: {title}', { title: e.title }),
    body: pending.length ? `${T('Pending from last time:')}\n• ${pending.slice(0, 3).join('\n• ')}` : T('Click to prepare the meeting in Subtitle Copilot.'),
    icon: join(__dirname, '..', 'build', 'icon.ico'),
  });
  n.on('click', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    send('calendar-use', { uid: e.uid, title: e.title, start: e.start, end: e.end, attendees: e.attendees, pending });
  });
  n.show();
}

const usageInfo = (): Usage => ({ ...usageToday(), limit: settings.geminiDailyLimit, hidden: redactor.hidden });

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(() => {
  settings = loadSettings();
  setLang(settings.uiLang);
  // clic derecho con copiar/pegar en todas las ventanas (principal, overlay)
  app.on('web-contents-created', (_e, wc) => contextMenu(wc));

  // Audio del sistema (loopback de WASAPI): lo que "escuchas" por tus altavoces/auriculares
  // La fuente de pantalla solo hace falta como "envoltorio" del audio: se pide sin miniatura (capturar una imagen de la
  // pantalla podía quedarse colgado con un juego a pantalla completa) y con un límite de tiempo.
  let screenSrc: Electron.DesktopCapturerSource | undefined;
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    try {
      if (!screenSrc) {
        const list = await Promise.race([
          desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }),
          sleep(8000).then(() => [] as Electron.DesktopCapturerSource[]),
        ]);
        screenSrc = list[0];
      }
      if (!screenSrc) { cb({}); return; } // la captura falla con un error claro en lugar de quedarse esperando
      cb({ video: screenSrc, audio: 'loopback' });
    } catch { cb({}); }
  });
  // Permisos que la app necesita: micrófono y captura de audio del sistema.
  const allowed = new Set(['media', 'audioCapture', 'display-capture']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));

  registerIpc();
  onAiNotice((m) => send('notice', m));
  onUsage(() => send('usage', usageInfo()));
  syncRedactor();
  app.setAppUserModelId('com.local.subtitlecopilot'); // necesario para las notificaciones de Windows
  createWindows();

  // Juegos y apps a pantalla completa: se pausa el fondo de cristal y los subtítulos provisionales
  fullscreen = new FullscreenWatch((active, game) => {
    send('fullscreen', { active, game });
    if (active) {
      const what = game ? T('a full-screen game') : T('a full-screen app');
      send('notice', meeting
        ? T("Detected {what}: pausing the glass background and provisional captions so they don't slow it down (transcription continues).", { what })
        : T("Detected {what}: Subtitle Copilot is idling so it doesn't slow it down.", { what }));
    } else void captureBackdrop();
  });
  if (settings.pauseOnFullscreen) fullscreen.start();

  // Calendario: próxima reunión y aviso previo con lo pendiente
  calendar = new CalendarService(() => getSecret('calendar'), () => send('calendar', upcomingEvents()), notifySoon,
    () => settings.calendarLeadMin, () => settings.calendarNotify);
  calendar.start();

  // Primer arranque: descarga el motor de voz si falta. Actualizaciones automáticas (app instalada).
  void startSetup();
  if (settings.autoUpdate) startUpdater((u) => { updateInfo = u; send('update', u); });
  globalShortcut.register('CommandOrControl+Shift+M', () => setMini(!mini)); // alternar modo mini desde cualquier app
});

app.on('before-quit', () => {
  whisper.stop(); fullscreen?.stop(); calendar?.stop(); flushUsage();
  if (settings.llmProvider === 'ollama' || usedOllama) void unloadOllama(settings);
  globalShortcut.unregisterAll();
});
app.on('window-all-closed', () => app.quit());
