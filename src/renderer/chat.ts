// Conversación tipo chat para Entrevista, Estudio, Enseñar y Coach: un hilo de mensajes, botones de acción rápida y una caja
// para escribir. Cada mensaje del asistente se pinta con una función: al cambiar de idioma se vuelve a pintar entero (y, si su
// contenido sale del proceso principal en un idioma, primero se pide de nuevo). Lo que escribe el usuario nunca se traduce.
import { T } from '../i18n';
import { analyzeVoice, Recorder, type VoiceReport } from './voice';

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export interface BotMsg {
  el: HTMLElement;
  /** Vuelve a pintar el mensaje con su estado actual (se llama sola al crearlo y al cambiar de idioma). */
  update(): void;
  remove(): void;
}
interface Entry { kind: 'bot' | 'me'; el: HTMLElement; render?: () => string; wire?: (el: HTMLElement) => void; refresh?: () => Promise<void> }

export interface Mode {
  placeholder: () => string;
  /** Sin `send`, la caja queda desactivada y el texto de ayuda explica por qué. */
  send?: (text: string) => void | Promise<void>;
  /** Pista bajo la caja (atajos, recuento de palabras…). */
  note?: (text: string) => string;
  /** Teclas propias antes del envío; devuelve true si ya se encargó. */
  key?: (e: KeyboardEvent, text: string) => boolean;
  /** Respuesta por voz: idioma para transcribir y qué hacer con el texto y el análisis del tono. Sin esto, el texto va a la caja. */
  voice?: { lang: () => string; onResult: (text: string, report: VoiceReport) => void | Promise<void> };
}
export interface Chip { label: () => string; run: () => void; primary?: boolean; hidden?: () => boolean }

const SEND_ICON = '<svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';
const MIC_ICON = '<svg viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';
const MAX_VOICE_S = 180;
const BOT_ICON = '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';

export class Chat {
  private entries: Entry[] = [];
  private mode: Mode | null = null;
  private chips: Chip[] = [];
  readonly thread: HTMLElement;
  readonly input: HTMLTextAreaElement;
  private sendBtn: HTMLButtonElement;
  private micBtn: HTMLButtonElement;
  private noteEl: HTMLElement;
  private chipsEl: HTMLElement;
  private sending = false;
  private rec: Recorder | null = null;
  private recTimer = 0;
  private voiceBusy = false;

  constructor(root: HTMLElement, private fallback: () => Mode) {
    this.thread = root.querySelector<HTMLElement>('.thread')!;
    const box = root.querySelector<HTMLElement>('.composer')!;
    box.innerHTML = `<div class="chips"></div>
      <div class="composer-box"><textarea rows="1" spellcheck="true"></textarea><button type="button" class="mic">${MIC_ICON}</button><button type="button" class="send">${SEND_ICON}</button></div>
      <p class="composer-note"></p>`;
    this.chipsEl = box.querySelector('.chips')!;
    this.input = box.querySelector('textarea')!;
    this.sendBtn = box.querySelector('.send')!;
    this.micBtn = box.querySelector('.mic')!;
    this.micBtn.onclick = () => void (this.rec ? this.stopVoice() : this.startVoice());
    this.noteEl = box.querySelector('.composer-note')!;
    this.input.addEventListener('input', () => { this.grow(); this.paintNote(); });
    this.input.addEventListener('keydown', (e) => {
      if (this.mode?.key?.(e, this.input.value)) return;
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void this.submit(); }
    });
    this.sendBtn.onclick = () => void this.submit();
    this.setMode(null);
  }

  // ---------- Mensajes ----------
  /** Mensaje del asistente. `refresh` vuelve a pedir sus datos en el idioma nuevo antes de repintarlo. */
  bot(render: () => string, wire?: (el: HTMLElement) => void, refresh?: () => Promise<void>): BotMsg {
    const el = document.createElement('div');
    el.className = 'msg bot';
    const entry: Entry = { kind: 'bot', el, render, wire, refresh };
    const t = this.thread;
    const follow = t.scrollHeight - t.scrollTop - t.clientHeight < 600;   // no te saca de lo que lees más arriba
    this.entries.push(entry);
    t.append(el);
    const msg: BotMsg = {
      el,
      update: () => this.paint(entry),
      remove: () => { el.remove(); this.entries = this.entries.filter((x) => x !== entry); },
    };
    this.paint(entry);
    // Se baja hasta el PRINCIPIO del mensaje nuevo (una evaluación o un plan largos se leen desde arriba)
    if (follow) requestAnimationFrame(() => t.scrollTo({ top: Math.max(0, el.offsetTop - 16), behavior: 'smooth' }));
    return msg;
  }

  /** Lo que escribió (o dijo) el usuario: se muestra tal cual, nunca se traduce. */
  me(text: string, spoken = false) {
    const el = document.createElement('div');
    el.className = 'msg me';
    el.innerHTML = `<div class="bubble">${spoken ? '<span class="spoken">🎙️</span>' : ''}${esc(text)}</div>`;
    this.entries.push({ kind: 'me', el });
    this.thread.append(el);
    this.scroll(true);
  }

  /** Aviso breve de error como mensaje del asistente. */
  error(text: string) { this.bot(() => `<p class="error">${esc(text)}</p>`); }

  private paint(e: Entry) {
    if (!e.render) return;
    e.el.innerHTML = `<div class="avatar">${BOT_ICON}</div><div class="content">${e.render()}</div>`;
    e.wire?.(e.el);
  }

  clear() { this.entries = []; this.thread.innerHTML = ''; if (this.rec) void this.rec.stop().then(() => { this.rec = null; clearInterval(this.recTimer); this.setMode(null); }); }
  get empty() { return this.entries.length === 0; }

  /** Baja hasta el final; si `force` es falso, solo cuando ya estabas cerca del final (no te saca de lo que estás leyendo). */
  scroll(force = false) {
    const t = this.thread;
    const near = t.scrollHeight - t.scrollTop - t.clientHeight < 240;
    if (force || near) requestAnimationFrame(() => t.scrollTo({ top: t.scrollHeight, behavior: 'smooth' }));
  }

  // ---------- Caja de escritura ----------
  /** Qué hace la caja ahora (null: lo normal de la pestaña). */
  setMode(m: Mode | null, prefill?: string) {
    this.mode = m;
    const cur = m ?? this.fallback();
    this.input.placeholder = cur.placeholder();
    const off = !cur.send && !cur.key;               // sin envío ni teclas propias, no hay nada que escribir
    this.input.disabled = off;
    this.sendBtn.disabled = !cur.send;
    this.sendBtn.title = T('Send (Enter)');
    this.micBtn.hidden = !cur.send && !cur.voice;    // la voz solo donde se puede responder
    this.micBtn.title = this.rec ? T('Stop recording') : cur.voice ? T('Answer by voice: I will also check your tone') : T('Dictate by voice');
    if (prefill !== undefined) this.input.value = prefill;
    if (off) this.input.value = '';
    this.grow();
    this.paintNote();
  }
  focus() { if (!this.input.disabled) this.input.focus({ preventScroll: true }); }

  /** ¿Se está grabando ahora? (la entrevista simulada para la grabación cuando se acaba el tiempo) */
  get recording() { return !!this.rec; }
  /** Para la grabación en curso: lo grabado se transcribe y se entrega como siempre. */
  stopRecording() { return this.stopVoice(); }

  // ---------- Voz: grabar, transcribir en el equipo y analizar el tono ----------
  private async startVoice() {
    if (this.voiceBusy) return;
    this.rec = new Recorder();
    const box = this.input.closest('.composer-box') as HTMLElement;
    try {
      await this.rec.start((lv) => box.style.setProperty('--lv', String(lv)), MAX_VOICE_S, () => void this.stopVoice());
    } catch (e) {
      this.rec = null;
      const denied = (e as Error).name === 'NotAllowedError';
      this.error(denied ? T('Windows is blocking the microphone for this app: allow it in Settings › Privacy & security › Microphone (desktop apps), then try again.') : T('Could not use the microphone ({msg}).', { msg: (e as Error).message }));
      return;
    }
    void window.api.invoke('prep:voice:warm').catch(() => {});   // el motor se carga mientras hablas
    box.classList.add('recording');
    this.micBtn.innerHTML = STOP_ICON;
    this.micBtn.title = T('Stop recording');
    const tick = () => {
      const s = Math.floor(this.rec?.seconds ?? 0);
      this.noteEl.textContent = T('🎙️ Recording {t} · speak naturally and press ■ when you finish', { t: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` });
    };
    tick();
    this.recTimer = window.setInterval(tick, 500);
  }

  private async stopVoice() {
    const rec = this.rec;
    if (!rec) return;
    this.rec = null;
    clearInterval(this.recTimer);
    const box = this.input.closest('.composer-box') as HTMLElement;
    box.classList.remove('recording');
    this.micBtn.innerHTML = MIC_ICON;
    const pcm = await rec.stop();
    const cur = this.mode ?? this.fallback();
    this.voiceBusy = true;
    this.micBtn.disabled = true;
    this.noteEl.textContent = T('✍️ Turning your voice into text (on this PC)…');
    try {
      // La primera vez el modelo aún se está cargando: se avisa para que no parezca que se colgó
      if (!(await window.api.invoke('prep:voice:ready').catch(() => true))) this.noteEl.textContent = T('⏳ Preparing the speech engine (only the first time, a few seconds), then I will turn your voice into text…');
      const text = String(await window.api.invoke('prep:voice:transcribe', { pcm, lang: cur.voice?.lang() ?? 'auto' }) ?? '').trim();
      if (!text) { this.error(T('I could not hear any words. Check that the microphone is on and speak a little closer.')); return; }
      if (cur.voice) await cur.voice.onResult(text, analyzeVoice(pcm, text, cur.voice.lang()));
      else { this.input.value = (this.input.value.trim() ? this.input.value.trim() + ' ' : '') + text; this.grow(); this.focus(); }
    } catch (e) {
      this.error(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      this.voiceBusy = false;
      this.micBtn.disabled = false;
      this.paintNote();
    }
  }

  private paintNote() {
    if (this.rec || this.voiceBusy) return;           // mientras se graba, la nota muestra el tiempo
    const cur = this.mode ?? this.fallback();
    const custom = cur.note?.(this.input.value);
    this.noteEl.textContent = custom ?? (cur.send ? T('Enter to send · Shift+Enter for a new line') : '');
  }

  /** La caja crece con el texto hasta 220 px. Con la pestaña oculta no hay medidas: se deja la altura de una línea. */
  grow() {
    const el = this.input;
    el.style.height = '';
    if (!el.offsetParent || !el.value) { el.style.overflowY = 'hidden'; return; }
    const h = el.scrollHeight;
    el.style.height = Math.min(h, 220) + 'px';
    el.style.overflowY = h > 220 ? 'auto' : 'hidden';
  }

  private async submit() {
    const cur = this.mode ?? this.fallback();
    const text = this.input.value.trim();
    if (!cur.send || !text || this.sending) return;
    this.sending = true;
    this.input.value = '';
    this.grow();
    try { await cur.send(text); } finally { this.sending = false; this.paintNote(); }
  }

  // ---------- Acciones rápidas ----------
  setChips(chips: Chip[]) { this.chips = chips; this.paintChips(); }
  paintChips() {
    const shown = this.chips.filter((c) => !c.hidden?.());
    this.chipsEl.innerHTML = shown.map((c, i) => `<button type="button" class="chip-btn${c.primary ? ' primary' : ''}" data-i="${i}">${esc(c.label())}</button>`).join('');
    this.chipsEl.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) => (b.onclick = () => shown[Number(b.dataset.i)].run()));
  }

  // ---------- Idioma ----------
  /** Repinta todo en el idioma actual: primero pide de nuevo lo que viene del proceso principal, luego pinta. */
  async relang() {
    await Promise.allSettled(this.entries.map((e) => e.refresh?.() ?? Promise.resolve()));
    for (const e of this.entries) this.paint(e);
    this.setMode(this.mode, this.input.disabled ? undefined : this.input.value);
    this.paintChips();
  }
}
