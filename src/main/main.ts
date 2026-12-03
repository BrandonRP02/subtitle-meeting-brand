import { app, BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, screen, session, shell, type Rectangle } from 'electron';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import type { CaptionEvent, EngineStatus, Meeting, Settings, Source } from '../shared';
import { Whisper, whisperExe, whisperModelPath } from './whisper';
import { briefTerms, currentTurn, suggest, summarize, updateBrief } from './llm';
import { checkGemini, ollamaModels, onAiNotice, resetUsage, unloadOllama, usedOllama, warmGemini, warmupOllama } from './ai';
import { historyText, relatedMeetings } from './memory';
import { deleteMeeting, geminiKeySource, getGeminiKey, getMeeting, listMeetings, loadSettings, saveMeeting, saveSettings, setGeminiKey } from './store';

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

async function captureBackdrop() {
  if (!win || win.isDestroyed() || capturing || settings.lowPower || win.isMinimized() || !win.isVisible()) return;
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
  const local = { label: `IA local · ${settings.llmModel}`, ok: localOk };
  let ai: EngineStatus['ai'] = { ...local, detail: models === null ? 'Ollama no está abierto' : localOk ? '' : 'Modelo no descargado' };
  let fallback: EngineStatus['fallback'];
  if (settings.llmProvider === 'gemini') {
    const key = getGeminiKey();
    if (!geminiCheck || geminiCheck.key !== key || geminiCheck.model !== settings.geminiModel || Date.now() - geminiCheck.at > 120000) {
      geminiCheck = { at: Date.now(), key, model: settings.geminiModel, r: await checkGemini(settings) };
    }
    ai = { label: GEMINI_NAMES[settings.geminiModel] ?? settings.geminiModel, ok: geminiCheck.r.ok, detail: geminiCheck.r.detail };
    if (settings.localFallback) fallback = { label: 'Respaldo local', ok: localOk };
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

/** Baja la prioridad de CPU de Ollama para que la reunión no deje lento el resto del PC (la inferencia va por GPU). */
function lowerOllamaPriority() {
  execFile('powershell', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
    "Get-Process | Where-Object { $_.Name -like 'ollama*' } | ForEach-Object { try { $_.PriorityClass = 'BelowNormal' } catch {} }"], { windowsHide: true }, () => {});
}

async function ensureOllama() {
  if (await ollamaModels(settings)) return;
  try { spawn('ollama', ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* no instalado */ }
  for (let i = 0; i < 20; i++) {
    if (await ollamaModels(settings)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

// ---------- Eco del micrófono ----------
// Si los altavoces suenan, el micrófono recoge a la otra persona y se transcribiría también como "Tú". Se descarta el
// texto del micrófono que coincide en el tiempo y en las palabras con lo que dijo la otra persona.
interface OtherSeg { t0: number; t1: number; text: string; wait: Promise<void>; done: () => void }
const otherSegs = new Map<string, OtherSeg>();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
/** Palabras iguales o casi iguales (misma raíz): la transcripción del eco no sale idéntica a la del sistema. */
const near = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 4) === b.slice(0, 4));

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
/** ¿Lo que has dicho cubre esta sugerencia hasta su última palabra? Compara en orden y con tolerancia (la transcripción
 *  de tu lectura no sale idéntica al texto). Así las sugerencias solo se quitan cuando terminas de leerlas. */
function suggestionRead(sug: string, spoken: string): boolean {
  const sw = words(sug), uw = words(spoken);
  if (sw.length < 2 || !uw.length) return false;
  const matched: boolean[] = [];
  let j = 0;
  for (const w of sw) {
    let hit = false;
    for (let k = j; k < uw.length; k++) if (near(w, uw[k])) { hit = true; j = k + 1; break; }
    matched.push(hit);
  }
  const ratio = matched.filter(Boolean).length / sw.length;
  const lastOk = matched[sw.length - 1] || (sw.length >= 5 && matched[sw.length - 2]); // tolera que Whisper pierda la última palabra
  return ratio >= 0.75 && lastOk;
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
  void updateBrief(settings, { topic: meetingTopic, brief, history }, recent)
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
  const probe = [meeting.topic ?? '', meeting.brief?.match(/TEMA\s*:\s*(.+)/i)?.[1] ?? ''].join(' ');
  if (!probe.trim() || probe === historyFrom) return;
  historyFrom = probe;
  const prev = relatedMeetings(meeting, listMeetings());
  history = prev.length ? historyText(prev) : '';
}

/** Términos con su forma correcta: los del glosario de la ficha y las palabras con mayúscula del tema que escribiste. */
const knownTerms = () => [...new Set([...terms, ...(meetingTopic.match(/\b\p{Lu}[\p{L}\p{N}]{3,}\b/gu) ?? [])])];

/** Corrige en el texto transcrito las variantes de los términos conocidos: Whisper suele escribir "anti-gravity",
 *  "anti gravity" o "antigravity" en lugar de "Antigravity". Solo términos de 5+ letras, para no tocar palabras comunes. */
function applyGlossary(text: string): string {
  let out = text;
  for (const term of knownTerms()) {
    const letters = term.replace(/[^\p{L}\p{N}]/gu, '');
    if (letters.length < 5) continue;
    // cada letra del término, permitiendo un guion o espacio entre ellas; sin distinguir mayúsculas
    const pattern = [...letters].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\-]?');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'giu'), term);
  }
  return out;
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
    settings, meeting.segments, { topic: meetingTopic, brief },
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
  if (!final && (whisper.busy || settings.lowPower)) return; // parciales: se descartan si el motor está ocupado o en modo ahorro
  const seg = source === 'other' ? trackOther(id, t0, t1) : null;

  let text = '';
  try { text = await whisper.transcribe(pcm, source === 'me' ? settings.myLanguage : settings.language, { source, final, prompt: whisperPrompt(source) }); }
  catch (e) { send('error', String(e)); seg?.done(); return; }
  text = applyGlossary(text);
  if (seg) { seg.text = text; if (final) seg.done(); }
  if (!meeting) return;

  if (source === 'me' && text && final && (await isEcho(text, t0, t1))) text = '';
  if (!meeting) return;

  const ev: CaptionEvent = { id, source, text, final };
  send('caption', ev);

  // ¿Terminaste de leer una sugerencia? (se comprueba también con los parciales para quitarla lo antes posible)
  if (source === 'me' && text && shown.length) {
    const spoken = readBuf + ' ' + text;
    if (shown.some((sg) => suggestionRead(sg, spoken))) clearShown(id);
    else if (final) readBuf = spoken.slice(-600);
  }
  if (!final || !text) return;

  lastText[source] = (lastText[source] + ' ' + text).slice(-300);
  meeting.segments.push({ id, t: Date.now() - meeting.startedAt, source, text, start: t0 - meeting.startedAt, end: t1 - meeting.startedAt });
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
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:set', (_, s: Settings) => {
    settings = s; saveSettings(s);
    send('settings', s);
    if (s.lowPower) lastBackdrop = null; else void captureBackdrop();
    if (s.overlayEnabled && meeting) showOverlay(); else if (!s.overlayEnabled) overlay?.close();
    overlay?.setContentProtection(s.hideOverlayFromCapture);
    win?.setContentProtection(protectWanted());
    return s;
  });
  ipcMain.handle('engine:status', engineStatus);

  ipcMain.handle('session:start', async (_, topic?: string) => {
    resetUsage();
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
    meeting = { id: randomUUID(), title: meetingTopic ? `${meetingTopic.slice(0, 60)} · ${new Date().toLocaleString()}` : `Reunión ${new Date().toLocaleString()}`, startedAt: Date.now(), segments: [], ...(meetingTopic ? { topic: meetingTopic } : {}) };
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
    if (!m) return null;
    m.endedAt = Date.now();
    saveMeeting(m);
    // Resumen automático con la memoria para la próxima llamada (si hubo conversación suficiente)
    if (settings.autoSummary && m.segments.length >= 4) {
      void summarizeMeeting(m.id).catch((e) => send('error', `No se pudo generar el resumen: ${e instanceof Error ? e.message : e}`));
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

  ipcMain.handle('clipboard:copy', (_, t: string) => clipboard.writeText(t));

  // Clave de Gemini: se guarda cifrada y nunca se devuelve a la interfaz
  ipcMain.handle('ai:setKey', (_, key: string) => { setGeminiKey(String(key ?? '')); geminiCheck = null; return engineStatus(); });
  ipcMain.handle('meeting:topic', (_, topic: string) => {
    meetingTopic = String(topic ?? '').trim().slice(0, 300);
    if (meeting) { meeting.topic = meetingTopic || undefined; saveMeeting(meeting); refreshBrief(true); }
  });
  ipcMain.handle('ai:openKeyPage', () => shell.openExternal('https://aistudio.google.com/apikey'));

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

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(() => {
  settings = loadSettings();

  // Audio del sistema (loopback de WASAPI): lo que "escuchas" por tus altavoces/auriculares
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    cb({ video: sources[0], audio: 'loopback' });
  });
  // Permisos que la app necesita: micrófono y captura de audio del sistema.
  const allowed = new Set(['media', 'audioCapture', 'display-capture']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));

  registerIpc();
  onAiNotice((m) => send('notice', m));
  createWindows();
  globalShortcut.register('CommandOrControl+Shift+M', () => setMini(!mini)); // alternar modo mini desde cualquier app
});

app.on('before-quit', () => { whisper.stop(); if (settings.llmProvider === 'ollama' || usedOllama) void unloadOllama(settings); globalShortcut.unregisterAll(); });
app.on('window-all-closed', () => app.quit());
