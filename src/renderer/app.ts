import { PROVIDERS, providerInfo, type CaptionEvent, type EngineStatus, type KeyState, type Meeting, type Segment, type Settings, type SetupProgress, type SuggestionsEvent, type TranslationEvent, type UpcomingEvent, type Usage } from '../shared';
import { Capture } from './capture';
import { getLang, T } from '../i18n';
import { cacheLang, cachedLang, localizeStatic } from './i18n-dom';
import { initPrep } from './prep';   // pestañas Entrevista, Estudio, Enseñar y Coach (conversaciones)

declare global { interface Window { api: { invoke(c: string, ...a: unknown[]): Promise<any>; on(c: string, cb: (p: any) => void): () => void } } }
const api = window.api;
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
// Idioma de la interfaz: el de la última vez al instante; el de los ajustes en cuanto llegan (más abajo)
localizeStatic(cachedLang());
initPrep();        // ya con el idioma puesto: los primeros mensajes salen en el idioma correcto
/** Nombre visible de quien habla: "You", el nombre que le pusiste o "Person N". */
const whoName = (source: string, speaker: number | undefined, names: Record<string, string> | undefined) =>
  source === 'me' ? T('You') : speaker ? names?.[speaker] || T('Person {n}', { n: speaker }) : T('Other person');

// ---------- Tabs ----------
document.querySelectorAll<HTMLButtonElement>('nav button').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('nav button, .tab').forEach((e) => e.classList.remove('active'));
    b.classList.add('active');
    $('tab-' + b.dataset.tab).classList.add('active');
    if (b.dataset.tab === 'meetings') void loadMeetings();
    if (b.dataset.tab === 'settings') void loadSettings();
  }),
);

// ---------- Ventana: barra de título y modo mini ----------
let isMini = false;
const applyMini = (on: boolean) => {
  isMini = on;
  document.body.classList.toggle('mini', on);
  $('b-mini').title = on ? T('Back to full view (Ctrl+Shift+M)') : T('Mini mode (Ctrl+Shift+M)');
  if (on) { // el modo mini solo muestra la pestaña "En vivo"
    document.querySelectorAll('nav button, .tab').forEach((e) => e.classList.remove('active'));
    document.querySelector('nav button[data-tab="live"]')!.classList.add('active');
    $('tab-live').classList.add('active');
  }
};
$('b-mini').onclick = () => void api.invoke('win:mini');
$('b-pin').onclick = () => void api.invoke('win:pin');
$('b-min').onclick = () => void api.invoke('win:minimize');
$('b-max').onclick = () => void api.invoke('win:maximize');
$('b-close').onclick = () => void api.invoke('win:close');
api.on('mini', applyMini);
api.on('pin', (p: boolean) => $('b-pin').classList.toggle('on', p));
void api.invoke('win:state').then((s: { mini: boolean; pinned: boolean }) => { applyMini(s.mini); $('b-pin').classList.toggle('on', s.pinned); });

// Redimensionado manual: la ventana transparente no tiene bordes nativos que arrastrar
interface Bounds { x: number; y: number; width: number; height: number }
document.querySelectorAll<HTMLElement>('.rz').forEach((h) => {
  h.addEventListener('pointerdown', async (e) => {
    e.preventDefault();
    h.setPointerCapture(e.pointerId);
    const dir = h.dataset.dir!;
    const b: Bounds = await api.invoke('win:bounds');
    const sx = e.screenX, sy = e.screenY;
    let raf = 0, next: Bounds | null = null;
    const move = (ev: PointerEvent) => {
      const dx = ev.screenX - sx, dy = ev.screenY - sy;
      let { x, y, width, height } = b;
      if (dir.includes('e')) width += dx;
      if (dir.includes('s')) height += dy;
      if (dir.includes('w')) { x += dx; width -= dx; }
      if (dir.includes('n')) { y += dy; height -= dy; }
      next = { x, y, width, height };
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (next) void api.invoke('win:setBounds', next); });
    };
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up);
  });
});

// Fondo de cristal esmerilado: el proceso principal envía el escritorio capturado; aquí se coloca alineado con la ventana
interface Backdrop { url: string; dx: number; dy: number; dw: number; dh: number }
const PAD = 60; // el elemento sobresale 60 px para que el difuminado no deje bordes transparentes
let bd: Backdrop | null = null, wbounds: Bounds | null = null, bdImg = '';
function paintBackdrop() {
  if (!bd || !wbounds || document.body.classList.contains('lowpower')) return;
  const el = $('backdrop');
  el.style.backgroundSize = `${bd.dw}px ${bd.dh}px`;
  el.style.backgroundPosition = `${bd.dx - wbounds.x + PAD}px ${bd.dy - wbounds.y + PAD}px`;
  if (bdImg !== bd.url) { // precarga la imagen para que el cambio no parpadee
    const url = bd.url, img = new Image();
    img.onload = () => { bdImg = url; el.style.backgroundImage = `url(${url})`; document.body.classList.add('has-backdrop'); };
    img.src = url;
  }
}
api.on('backdrop', (b: Backdrop) => { bd = b; paintBackdrop(); });
api.on('bounds', (b: Bounds) => { wbounds = b; paintBackdrop(); });
void api.invoke('backdrop:get').then((r: { backdrop: Backdrop | null; bounds: Bounds }) => { bd = r.backdrop; wbounds = r.bounds; paintBackdrop(); });

// Transparencia del cristal: 0 (muy transparente) … 100 (más opaco)
const applyTint = (v: number) => document.documentElement.style.setProperty('--tint', String(0.1 + (v / 100) * 0.7));
// Modo ahorro: sin desenfoque de fondo ni animaciones
const applyLowPower = (on: boolean) => { document.body.classList.toggle('lowpower', on); if (on) document.body.classList.remove('has-backdrop'); else paintBackdrop(); };
void api.invoke('settings:get').then((s: Settings) => { applyTint(s.glassOpacity ?? 30); applyLowPower(!!s.lowPower); applyLang(s.uiLang); });
api.on('settings', (s: Settings) => { applyTint(s.glassOpacity ?? 30); applyLowPower(!!s.lowPower); applyLang(s.uiLang); });

// ---------- Estado de los motores ----------
function renderEngine(s: EngineStatus) {
  const row = (ok: boolean, t: string) => `<div class="${ok ? 'ok' : 'bad'}">${t}</div>`;
  const whisperOk = s.whisperBinary && s.whisperModel;
  $('engine').innerHTML =
    row(whisperOk, `Whisper${s.whisperBackend ? `<small>${s.whisperBackend}</small>` : ''}`) +
    row(s.ai.ok, esc(s.ai.label)) +
    (!whisperOk ? `<div class="hint">${esc(T('The speech engine is missing: it downloads on first run (progress on «Live»).'))}</div>`
      : !s.ai.ok ? `<div class="hint">${esc(s.ai.detail || T('AI unavailable'))}</div>` : '');
}
async function refreshEngine() { renderEngine(await api.invoke('engine:status')); }
void refreshEngine();

// ---------- Proveedor de IA, modelo y clave ----------
// La clave nunca vuelve a la interfaz: aquí solo se sabe si hay una guardada y de dónde sale. Cada proveedor tiene la suya.
const provSel = $<HTMLSelectElement>('ai-provider');
const modelIn = $<HTMLInputElement>('ai-model');
const keyIn = $<HTMLInputElement>('ai-key');
provSel.innerHTML = PROVIDERS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
let savedModels: Record<string, string> = {};   // el modelo elegido en cada proveedor
let shownProvider: string = PROVIDERS[0].id;    // el que muestra el formulario ahora (puede no estar guardado aún)

const fillModels = (extra: string[] = []) => {
  const p = providerInfo(provSel.value);
  $('ai-models').innerHTML = [...new Set([...p.models, ...extra])].map((m) => `<option value="${esc(m)}"></option>`).join('');
};
function renderKey(st: KeyState) {
  const el = $('key-state');
  const where = st.source === 'env' ? T('in the .env file') : T('in Settings (encrypted)');
  el.textContent = !st.has ? T('No key found (neither in Settings nor in the .env file).')
    : st.ok === undefined ? T('Key {where}.', { where })
    : st.ok ? T('✓ Key {where}, verified.', { where })
    : T('Key {where}, but: {detail}.', { where, detail: st.detail || T('could not be verified') });
  el.className = 'key-state ' + (st.has && st.ok !== false ? 'good' : 'muted');
  keyIn.placeholder = st.has ? T('A key is saved. Paste a new one to replace it.') : T('Paste your key here');
}
/** Muestra la lista real de modelos de tu cuenta y, si el elegido no está, lo dice (y cambia el de por defecto). */
function renderModels(st: KeyState) {
  const el = $('model-state');
  el.hidden = true;
  if (st.models?.length) fillModels(st.models);
  if (!st.suggested) return;
  const p = providerInfo(provSel.value), cur = modelIn.value.trim();
  el.hidden = false;
  el.className = 'key-state muted';
  if (!cur || cur === p.model) {
    modelIn.value = st.suggested;
    el.textContent = T('The default model «{model}» is not on your account, so «{suggested}» was chosen. Press «Save changes» to keep it.', { model: p.model, suggested: st.suggested });
  } else el.textContent = T('The model «{model}» is not on your account. Suggested: «{suggested}».', { model: cur, suggested: st.suggested });
}
async function showProvider(keepModel = false) {
  const p = providerInfo(provSel.value);
  shownProvider = p.id;
  if (!keepModel) modelIn.value = savedModels[p.id] || p.model;
  fillModels();
  $('model-state').hidden = true;
  const note = $('ai-note');
  note.hidden = !p.free;
  note.textContent = T('{name} has a free plan with rate limits: handy to try it out. Create the key on its website.', { name: p.name });
  renderKey(await api.invoke('ai:keyState', p.id));
}
provSel.addEventListener('change', () => {
  savedModels[shownProvider] = modelIn.value.trim() || providerInfo(shownProvider).model;
  void showProvider();
});
$('key-get').onclick = (e) => { e.preventDefault(); void api.invoke('ai:openKeyPage', provSel.value); };
const afterKey = (st: KeyState) => { renderKey(st); renderModels(st); void refreshEngine(); };
$('key-save').onclick = async () => {
  const key = keyIn.value.trim();
  if (!key) { keyIn.focus(); return; }
  $('key-state').textContent = T('Checking the key…');
  keyIn.value = ''; // no se deja la clave a la vista
  afterKey(await api.invoke('ai:setKey', provSel.value, key, modelIn.value.trim()));
};
$('key-clear').onclick = async () => afterKey(await api.invoke('ai:setKey', provSel.value, ''));

/** Textos que dependen de a dónde va el texto de la reunión (se dice con claridad qué sale del equipo y qué no). */
const providerTexts = (id: string) => {
  renderUsage(null);
  const name = providerInfo(id).name;
  $('ai-chip').textContent = name;
  $('settings-sub').textContent = T('Audio is transcribed on your machine. For suggestions and summaries, the text is sent to {name}.', { name });
};
// el chip y el texto reflejan lo GUARDADO (no lo que se está editando en el formulario)
void api.invoke('settings:get').then((s: Settings) => providerTexts(s.llmProvider));
api.on('settings', (s: Settings) => providerTexts(s.llmProvider));

// Avisos informativos: se ocultan solos
let noticeTimer: number | undefined;
api.on('notice', (m: string) => {
  const e = $('error');
  e.textContent = m; e.classList.add('info'); e.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { if (e.classList.contains('info')) { e.hidden = true; e.classList.remove('info'); } }, 10000);
  void refreshEngine();
});

// ---------- Sesión en vivo ----------
const capture = new Capture();
let running = false;
const lines = new Map<string, HTMLElement>();

const showError = (m: string) => { const e = $('error'); e.classList.remove('info'); e.textContent = m; e.hidden = !m; };
/** Texto de estado bajo el título (se guarda la clave en inglés para poder traducirlo si cambia el idioma). */
let stateKey = 'Ready to listen. Press start and speak or play a call.';
const setState = (key: string) => { stateKey = key; $('state').textContent = T(key); };

const EMPTY_SUGS = () => `<div class="empty"><svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/></svg><p>${esc(T("When the other person speaks, I'll suggest what to reply"))}</p></div>`;

// Ecualizador: barras guiadas por el nivel real del audio (~10 veces/s). Sin animaciones CSS continuas, que en una
// ventana transparente de Windows obligan a copiar cada fotograma y gastan mucha CPU.
const eqBars = Array.from(document.querySelectorAll<HTMLElement>('#eq i'));
const EQ_SHAPE = [0.55, 0.8, 1, 0.9, 1, 0.75, 0.55];
function setEq(level: number) {
  eqBars.forEach((b, i) => b.style.transform = `scaleY(${Math.max(0.14, Math.min(1, level * EQ_SHAPE[i] * (0.75 + Math.random() * 0.5))).toFixed(2)})`);
}

let timerId: number | undefined;
let startedAt = 0;
function setRunningUi(on: boolean) {
  const btn = $<HTMLButtonElement>('toggle');
  btn.classList.toggle('running', on);
  $('toggle-text').textContent = on ? T('Stop and save') : T('Start meeting');
  $('eq').classList.toggle('on', on);
  if (!on) setEq(0);
  $('timer').hidden = !on;
  $('tb-live').hidden = !on;
  if (!on) setTimeout(() => renderUpdate(lastUpdate), 600);   // si llegó una actualización durante la reunión, ahora se enseña
  clearInterval(timerId);
  if (on) {
    startedAt = Date.now();
    const tick = () => {
      const s = Math.floor((Date.now() - startedAt) / 1000);
      const t = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      $('timer').textContent = t;
      $('tb-timer').textContent = t;
    };
    tick();
    timerId = window.setInterval(tick, 1000);
  }
}

$('toggle').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('toggle');
  btn.disabled = true;
  showError('');
  try {
    if (!running) {
      setState('Starting engines…');
      const s: Settings = await api.invoke('settings:get');
      $('brief-line').hidden = true;
      // si hay una reunión del calendario ahora mismo y no escribiste tema, se usa su título
      const ev = currentEvent();
      if (ev && !topicInput.value.trim()) { topicInput.value = ev.title; try { localStorage.setItem('topic', ev.title); } catch { /* */ } }
      liveId = await api.invoke('session:start', topicInput.value.trim());
      liveNames = {}; people.clear(); renderPeople();
      const micWarning = await capture.start({ withMic: s.micEnabled, interim: !s.lowPower, onLevel: setEq }, (source, id, final, t0, t1, pcm) => {
        const copy = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength);
        void api.invoke('audio:segment', source, id, final, t0, t1, copy);
      });
      if (micWarning) showError(micWarning);
      lines.clear();
      $('captions').innerHTML = '';
      sugKey = '';
      $('suggestions').classList.remove('stale');
      $('suggestions').innerHTML = EMPTY_SUGS();
      running = true;
      setRunningUi(true);
      renderCalendar();
      setState('Listening… captions appear as people speak.');
    } else {
      await capture.stop();
      const id: string | null = await api.invoke('session:stop');
      running = false;
      setRunningUi(false);
      renderCalendar();
      setState('Meeting saved. Generating the summary and notes for the next call…');
      if (id) selectedId = id;
    }
  } catch (e) {
    showError(String(e instanceof Error ? e.message : e));
    await capture.stop().catch(() => {});
    await api.invoke('session:stop').catch(() => {});
    running = false;
    setRunningUi(false);
    setState('Stopped.');
  } finally {
    btn.disabled = false;
    void refreshEngine();
  }
});

api.on('caption', (ev: CaptionEvent) => {
  const box = $('captions');
  let el = lines.get(ev.id);
  if (!ev.text) { el?.remove(); lines.delete(ev.id); return; }
  if (!el) {
    el = document.createElement('div');
    lines.set(ev.id, el);
    box.appendChild(el);
  }
  el.className = `line ${ev.source}` + (ev.final ? '' : ' interim') + (ev.speaker ? ` p${((ev.speaker - 1) % 6) + 1}` : '');
  if (ev.speaker) { el.dataset.speaker = String(ev.speaker); addPerson(ev.speaker); }
  const tr = el.querySelector('.tr')?.outerHTML ?? '';
  el.innerHTML = `<span class="who">${esc(whoName(ev.source, ev.speaker, liveNames))}</span><span class="txt">${esc(ev.text)}</span>${tr}`;
  box.scrollTop = box.scrollHeight;
});

// Traducción en vivo: aparece debajo de la frase original
api.on('translation', (ev: TranslationEvent) => {
  const el = lines.get(ev.id);
  if (!el) return;
  let tr = el.querySelector<HTMLElement>('.tr');
  if (!tr) { tr = document.createElement('div'); tr.className = 'tr'; el.appendChild(tr); }
  tr.textContent = ev.text;
  const box = $('captions');
  box.scrollTop = box.scrollHeight;
});

// ---------- Participantes (identificados por la voz) ----------
let liveId = '';
let liveNames: Record<string, string> = {};
const people = new Set<number>();
function addPerson(n: number) {
  if (people.has(n)) return;
  people.add(n);
  renderPeople();
}
function renderPeople() {
  const box = $('people');
  box.hidden = !people.size;
  box.innerHTML = `<span class="muted small">${esc(T('Participants:'))}</span>`;
  [...people].sort((a, b) => a - b).forEach((n) => {
    const i = document.createElement('input');
    i.className = `person p${((n - 1) % 6) + 1}`;
    i.placeholder = T('Person {n}', { n });
    i.value = liveNames[n] ?? '';
    i.maxLength = 60;
    i.title = T('Type their name: it will be used in captions, suggestions and the summary');
    i.onchange = () => void api.invoke('meetings:speaker', liveId, n, i.value);
    i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
    box.appendChild(i);
  });
}
api.on('speakers', (e: { id: string; speakers: Record<string, string> }) => {
  if (e.id !== liveId) return;
  liveNames = e.speakers ?? {};
  // reetiqueta las frases ya mostradas
  lines.forEach((el) => {
    const n = Number(el.dataset.speaker);
    const who = el.querySelector('.who');
    if (n && who) who.textContent = whoName('other', n, liveNames);
  });
});

let sugKey = '';
api.on('suggestions', (ev: SuggestionsEvent) => {
  const box = $('suggestions');
  if (ev.clear) { // el usuario respondió: las sugerencias ya no aplican
    sugKey = '';
    box.classList.remove('stale');
    box.innerHTML = `<div class="empty"><p>${esc(T('Done. Waiting for the other person…'))}</p></div>`;
    return;
  }
  if (ev.items && ev.items.length) {
    const items = ev.items.slice(0, 2);
    box.classList.toggle('stale', !!ev.pending);
    const key = items.join('|');
    if (key === sugKey && box.querySelector('.sug-item')) return; // misma lista: no se vuelve a dibujar (evita parpadeos)
    sugKey = key;
    box.innerHTML = '';
    items.forEach((t, i) => {
      const b = document.createElement('button');
      b.className = 'sug-item';
      b.innerHTML = `<span class="n">${i + 1}</span><span>${esc(t)}</span><span class="copy">${esc(T('COPY'))}</span>`;
      b.onclick = () => { void api.invoke('clipboard:copy', t); b.classList.add('copied'); b.querySelector('.copy')!.textContent = T('COPIED!'); };
      box.appendChild(b);
    });
    return;
  }
  // Se está generando una tanda nueva: lo que hay en pantalla se atenúa pero NO se borra
  if (ev.pending) {
    if (box.querySelector('.sug-item')) box.classList.add('stale');
    else box.innerHTML = `<div class="thinking"><span>${esc(T('Thinking…'))}</span></div>`;
  } else if (ev.done) box.classList.remove('stale');
});

api.on('error', (m: string) => showError(m));

// Atajos: Ctrl+1 / Ctrl+2 dentro de la ventana (Ctrl+Alt+1 / 2 funcionan desde cualquier app durante la reunión)
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || e.altKey || !['1', '2'].includes(e.key)) return;
  const t = e.target as HTMLElement;
  if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
  e.preventDefault();
  void api.invoke('suggestion:copy', Number(e.key) - 1);
});
api.on('sug-copied', (n: number) => {
  const b = $('suggestions').querySelectorAll<HTMLElement>('.sug-item')[n];
  if (!b) return;
  b.classList.add('copied');
  const c = b.querySelector('.copy');
  if (c) c.textContent = T('COPIED!');
});

// ---------- Primer arranque: descarga del motor de voz ----------
let lastSetup: SetupProgress | null = null;
function renderSetup(p: SetupProgress | null) {
  lastSetup = p;
  const box = $('setup');
  box.hidden = !p;
  if (!p) { void refreshEngine(); return; }
  box.classList.toggle('bad', !!p.error);
  box.querySelector('.setup-txt')!.textContent = p.label;
  (box.querySelector('.setup-bar i') as HTMLElement).style.width = p.total ? `${Math.round(((p.got ?? 0) / p.total) * 100)}%` : p.error ? '0' : '6%';
  $('setup-retry').hidden = !p.error;
  if (p.done) setTimeout(() => renderSetup(null), 2500);
}
api.on('setup', renderSetup);
void api.invoke('setup:state').then(renderSetup);
$('setup-retry').onclick = () => { renderSetup({ step: 'retry', label: T('Retrying…') }); void api.invoke('setup:run'); };

// ---------- Actualizaciones ----------
interface Change { title: string; text: string }
interface UpdateInfo { version: string; state: 'available' | 'downloading' | 'ready' | 'portable'; url: string; notes: Change[] }
let lastUpdate: UpdateInfo | null = null;

// Tarjeta con las novedades: sale sola una vez por versión (al estar lista, o disponible en la copia portátil), se vuelve a
// abrir desde el botón de la barra, y tras instalar la actualización se enseña otra vez lo que cambió.
interface Notice { kind: 'ready' | 'portable' | 'done'; version: string; notes: Change[] }
let notice: Notice | null = null;
function showNotice(n: Notice | null) {
  notice = n;
  $('upd-card').hidden = !n;
  if (!n) return;
  const v = n.version;
  $('upd-title').textContent = n.kind === 'done' ? T('Updated to version {v}', { v }) : n.kind === 'ready' ? T('Version {v} is ready', { v }) : T('Version {v} is available', { v });
  $('upd-sub').textContent = n.kind === 'done' ? T('Here is what changed.') : n.kind === 'ready' ? T('It installs when you close the app, or now if you restart.') : T('Download it from GitHub to update this copy.');
  const list = $('upd-list');
  list.textContent = '';
  for (const c of n.notes) {
    const li = document.createElement('li');
    if (c.title) { const b = document.createElement('b'); b.textContent = c.title; li.append(b, c.text ? ' ' + c.text : ''); } else li.textContent = c.text;
    list.append(li);
  }
  $('upd-news').hidden = !n.notes.length;
  $('upd-later').hidden = n.kind === 'done';
  const go = $<HTMLButtonElement>('upd-go');
  go.textContent = n.kind === 'done' ? T('Got it') : n.kind === 'ready' ? T('Restart and update') : T('Download');
  go.onclick = () => { if (n.kind === 'ready') void api.invoke('update:install'); else if (n.kind === 'portable') void api.invoke('update:open'); closeNotice(); };
}
function closeNotice() {
  const was = notice;
  showNotice(null);
  if (was?.kind === 'done') void api.invoke('whatsnew:done');   // ya las has visto: no se repiten al abrir la app
}
$('upd-x').onclick = closeNotice;
$('upd-later').onclick = () => showNotice(null);

function renderUpdate(u: UpdateInfo | null) {
  lastUpdate = u;
  const b = $<HTMLButtonElement>('tb-update');
  b.hidden = !u;
  if (!u) return;
  const v = u.version;
  b.textContent = u.state === 'ready' ? T('⬆ v{v} ready · Restart', { v }) : u.state === 'portable' ? T('⬆ New version v{v}', { v }) : T('⬇ Downloading v{v}…', { v });
  b.disabled = u.state === 'downloading';
  if (u.state === 'downloading' || u.state === 'available') return;
  const make = (): Notice => ({ kind: u.state === 'ready' ? 'ready' : 'portable', version: u.version, notes: u.notes ?? [] });
  b.onclick = () => showNotice(notice && notice.kind !== 'done' ? null : make());
  if (running) return;                  // en plena reunión no se tapa nada: la tarjeta sale sola al terminarla (el botón de la barra ya avisa)
  const key = `${u.state}:${u.version}`;
  try {
    if (localStorage.getItem('upd-seen') !== key) { localStorage.setItem('upd-seen', key); showNotice(make()); }
  } catch { /* sin almacenamiento: queda el botón de la barra */ }
}
api.on('update', renderUpdate);
void api.invoke('update:get').then(renderUpdate);
void api.invoke('whatsnew:get').then((w: { version: string; notes: Change[] } | null) => { if (w && !notice) showNotice({ kind: 'done', version: w.version, notes: w.notes }); });

// ---------- Cuota de la IA ----------
let lastUsage: Usage | null = null;
function renderUsage(u: Usage | null) {
  if (u) lastUsage = u;
  const box = $('usage');
  box.hidden = !lastUsage;
  if (!lastUsage) return;
  const { requests, limit, tokens, hidden } = lastUsage;
  const pct = Math.min(100, (requests / Math.max(1, limit)) * 100);
  box.classList.toggle('warn', pct >= 80);
  box.querySelector('.usage-txt')!.innerHTML = T('AI requests today: <b>{n}</b> / {limit}', { n: requests, limit }) +
    `<small>${tokens >= 1000 ? (tokens / 1000).toFixed(1) + 'k' : tokens} tokens${hidden ? ' · ' + T('{n} hidden items', { n: hidden }) : ''}</small>`;
  (box.querySelector('.usage-bar i') as HTMLElement).style.width = pct + '%';
  box.title = T('Requests to the AI provider since midnight (Pacific time), when free quotas usually reset. Adjust the limit in Settings.');
}
api.on('usage', renderUsage);
void api.invoke('usage:get').then(renderUsage);

// ---------- Calendario ----------
let calEvents: UpcomingEvent[] = [];
const hhmm = (t: number) => new Date(t).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
/** Evento en curso o que empieza en menos de 10 minutos. */
const currentEvent = () => calEvents.find((e) => e.start - 600000 <= Date.now() && Date.now() < e.end);
function renderCalendar() {
  const line = $('cal-line');
  const now = Date.now();
  const next = calEvents.find((e) => e.end > now);
  line.hidden = !next || running;
  if (!next) return;
  const mins = Math.round((next.start - now) / 60000);
  const when = next.start <= now ? T('now') : mins < 60 ? T('in {n} min', { n: mins }) : hhmm(next.start);
  line.innerHTML = `📅 <b>${esc(next.title)}</b> · ${when}${next.attendees.length ? ' · ' + T('{n} attendees', { n: next.attendees.length }) : ''} <button class="link" id="cal-use">${esc(T('Use as topic'))}</button>`;
  line.title = next.pending.length ? T('Pending from last time:') + '\n• ' + next.pending.join('\n• ') : '';
  $('cal-use').onclick = () => { topicInput.value = next.title; sendTopic(); };
}
api.on('calendar', (evs: UpcomingEvent[]) => { calEvents = evs; renderCalendar(); });
// El aviso diario de repaso abre la pestaña que toca (Estudio o Entrevista)
api.on('open-tab', (t: string) => document.querySelector<HTMLButtonElement>(`nav button[data-tab="${t}"]`)?.click());
api.on('calendar-use', (e: UpcomingEvent) => {
  document.querySelector<HTMLButtonElement>('nav button[data-tab="live"]')?.click();
  if (!running) { topicInput.value = e.title; sendTopic(); }
});
void api.invoke('calendar:upcoming').then((evs: UpcomingEvent[]) => { calEvents = evs; renderCalendar(); });
setInterval(renderCalendar, 60000);

// ---------- Tema de la reunión y ficha de contexto ----------
// El tema es opcional: da contexto desde la primera frase. Se recuerda entre reuniones y se puede cambiar en cualquier momento.
const topicInput = $<HTMLInputElement>('topic');
try { topicInput.value = localStorage.getItem('topic') ?? ''; } catch { /* sin almacenamiento */ }
const sendTopic = () => {
  try { localStorage.setItem('topic', topicInput.value.trim()); } catch { /* sin almacenamiento */ }
  void api.invoke('meeting:topic', topicInput.value.trim());
};
topicInput.addEventListener('change', sendTopic);
topicInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') topicInput.blur(); });
// La IA muestra qué entendió del tema (primera línea de la ficha); la ficha completa, al pasar el ratón
api.on('brief', (b: string) => {
  const tema = b.match(/(?:TEMA|TOPIC)\s*:\s*(.+)/i)?.[1]?.trim() ?? b.split('\n')[0];
  const line = $('brief-line');
  line.textContent = '🧭 ' + tema;
  line.title = b;
  line.hidden = false;
});

// ---------- Reuniones ----------
let selectedId: string | null = null;
let summarizing = new Set<string>();

/** Markdown mínimo y seguro (se escapa todo antes): títulos ##, viñetas, **negrita**. Suficiente para los resúmenes. */
function md(text: string): string {
  const out: string[] = [];
  let list = false;
  for (const raw of esc(text).split('\n')) {
    const line = raw.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    const li = line.match(/^\s*[-*•]\s+(.*)/);
    if (li) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${li[1]}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    const h = line.match(/^\s*#{1,4}\s+(.*)/);
    if (h) out.push(`<h3>${h[1]}</h3>`);
    else if (line.trim()) out.push(`<p>${line}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

async function loadMeetings() {
  const list: Omit<Meeting, 'segments'>[] = await api.invoke('meetings:list');
  summarizing = new Set(await api.invoke('meetings:summarizing'));
  const box = $('meeting-list');
  box.innerHTML = list.length ? '' : `<div class="empty"><p>${esc(T('No saved meetings yet'))}</p></div>`;
  list.forEach((m) => {
    const d = document.createElement('div');
    d.className = 'item' + (m.id === selectedId ? ' sel' : '');
    const badge = summarizing.has(m.id) ? `<span class="badge busy">${esc(T('summarizing…'))}</span>` : m.summary ? `<span class="badge">${esc(T('summary'))}</span>` : '';
    d.innerHTML = `${esc(m.title)}${badge}<small>${new Date(m.startedAt).toLocaleString(getLang())}</small>`;
    d.onclick = () => { selectedId = m.id; void loadMeetings(); };
    box.appendChild(d);
  });
  if (selectedId) void showMeeting(selectedId);
}

async function showMeeting(id: string) {
  const m: Meeting | null = await api.invoke('meetings:get', id);
  const box = $('meeting-detail');
  if (!m) { box.innerHTML = `<div class="empty"><p>${esc(T('Select a meeting'))}</p></div>`; return; }
  const t = (ms: number) => new Date(ms).toISOString().substring(14, 19);
  const busy = summarizing.has(id);
  const ids = [...new Set(m.segments.filter((x) => x.source === 'other' && x.speaker).map((x) => x.speaker!))].sort((a, b) => a - b);
  const who = (x: Segment) => whoName(x.source, x.speaker, m.speakers);
  // Reuniones anteriores con las que se relacionó (memoria entre sesiones)
  const all: Omit<Meeting, 'segments'>[] = m.relatedIds?.length ? await api.invoke('meetings:list') : [];
  const related = (m.relatedIds ?? []).map((rid) => all.find((x) => x.id === rid)).filter(Boolean) as Omit<Meeting, 'segments'>[];
  const f = m.followup;
  const memo = f && (f.nextCall.length || f.pending.length || f.lessons.length) ? `
    <div class="memo">
      <h3>${esc(T('🧠 Memory for the next call'))}</h3>
      ${f.nextCall.length ? `<b>${esc(T('Prepare / follow up'))}</b><ul>${f.nextCall.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${f.pending.length ? `<b>${esc(T('Pending'))}</b><ul>${f.pending.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${f.lessons.length ? `<b>${esc(T('To improve'))}</b><ul>${f.lessons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="muted small">${esc(T('It will be used as context in upcoming meetings on the same topic.'))}</p>
    </div>` : '';
  box.innerHTML = `
    <h2>${esc(m.title)}</h2>
    ${m.topic ? `<p class="muted small">${esc(T('Topic: {t}', { t: m.topic }))}</p>` : ''}
    <div class="detail-actions">
      <button class="ghost" id="d-sum" ${busy ? 'disabled' : ''}>${esc(busy ? T('Generating summary…') : m.summary ? T('✨ Regenerate summary') : T('✨ Generate summary'))}</button>
      <button class="ghost" id="d-copy">${esc(T('Copy transcript'))}</button>
      ${m.summary ? `<button class="ghost" id="d-copy-sum">${esc(T('Copy summary'))}</button>` : ''}
      <button class="ghost danger" id="d-del">${esc(T('Delete'))}</button>
    </div>
    <div class="detail-actions export">
      <span class="muted small">${esc(T('Export:'))}</span>
      <button class="ghost" data-exp="markdown">Markdown</button>
      <button class="ghost" data-exp="pdf">PDF</button>
      <button class="ghost" data-exp="email" title="${esc(T('Opens a draft in your email app, addressed to the calendar attendees'))}">${esc(T('Email'))}</button>
      <button class="ghost" data-exp="notion">Notion</button>
      <span id="d-exp-msg" class="muted small"></span>
    </div>
    ${ids.length ? `<div class="people inline"><span class="muted small">${esc(T('Participants:'))}</span>${ids.map((n) => `<input class="person p${((n - 1) % 6) + 1}" data-n="${n}" maxlength="60" placeholder="${esc(T('Person {n}', { n }))}" value="${esc(m.speakers?.[n] ?? '')}" />`).join('')}</div>` : ''}
    ${m.attendees?.length ? `<p class="muted small">📅 ${esc(m.event ?? T('Calendar'))}: ${m.attendees.map((a) => esc(a.name)).join(', ')}</p>` : ''}
    ${related.length ? `<p class="related muted small">🔗 ${esc(T('Continues:'))} ${related.map((r) => esc(r.topic || r.title)).join(' · ')}</p>` : ''}
    ${m.summary ? `<div class="summary">${md(m.summary)}</div>` : ''}
    ${memo}
    <h3 class="tr-title">${esc(T('Transcript'))}</h3>
    <div class="captions">${m.segments.map((s) => `<div class="line ${s.source}${s.speaker ? ` p${((s.speaker - 1) % 6) + 1}` : ''}"><span class="who">${esc(who(s))}<span class="ts">${t(s.t)}</span></span>${esc(s.text)}${s.tr ? `<div class="tr">${esc(s.tr)}</div>` : ''}</div>`).join('') || `<div class="empty"><p>${esc(T('No transcript.'))}</p></div>`}</div>`;
  box.querySelectorAll<HTMLInputElement>('input.person').forEach((i) => {
    i.onchange = async () => { await api.invoke('meetings:speaker', id, Number(i.dataset.n), i.value); void showMeeting(id); };
    i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
  });
  box.querySelectorAll<HTMLButtonElement>('[data-exp]').forEach((b) => {
    b.onclick = async () => {
      const kind = b.dataset.exp!;
      const msg = $('d-exp-msg');
      msg.textContent = kind === 'notion' ? T('Sending to Notion…') : '';
      try {
        const out: string | null = await api.invoke(`export:${kind}`, id);
        msg.textContent = kind === 'email' ? T('Email draft opened.') : kind === 'notion' ? T('Page created in Notion ✓') : out ? T('Saved ✓ {path}', { path: out }) : '';
      } catch (e) { msg.textContent = ''; showError(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    };
  });
  const sum = $<HTMLButtonElement>('d-sum');
  sum.onclick = async () => {
    sum.disabled = true; sum.textContent = T('Generating summary…');
    try { await api.invoke('meetings:summarize', id); } catch (e) { showError(String(e instanceof Error ? e.message : e)); }
    void loadMeetings();
  };
  $('d-copy').onclick = () =>
    void api.invoke('clipboard:copy', m.segments.map((s) => `[${t(s.t)}] ${s.source === 'me' ? T('Me') : who(s)}: ${s.text}`).join('\n'));
  if (m.summary) $('d-copy-sum').onclick = () => void api.invoke('clipboard:copy', m.summary!);
  $('d-del').onclick = async () => {
    if (!confirm(T("Delete this meeting and its transcript? This can't be undone."))) return;
    await api.invoke('meetings:delete', id); selectedId = null; void loadMeetings();
    box.innerHTML = `<div class="empty"><p>${esc(T('Select a meeting'))}</p></div>`;
  };
}

// ---------- Buscar y preguntar en todas las reuniones ----------
interface Hit { meetingId: string; title: string; startedAt: number; kind: string; t?: number; snippet: string }
const kindLabel = (k: string) => T(k === 'summary' ? 'summary' : k === 'memory' ? 'memory' : 'transcript');
const hitHtml = (h: Hit, n?: number) => `<button class="hit" data-id="${h.meetingId}">${n ? `<span class="n">${n}</span>` : ''}<b>${esc(h.title)}</b>
  <small>${new Date(h.startedAt).toLocaleDateString(getLang())} · ${esc(kindLabel(h.kind))}${h.t !== undefined ? ' · ' + new Date(h.t).toISOString().substring(14, 19) : ''}</small>
  <span>${esc(h.snippet)}</span></button>`;
function bindHits(box: HTMLElement) {
  box.querySelectorAll<HTMLButtonElement>('.hit').forEach((b) => (b.onclick = () => { selectedId = b.dataset.id!; void loadMeetings(); }));
}
const searchQ = $<HTMLInputElement>('search-q');
$('search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = searchQ.value.trim();
  if (!q) return;
  const hits: Hit[] = await api.invoke('meetings:search', q);
  const box = $('meeting-detail');
  box.innerHTML = `<h2>${esc(T('Results for «{q}»', { q }))}</h2>` + (hits.length ? hits.map((h) => hitHtml(h)).join('') : `<div class="empty"><p>${esc(T('No results. Try other words or press ✨ Ask.'))}</p></div>`);
  bindHits(box);
});
$('ask-btn').onclick = async () => {
  const q = searchQ.value.trim();
  if (!q) { searchQ.focus(); return; }
  const box = $('meeting-detail');
  const btn = $<HTMLButtonElement>('ask-btn');
  btn.disabled = true;
  box.innerHTML = `<h2>${esc(q)}</h2><div class="thinking"><span>${esc(T('Searching your meetings…'))}</span></div>`;
  try {
    const r: { answer: string; sources: Hit[] } = await api.invoke('meetings:ask', q);
    box.innerHTML = `<h2>${esc(q)}</h2><div class="summary answer">${md(r.answer)}</div>` +
      (r.sources.length ? `<h3 class="tr-title">${esc(T('Sources'))}</h3>${r.sources.map((h, i) => hitHtml(h, i + 1)).join('')}` : '');
    bindHits(box);
  } catch (e) {
    box.innerHTML = `<h2>${esc(q)}</h2>`;
    showError(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  } finally { btn.disabled = false; }
};

// El resumen automático termina en segundo plano: se avisa y se refresca la lista
api.on('summary-status', (e: { id: string; busy: boolean }) => {
  if (e.busy) summarizing.add(e.id); else summarizing.delete(e.id);
  if (!e.busy && !running) setState('Summary ready, with notes for the next call (Meetings tab).');
  if ($('tab-meetings').classList.contains('active')) void loadMeetings();
});

// ---------- Ajustes ----------
const form = $<HTMLFormElement>('settings-form');
async function loadSettings() {
  const s: Settings = await api.invoke('settings:get');
  applyTint(s.glassOpacity ?? 30);
  for (const [k, v] of Object.entries(s)) {
    const el = form.elements.namedItem(k) as HTMLInputElement | null;
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = v as boolean; else el.value = String(v);
  }
  savedModels = { ...(s.llmModels ?? {}) };
  provSel.value = s.llmProvider;
  await showProvider(true);
  renderCalState(await api.invoke('calendar:status'));
  renderNotionState(await api.invoke('notion:status'));
}

function renderCalState(st: { has: boolean; error: string }) {
  $('cal-state').textContent = st.error ? st.error : st.has ? T('✓ Calendar connected (link stored encrypted).') : T('No calendar connected.');
  $('cal-state').className = 'key-state ' + (st.has && !st.error ? 'good' : 'muted');
}
function renderNotionState(has: boolean) {
  $('notion-state').textContent = has ? T('✓ Notion token saved (encrypted).') : T('No Notion token.');
  $('notion-state').className = 'key-state ' + (has ? 'good' : 'muted');
}
$('cal-save').onclick = async () => {
  const i = $<HTMLInputElement>('cal-url');
  if (!i.value.trim()) { i.focus(); return; }
  $('cal-state').textContent = T('Checking the calendar…');
  const st = await api.invoke('calendar:setUrl', i.value.trim());
  i.value = '';
  renderCalState(st);
};
$('cal-clear').onclick = async () => renderCalState(await api.invoke('calendar:setUrl', ''));
$('notion-save').onclick = async () => {
  const i = $<HTMLInputElement>('notion-token');
  if (!i.value.trim()) { i.focus(); return; }
  renderNotionState(await api.invoke('notion:setToken', i.value.trim()));
  i.value = '';
};
$('notion-clear').onclick = async () => renderNotionState(await api.invoke('notion:setToken', ''));
(form.elements.namedItem('glassOpacity') as HTMLInputElement | null)?.addEventListener('input', (e) => applyTint(Number((e.target as HTMLInputElement).value))); // vista previa en vivo
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const cur: Settings = await api.invoke('settings:get');
  const next: any = { ...cur };
  for (const k of Object.keys(cur)) {
    const el = form.elements.namedItem(k) as HTMLInputElement | null;
    if (!el) continue;
    next[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value;
  }
  next.llmModel = String(next.llmModel ?? '').trim() || providerInfo(next.llmProvider).model;
  next.llmModels = { ...(cur.llmModels ?? {}), ...savedModels, [next.llmProvider]: next.llmModel };
  savedModels = next.llmModels;
  await api.invoke('settings:set', next);
  $('saved').textContent = T('Saved ✓');
  setTimeout(() => ($('saved').textContent = ''), 2000);
  void refreshEngine();
});
void loadSettings();

// ---------- Cambio de idioma de la interfaz ----------
// Sin recargar la ventana (una reunión en curso seguiría grabando): se traduce el HTML fijo y se vuelve a pintar lo dinámico.
function applyLang(lang: string | undefined) {
  const l = lang === 'es' ? 'es' : 'en';
  cacheLang(l);
  if (l === getLang() && document.documentElement.lang === l) return;
  localizeStatic(l);
  applyMini(isMini);
  $('toggle-text').textContent = running ? T('Stop and save') : T('Start meeting'); // sin setRunningUi: reiniciaría el cronómetro
  setState(stateKey);
  if (!$('suggestions').querySelector('.sug-item')) $('suggestions').innerHTML = EMPTY_SUGS();
  $('suggestions').querySelectorAll('.sug-item .copy').forEach((c) => (c.textContent = T(c.closest('.copied') ? 'COPIED!' : 'COPY')));
  lines.forEach((el) => { const w = el.querySelector('.who'); if (w) w.textContent = whoName(el.classList.contains('me') ? 'me' : 'other', Number(el.dataset.speaker) || undefined, liveNames); });
  if (people.size) renderPeople();
  renderSetup(lastSetup);
  renderUpdate(lastUpdate);
  renderUsage(null);
  renderCalendar();
  void api.invoke('settings:get').then((s: Settings) => providerTexts(s.llmProvider));
  void refreshEngine();
  if ($('tab-meetings').classList.contains('active') || selectedId) void loadMeetings();   // también la reunión abierta, aunque estés en otra pestaña
  else $('meeting-detail').innerHTML = `<div class="empty"><p>${esc(T('Select a meeting'))}</p></div>`;
  void loadSettings();
  window.dispatchEvent(new Event('langchange'));   // las conversaciones de Entrevista, Estudio, Enseñar y Coach se repintan
}
