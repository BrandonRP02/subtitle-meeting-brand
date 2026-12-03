import type { CaptionEvent, EngineStatus, Meeting, Settings, SuggestionsEvent } from '../shared';
import { Capture } from './capture';

declare global { interface Window { api: { invoke(c: string, ...a: unknown[]): Promise<any>; on(c: string, cb: (p: any) => void): () => void } } }
const api = window.api;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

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
const applyMini = (on: boolean) => {
  document.body.classList.toggle('mini', on);
  $('b-mini').title = on ? 'Volver a la vista completa (Ctrl+Shift+M)' : 'Modo mini (Ctrl+Shift+M)';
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
void api.invoke('settings:get').then((s: Settings) => { applyTint(s.glassOpacity ?? 30); applyLowPower(!!s.lowPower); });
api.on('settings', (s: Settings) => { applyTint(s.glassOpacity ?? 30); applyLowPower(!!s.lowPower); });

// ---------- Estado de los motores ----------
function renderEngine(s: EngineStatus) {
  const row = (ok: boolean, t: string) => `<div class="${ok ? 'ok' : 'bad'}">${t}</div>`;
  const whisperOk = s.whisperBinary && s.whisperModel;
  $('engine').innerHTML =
    row(whisperOk, `Whisper${s.whisperBackend ? `<small>${s.whisperBackend}</small>` : ''}`) +
    row(s.ai.ok, esc(s.ai.label)) +
    (s.fallback ? row(s.fallback.ok, esc(s.fallback.label)) : '') +
    (!whisperOk ? '<div class="hint">Falta Whisper: ejecuta npm run setup</div>'
      : !s.ai.ok ? `<div class="hint">${esc(s.ai.detail || 'IA no disponible')}${s.fallback?.ok ? ' · se usará la IA local' : ''}</div>` : '');
  // estado de la clave en Ajustes (la clave nunca vuelve a la interfaz: solo se sabe si hay una guardada)
  const where = s.keySource === 'env' ? 'en el archivo .env' : 'en Ajustes (cifrada)';
  $('key-state').textContent = s.hasGeminiKey
    ? (s.ai.ok ? `✓ Clave ${where}, verificada.` : `Clave ${where}, pero: ${s.ai.detail || 'no se pudo verificar'}.`)
    : 'No hay ninguna clave (ni en Ajustes ni en el archivo .env).';
  $('key-state').className = 'key-state ' + (s.hasGeminiKey && s.ai.ok ? 'good' : 'muted');
}
async function refreshEngine() { renderEngine(await api.invoke('engine:status')); }
void refreshEngine();

// ---------- Clave de Gemini ----------
$('key-get').onclick = (e) => { e.preventDefault(); void api.invoke('ai:openKeyPage'); };
$('key-save').onclick = async () => {
  const input = $<HTMLInputElement>('gemini-key');
  const key = input.value.trim();
  if (!key) { input.focus(); return; }
  $('key-state').textContent = 'Verificando la clave…';
  input.value = ''; // no se deja la clave a la vista
  renderEngine(await api.invoke('ai:setKey', key));
};
$('key-clear').onclick = async () => { renderEngine(await api.invoke('ai:setKey', '')); };

// Muestra u oculta las opciones de Gemini según el proveedor elegido
/** Textos que dependen de dónde se procesa la IA (se dice con claridad qué sale del equipo y qué no). */
const providerTexts = (gem: boolean) => {
  $('ai-chip').textContent = gem ? 'Gemini' : 'IA local';
  $('settings-sub').textContent = gem
    ? 'La voz se transcribe en tu equipo. Para las sugerencias y los resúmenes, el texto se envía a Google Gemini.'
    : 'Todo se procesa en tu equipo: ni la voz ni el texto salen a internet.';
};
const syncProvider = () => {
  const gem = (document.querySelector('[name="llmProvider"]') as HTMLSelectElement).value === 'gemini';
  document.querySelectorAll<HTMLElement>('[data-ai="gemini"]').forEach((el) => (el.hidden = !gem));
};
// el chip y el texto reflejan lo GUARDADO (no lo que se está editando en el formulario)
void api.invoke('settings:get').then((s: Settings) => providerTexts(s.llmProvider === 'gemini'));
api.on('settings', (s: Settings) => providerTexts(s.llmProvider === 'gemini'));
(document.querySelector('[name="llmProvider"]') as HTMLSelectElement).addEventListener('change', syncProvider);

// Avisos informativos (p. ej. "se agotó la cuota de Gemini, se usa la IA local"): se ocultan solos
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

const EMPTY_SUGS = '<div class="empty"><svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/></svg><p>Cuando la otra persona hable, te sugeriré qué responder</p></div>';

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
  $('toggle-text').textContent = on ? 'Detener y guardar' : 'Iniciar reunión';
  $('eq').classList.toggle('on', on);
  if (!on) setEq(0);
  $('timer').hidden = !on;
  $('tb-live').hidden = !on;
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
      $('state').textContent = 'Iniciando motores…';
      const s: Settings = await api.invoke('settings:get');
      $('brief-line').hidden = true;
      await api.invoke('session:start', topicInput.value.trim());
      const micWarning = await capture.start({ withMic: s.micEnabled, interim: !s.lowPower, onLevel: setEq }, (source, id, final, t0, t1, pcm) => {
        const copy = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength);
        void api.invoke('audio:segment', source, id, final, t0, t1, copy);
      });
      if (micWarning) showError(micWarning);
      lines.clear();
      $('captions').innerHTML = '';
      sugKey = '';
      $('suggestions').classList.remove('stale');
      $('suggestions').innerHTML = EMPTY_SUGS;
      running = true;
      setRunningUi(true);
      $('state').textContent = 'Escuchando… los subtítulos aparecen mientras se habla.';
    } else {
      await capture.stop();
      const id: string | null = await api.invoke('session:stop');
      running = false;
      setRunningUi(false);
      $('state').textContent = 'Reunión guardada. Generando el resumen y las notas para la próxima llamada…';
      if (id) selectedId = id;
    }
  } catch (e) {
    showError(String(e instanceof Error ? e.message : e));
    await capture.stop().catch(() => {});
    await api.invoke('session:stop').catch(() => {});
    running = false;
    setRunningUi(false);
    $('state').textContent = 'Detenida.';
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
  el.className = `line ${ev.source}` + (ev.final ? '' : ' interim');
  el.innerHTML = `<span class="who">${ev.source === 'me' ? 'Tú' : 'Otra persona'}</span>${esc(ev.text)}`;
  box.scrollTop = box.scrollHeight;
});

let sugKey = '';
api.on('suggestions', (ev: SuggestionsEvent) => {
  const box = $('suggestions');
  if (ev.clear) { // el usuario respondió: las sugerencias ya no aplican
    sugKey = '';
    box.classList.remove('stale');
    box.innerHTML = '<div class="empty"><p>Listo. Esperando a la otra persona…</p></div>';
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
      b.innerHTML = `<span class="n">${i + 1}</span><span>${esc(t)}</span><span class="copy">COPIAR</span>`;
      b.onclick = () => { void api.invoke('clipboard:copy', t); b.classList.add('copied'); b.querySelector('.copy')!.textContent = '¡COPIADO!'; };
      box.appendChild(b);
    });
    return;
  }
  // Se está generando una tanda nueva: lo que hay en pantalla se atenúa pero NO se borra
  if (ev.pending) {
    if (box.querySelector('.sug-item')) box.classList.add('stale');
    else box.innerHTML = '<div class="thinking"><span>Pensando…</span></div>';
  } else if (ev.done) box.classList.remove('stale');
});

api.on('error', (m: string) => showError(m));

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
  const tema = b.match(/TEMA\s*:\s*(.+)/i)?.[1]?.trim() ?? b.split('\n')[0];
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
  box.innerHTML = list.length ? '' : '<div class="empty"><p>Aún no hay reuniones guardadas</p></div>';
  list.forEach((m) => {
    const d = document.createElement('div');
    d.className = 'item' + (m.id === selectedId ? ' sel' : '');
    const badge = summarizing.has(m.id) ? '<span class="badge busy">resumiendo…</span>' : m.summary ? '<span class="badge">resumen</span>' : '';
    d.innerHTML = `${esc(m.title)}${badge}<small>${new Date(m.startedAt).toLocaleString()}</small>`;
    d.onclick = () => { selectedId = m.id; void loadMeetings(); };
    box.appendChild(d);
  });
  if (selectedId) void showMeeting(selectedId);
}

async function showMeeting(id: string) {
  const m: Meeting | null = await api.invoke('meetings:get', id);
  const box = $('meeting-detail');
  if (!m) { box.innerHTML = '<div class="empty"><p>Selecciona una reunión</p></div>'; return; }
  const t = (ms: number) => new Date(ms).toISOString().substring(14, 19);
  const busy = summarizing.has(id);
  // Reuniones anteriores con las que se relacionó (memoria entre sesiones)
  const all: Omit<Meeting, 'segments'>[] = m.relatedIds?.length ? await api.invoke('meetings:list') : [];
  const related = (m.relatedIds ?? []).map((rid) => all.find((x) => x.id === rid)).filter(Boolean) as Omit<Meeting, 'segments'>[];
  const f = m.followup;
  const memo = f && (f.nextCall.length || f.pending.length || f.lessons.length) ? `
    <div class="memo">
      <h3>🧠 Memoria para la próxima llamada</h3>
      ${f.nextCall.length ? `<b>Preparar / retomar</b><ul>${f.nextCall.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${f.pending.length ? `<b>Pendiente</b><ul>${f.pending.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${f.lessons.length ? `<b>Para mejorar</b><ul>${f.lessons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="muted small">Se usará como contexto en las próximas reuniones del mismo tema.</p>
    </div>` : '';
  box.innerHTML = `
    <h2>${esc(m.title)}</h2>
    ${m.topic ? `<p class="muted small">Tema: ${esc(m.topic)}</p>` : ''}
    <div class="detail-actions">
      <button class="ghost" id="d-sum" ${busy ? 'disabled' : ''}>${busy ? 'Generando resumen…' : `✨ ${m.summary ? 'Regenerar' : 'Generar'} resumen`}</button>
      <button class="ghost" id="d-copy">Copiar transcripción</button>
      ${m.summary ? '<button class="ghost" id="d-copy-sum">Copiar resumen</button>' : ''}
      <button class="ghost danger" id="d-del">Eliminar</button>
    </div>
    ${related.length ? `<p class="related muted small">🔗 Continúa: ${related.map((r) => esc(r.topic || r.title)).join(' · ')}</p>` : ''}
    ${m.summary ? `<div class="summary">${md(m.summary)}</div>` : ''}
    ${memo}
    <h3 class="tr-title">Transcripción</h3>
    <div class="captions">${m.segments.map((s) => `<div class="line ${s.source}"><span class="who">${s.source === 'me' ? 'Tú' : 'Otra persona'}<span class="ts">${t(s.t)}</span></span>${esc(s.text)}</div>`).join('') || '<div class="empty"><p>Sin transcripción.</p></div>'}</div>`;
  const sum = $<HTMLButtonElement>('d-sum');
  sum.onclick = async () => {
    sum.disabled = true; sum.textContent = 'Generando resumen…';
    try { await api.invoke('meetings:summarize', id); } catch (e) { showError(String(e instanceof Error ? e.message : e)); }
    void loadMeetings();
  };
  $('d-copy').onclick = () =>
    void api.invoke('clipboard:copy', m.segments.map((s) => `[${t(s.t)}] ${s.source === 'me' ? 'Yo' : 'Otro'}: ${s.text}`).join('\n'));
  if (m.summary) $('d-copy-sum').onclick = () => void api.invoke('clipboard:copy', m.summary!);
  $('d-del').onclick = async () => {
    if (!confirm('¿Eliminar esta reunión y su transcripción? No se puede deshacer.')) return;
    await api.invoke('meetings:delete', id); selectedId = null; void loadMeetings();
    box.innerHTML = '<div class="empty"><p>Selecciona una reunión</p></div>';
  };
}

// El resumen automático termina en segundo plano: se avisa y se refresca la lista
api.on('summary-status', (e: { id: string; busy: boolean }) => {
  if (e.busy) summarizing.add(e.id); else summarizing.delete(e.id);
  if (!e.busy && !running) $('state').textContent = 'Resumen listo, con notas para la próxima llamada (pestaña Reuniones).';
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
  syncProvider();
}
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
  await api.invoke('settings:set', next);
  $('saved').textContent = 'Guardado ✓';
  setTimeout(() => ($('saved').textContent = ''), 2000);
  void refreshEngine();
});
void loadSettings();
