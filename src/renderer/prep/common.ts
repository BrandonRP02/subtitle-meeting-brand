// Piezas comunes de Entrevista, Estudio, Enseñar y Coach: ayudas de HTML, puntos y niveles, imágenes sencillas, panel lateral, documentos, sesiones y la ayuda de cada punto de la evaluación.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../../shared';
import { getLang, T, translateRendered } from '../../i18n';
import { Chat, esc, type BotMsg, type Mode } from '../chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from '../guide';
import type { VoiceReport } from '../voice';
import { subject } from './study';

export const api = window.api;
export const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
export const errMsg = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
export const tags = (items: string[], cls = '') => (items.length ? `<div class="tags">${items.map((x) => `<span class="tag ${cls}">${esc(x)}</span>`).join('')}</div>` : '');
export const bullets = (items: string[]) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
export const p = (s: string) => `<p>${esc(s)}</p>`;
export const btn = (act: string, label: string, primary = false, extra = '') => `<button type="button" class="${primary ? 'cta small' : 'ghost'}" data-act="${act}"${extra}>${esc(label)}</button>`;
export const sel = (id: string) => document.getElementById(id) as HTMLSelectElement;
export const words = (s: string) => (s.match(/[\p{L}\p{N}']+/gu) ?? []).length;
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** Conecta los botones `data-act` de un mensaje con sus acciones. */
export const on = (el: HTMLElement, acts: Record<string, (b: HTMLButtonElement) => void>) =>
  el.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { const f = acts[b.dataset.act!]; if (f) b.onclick = () => f(b); });

export const levelName = (l: number) => (l === 1 ? T('Basic') : l === 2 ? T('Intermediate') : T('Advanced'));
export const catName = (c: string) => ({
  intro: T('About you'), behavioral: T('Behavioral (STAR)'), situational: T('Situational'), thinking: T('Problem solving'),
  closing: T('Closing'), meeting: T('Work meetings'), docs: T('From my CV and job posting'), custom: T('My own question banks'),
} as Record<string, string>)[c] ?? c;
export const kindName = (k: string) => (k === 'cv' ? T('CV') : k === 'job' ? T('Job posting') : k === 'iq' ? T('Question bank') : k === 'qa' ? T('Q&A') : k === 'assignment' ? T('Assignment') : T('Notes'));
export const days = (n: number) => (n === 1 ? T('1 day') : T('{n} days', { n }));

// ---------- Resaltado de las palabras buscadas (misma raíz de 5 letras que usa la búsqueda) ----------
export const normW = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const stemW = (w: string) => { const n = normW(w); return n.length > 5 ? n.slice(0, 5) : n; };
export function highlight(text: string, stems: string[]): string {
  const set = new Set(stems);
  let out = '', last = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    out += esc(text.slice(last, m.index)) + (set.has(stemW(m[0])) ? `<mark>${esc(m[0])}</mark>` : esc(m[0]));
    last = (m.index ?? 0) + m[0].length;
  }
  return out + esc(text.slice(last));
}

// «¿Cómo te fue?»: cada botón dice, con palabras sencillas, cuándo volverás a ver esa pregunta o tarjeta
export const gradeName = (g: number) => (g === 0 ? T('Again') : g === 1 ? T('Hard') : g === 2 ? T('Good') : T('Easy'));
export const gradeWhen = (g: number) => (g === 0 ? T('back in minutes') : g === 1 ? T('back soon') : g === 2 ? T('back in a few days') : T('back much later'));
export const gradeBtns = (suggested: number | undefined, numbered: boolean) => `<div class="grades">${[0, 1, 2, 3].map((g) => `<button class="ghost g${g}${g === suggested ? ' sug' : ''}" data-g="${g}" type="button"><b>${numbered ? `${g + 1} · ` : ''}${esc(gradeName(g))}</b><small>${esc(gradeWhen(g))}</small></button>`).join('')}</div>`;
export const gradedLine = (g: number) => `<p class="muted small">${esc(T('Rated: {g} · {when}', { g: gradeName(g), when: gradeWhen(g) }))}</p>`;
export const scoreBar = (n: number, max: number, unit = '') => {
  const pct = Math.round((100 * n) / Math.max(1, max));
  return `<div class="score ${pct >= 75 ? 'good' : pct >= 50 ? 'mid' : 'low'}"><div class="score-num">${n}<small>${unit || ` / ${max}`}</small></div><div class="meter"><i style="width:${pct}%"></i></div></div>`;
};
export const covHtml = (c: Coverage) => (c.words < 3 ? p(T('Write a little more so there is something to compare.')) : `${scoreBar(c.pct, 100, '%')}
  <p class="muted small">${esc(T('of the ideas are in your draft ({n} words).', { n: c.words }))}</p>
  ${c.miss.length ? `<div class="box"><h4>${esc(T('Missing from your draft'))}</h4>${tags(c.miss, 'bad')}</div>` : ''}
  ${c.hit.length ? `<div class="box"><h4>${esc(T('Already covered'))}</h4>${tags(c.hit, 'ok')}</div>` : ''}`);

/** Los pasos de una buena respuesta según el tipo de pregunta. */
export function howToAnswer(q: Question): string {
  const steps = q.star ? [T('Situation: where and when'), T('Task: what you had to achieve'), T('Action: what you did, with «I»'), T('Result: the outcome, with numbers')]
    : q.cat === 'intro' ? [T('Present: who you are and what you do now'), T('Past: one or two achievements that fit the role'), T('Future: why this job is your next step')]
    : q.cat === 'situational' || q.cat === 'thinking' ? [T('Clarify: what is the goal and what do you know?'), T('Plan: say your steps in order'), T('Check: how you would know it worked, and the main risk')]
    : q.cat === 'closing' ? [T('Show interest: ask about the team and its challenges'), T('Ask about the next steps of the process'), T('Thank them and repeat why you fit')]
    : q.cat === 'meeting' ? [T('Say your main point first'), T('Give one reason or fact'), T('End with the next step: who does what, and by when')]
    : [];
  return steps.length ? `<ol class="howto-steps">${steps.map((x) => { const i = x.indexOf(': '); return `<li><span>${i > 0 ? `<b>${esc(x.slice(0, i))}</b>: ${esc(x.slice(i + 2))}` : esc(x)}</span></li>`; }).join('')}</ol>` : '';
}

/** Evita pulsar dos veces mientras llega la respuesta. */
export async function busy<R>(b: HTMLButtonElement | null, fn: () => Promise<R>): Promise<R | undefined> {
  if (b) b.disabled = true;
  try { return await fn(); } finally { if (b) b.disabled = false; }
}

/** Marca los [huecos] de una plantilla o de un ejemplo para que se vean de un vistazo. */
export const markBlanks = (s: string) => esc(s).replace(/\[[^\]]+\]/g, (m) => `<mark>${m}</mark>`);

// ═══════════════════════════ IMÁGENES SENCILLAS: esquemas, anillos, barras y líneas de tiempo ═══════════════════════════
/**
 * El esquema de una buena respuesta, como una fila de tarjetas con icono, nombre y un ejemplo corto. Con `marks`, cada parte se
 * pinta en verde (la tienes) o en rojo (falta), para ver de un vistazo qué le falta a tu respuesta.
 */
export function flowHtml(q: Question, marks?: boolean[], compact = false) {
  const steps = builderSteps(kindOf(q));
  return `<div class="flow${compact ? ' compact' : ''}">${steps.map((s, i) => {
    const m = marks?.[i];
    return `${i ? '<span class="flow-arrow">→</span>' : ''}<div class="flow-step${m === true ? ' ok' : m === false ? ' bad' : ''}">
      <span class="flow-ic">${s.icon}</span><b>${esc(s.name)}${m === true ? ' ✓' : m === false ? ' ✗' : ''}</b>
      ${compact ? '' : `<small>${esc(s.example.replace(/^(E\.g\.|Ej\.:)\s*/, ''))}</small>`}</div>`;
  }).join('')}</div>`;
}
/** Anillo con la nota (0-100). */
export const ringHtml = (score: number, label: string) => {
  const cls = score >= 75 ? 'good' : score >= 50 ? 'mid' : 'low';
  return `<div class="ring ${cls}" style="--p:${Math.max(0, Math.min(100, score))}"><div><b>${score}</b><small>${esc(label)}</small></div></div>`;
};
/** Barras horizontales: cuánto sacaste de cada criterio. */
export const barsHtml = (rows: { label: string; v: number; max: number }[]) => `<div class="cbars">${rows.map((r) => {
  const pct = Math.round((100 * r.v) / Math.max(1, r.max));
  return `<div class="cbar ${pct >= 75 ? 'good' : pct >= 50 ? 'mid' : 'low'}"><span>${esc(r.label)}</span><div class="meter"><i style="width:${pct}%"></i></div><small>${r.v}/${r.max}</small></div>`;
}).join('')}</div>`;
/** Línea de tiempo: cada tramo ocupa lo que dura (plan de clase, agenda). */
export const timelineHtml = (items: { label: string; min: number }[]) => {
  const total = items.reduce((a, x) => a + x.min, 0) || 1;
  let at = 0;
  return `<div class="timeline">${items.map((x, i) => { const s = at; at += x.min; return `<div class="tl-seg c${i % 6}" style="flex:${Math.max(x.min, total * 0.06)}" title="${esc(x.label)} · ${s}–${at} min"><b>${esc(x.label)}</b><small>${x.min} min</small></div>`; }).join('')}</div>`;
};

// ---------- Tu voz y tu tono (al responder por voz) ----------
/** Un medidor con la zona buena en verde y un punto donde estás tú. */
export const gauge = (value: number, lo: number, hi: number, min: number, max: number) => {
  const pos = (v: number) => Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));
  return `<div class="gauge"><span class="zone" style="left:${pos(lo)}%;width:${pos(hi) - pos(lo)}%"></span><span class="dot" style="left:${pos(value)}%"></span></div>`;
};
export function voiceHtml(v: VoiceReport) {
  const lvl = (n: number) => (n >= 75 ? 'good' : n >= 50 ? 'mid' : 'low');
  const rows = [
    { k: 'pace', icon: '⏱️', name: T('Pace'), value: T('{n} words per minute (comfortable: {a}–{b})', { n: v.wpm, a: v.paceLo, b: v.paceHi }), g: gauge(v.wpm, v.paceLo, v.paceHi, 40, 260),
      tip: v.wpm < v.paceLo ? T('A little slow: it can sound unsure. Try to keep going between ideas and leave the pauses for after the key points.')
        : v.wpm > v.paceHi ? T('Fast: the interviewer may lose details. Slow down a little and pause for a second after each key idea.')
        : T('A clear, comfortable pace: easy to follow and confident.') },
    { k: 'pauses', icon: '⏸️', name: T('Pauses'), value: T('{n} pauses · longest {s} s', { n: v.pauses, s: v.longest }), g: gauge(v.longPauses, 0, 1, 0, 5),
      tip: v.longPauses > 1 ? T('Some long silences ({n}). It is fine to think, but say «let me think for a second» so the silence does not look like a blank.', { n: v.longPauses })
        : v.pauses < 2 && v.active > 30 ? T('Almost no pauses: a short pause after each idea helps the listener and makes you sound calmer.')
        : T('Good use of pauses: they give the listener time and make you sound in control.') },
    { k: 'intonation', icon: '🎵', name: T('Intonation'), value: v.pitchHz ? T('{n} semitones of variation', { n: v.pitchVar }) : T('not enough voice to measure'), g: gauge(v.pitchVar, 1.5, 6, 0, 10),
      tip: !v.pitchHz ? T('Speak a little longer and closer to the microphone to measure your intonation.')
        : v.pitchVar < 1.5 ? T('Quite flat (monotone): it can sound bored or tired. Lift your voice on the words that matter, like the result and the numbers.')
        : v.pitchVar > 6 ? T('Very changing: it can sound nervous. Keep a steady tone and stress only the key words.')
        : T('Lively, natural intonation: you sound interested and engaged.') },
    { k: 'volume', icon: '🔊', name: T('Volume'), value: T('{n} dB · varies {s} dB', { n: v.loudDb, s: v.loudVar }), g: gauge(v.loudDb, -38, -8, -60, 0),
      tip: v.loudDb < -38 ? T('Quite quiet: it can sound shy. Sit up, get closer to the microphone and project your voice a bit more.')
        : v.loudVar > 7 ? T('Your volume goes up and down a lot: keep it steady to the end of each sentence, without swallowing the last words.')
        : T('Steady, clear volume: you sound sure of what you say.') },
    { k: 'fillers', icon: '🧹', name: T('Fillers'), value: T('{n} per 100 words', { n: v.fillers }), g: gauge(v.fillers, 0, 3, 0, 10),
      tip: v.fillers > 3 ? T('Many fillers ({list}). Replace them with a short silent pause: it sounds much more confident.', { list: v.fillerList.join(', ') })
        : T('Few fillers: your speech sounds clean and prepared.') },
  ];
  const overall = v.score >= 75 ? T('Your voice sounds confident and easy to follow. Keep this tone in the real interview.')
    : v.score >= 50 ? T('Your voice works, but a couple of details make you sound less sure than your words. Look at the tips below and try again out loud.')
    : T('Your delivery is holding your answer back. Practice it out loud two or three times: pace, pauses and tone improve fast with repetition.');
  return `<div class="voice-card">
    <div class="voice-top">${ringHtml(v.score, T('voice'))}<div><h4>${esc(T('🎙️ Your voice and tone'))}</h4><p>${esc(overall)}</p>
      <p class="muted small">${esc(T('{s} s recorded · {w} words · analysed on this PC, without AI. It measures how you sound, not what you say.', { s: v.seconds, w: v.words }))}</p></div></div>
    ${rows.map((r) => `<div class="vrow ${lvl(v.parts[r.k as keyof VoiceReport['parts']])}"><span class="vic">${r.icon}</span><div class="vbody"><div class="vhead"><b>${esc(r.name)}</b><small>${esc(r.value)}</small></div>${r.g}<p>${esc(r.tip)}</p></div></div>`).join('')}
  </div>`;
}

// ═══════════════════════════ EXPERIENCIA, NIVELES Y CELEBRACIONES ═══════════════════════════
// Practicar suma puntos (responder, repasar tarjetas, acertar en el cuestionario, ensayar una clase…). Se guardan en este equipo.
// Se guardan junto al resto del progreso (prep.json). Los de versiones anteriores (en el almacenamiento de la ventana) se pasan una vez.
export let xp = 0;
export async function loadXp() {
  try {
    let old = 0;
    try { old = Math.max(0, Math.floor(Number(localStorage.getItem('prep:xp')) || 0)); } catch { /* sin almacenamiento */ }
    xp = old ? await api.invoke('prep:xp:add', old) : await api.invoke('prep:xp:get');
    if (old) try { localStorage.removeItem('prep:xp'); } catch { /* sin almacenamiento */ }
  } catch { /* se queda en 0 */ }
  renderXp();
}
export function renderXp() {
  const box = document.getElementById('xp');
  if (!box) return;
  const l = levelOf(xp);
  const pct = Math.round((100 * (xp - l.from)) / (l.to - l.from));
  box.innerHTML = `<div class="xp-top"><b>${esc(T('Level {n}', { n: l.level }))}</b><span>${esc(T('{a} / {b} XP', { a: xp, b: l.to }))}</span></div><div class="xp-bar"><i style="width:${pct}%"></i></div>`;
  box.title = T('Experience points: you earn them by practicing in Interview, Study, Teach and Coach.');
}
export function toast(text: string, big = false) {
  const el = document.createElement('div');
  el.className = 'xp-toast' + (big ? ' big' : '');
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), big ? 2600 : 1700);
}
/** Confeti breve (no en el modo ahorro). */
export function celebrate() {
  if (document.body.classList.contains('lowpower')) return;
  const colors = ['#4d8dff', '#3ecf8e', '#f0b429', '#f06a6a', '#b9a8fb', '#5ed3c1'];
  const box = document.createElement('div');
  box.className = 'confetti';
  for (let i = 0; i < 36; i++) {
    const s = document.createElement('i');
    s.style.left = `${Math.random() * 100}%`;
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = `${Math.random() * 0.35}s`;
    s.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 160)}px`);
    s.style.setProperty('--rot', `${Math.round(Math.random() * 720)}deg`);
    box.append(s);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 2200);
}
export function gainXp(n: number) {
  if (n <= 0) return;
  const before = levelOf(xp).level;
  xp += n;
  void api.invoke('prep:xp:add', n).then((v: number) => { if (Number.isFinite(v)) { xp = v; renderXp(); } }).catch(() => {});
  renderXp();
  const now = levelOf(xp).level;
  if (now > before) { toast(T('🎉 Level up! You reached level {n}', { n: now }), true); celebrate(); }
  else toast(T('+{n} XP', { n }));
}

// ---------- Panel lateral: se abre y se cierra con el botón de la cabecera (se recuerda por pestaña) ----------
export const narrow = () => window.innerWidth < 1000;
export function setPanel(tab: HTMLElement, open: boolean, remember = true) {
  tab.classList.toggle('panel-open', open);
  tab.querySelector('.panel-toggle')?.classList.toggle('on', open);
  if (remember && !narrow()) try { localStorage.setItem('panel:' + tab.id, open ? '1' : '0'); } catch { /* sin almacenamiento */ }
}
export function initPanels() {
  document.querySelectorAll<HTMLElement>('.chat-tab').forEach((tab) => {
    let open = true;
    try { open = localStorage.getItem('panel:' + tab.id) !== '0'; } catch { /* sin almacenamiento */ }
    setPanel(tab, open && !narrow(), false);
    tab.querySelector<HTMLButtonElement>('.panel-toggle')!.onclick = () => setPanel(tab, !tab.classList.contains('panel-open'));
    // En ventanas estrechas el panel flota sobre el chat: se cierra al volver a la conversación
    tab.querySelector('.chat-main')!.addEventListener('pointerdown', () => { if (narrow() && tab.classList.contains('panel-open')) setPanel(tab, false, false); });
  });
}
/** Abre el panel de la pestaña y deja el cursor en un campo (p. ej. el texto de los apuntes). */
export function openPanel(tabId: string, focusId?: string) {
  const tab = $(tabId);
  setPanel(tab, true);
  if (!focusId) return;
  // Solo se desplaza el panel (scrollIntoView movería también la ventana y dejaba la interfaz corrida)
  const f = $(focusId), panel = f.closest<HTMLElement>('.panel');
  if (panel) panel.scrollTo({ top: Math.max(0, f.offsetTop - 80), behavior: 'smooth' });
  f.focus({ preventScroll: true });
}

// ---------- Documentos: formulario del panel (pegar, importar o arrastrar archivos) ----------
export function bindDocForm(f: { tab: PrepTab; kind: string; title: string; subject?: string; text: string; add: string; imp: string; msg: string }, after: (added: DocMeta[]) => void | Promise<void>) {
  const msg = $(f.msg);
  const say = (m: string, good = false) => { msg.textContent = m; msg.className = 'key-state ' + (good ? 'good' : 'muted'); };
  const kindVal = () => ($(f.kind) as HTMLInputElement).value;
  const subjectVal = () => (f.subject ? $<HTMLInputElement>(f.subject).value : '');
  $<HTMLButtonElement>(f.add).onclick = async (ev) => {
    const text = $<HTMLTextAreaElement>(f.text).value;
    if (!text.trim()) { $(f.text).focus({ preventScroll: true }); return; }
    try {
      const d = await busy(ev.currentTarget as HTMLButtonElement, () => api.invoke('prep:docs:add', { kind: kindVal(), title: $<HTMLInputElement>(f.title).value, subject: subjectVal(), text, tab: f.tab }) as Promise<DocMeta>);
      $<HTMLTextAreaElement>(f.text).value = ''; $<HTMLInputElement>(f.title).value = '';
      say(T('Added ✓'), true);
      await after(d ? [d] : []);
    } catch (e) { say(errMsg(e)); }
  };
  const report = async (r: { added: DocMeta[]; errors: string[] }) => {
    say(r.errors.length ? r.errors.join(' · ') : r.added.length ? T('{n} file(s) added ✓', { n: r.added.length }) : '', !r.errors.length && r.added.length > 0);
    if (r.added.length) await after(r.added);
  };
  $<HTMLButtonElement>(f.imp).onclick = async (ev) => {
    try {
      const r = await busy(ev.currentTarget as HTMLButtonElement, () => api.invoke('prep:docs:import', kindVal(), subjectVal(), f.tab) as Promise<{ added: DocMeta[]; errors: string[] }>);
      if (r) await report(r);
    } catch (e) { say(errMsg(e)); }
  };
  // Arrastrar archivos (.txt, .md, .docx, .pdf) sobre la sección: se leen aquí y viajan como bytes
  const zone = $(f.add).closest<HTMLElement>('.dropzone')!;
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  zone.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); zone.classList.add('drop'); } });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget as Node | null)) zone.classList.remove('drop'); });
  zone.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    zone.classList.remove('drop');
    const res: { added: DocMeta[]; errors: string[] } = { added: [], errors: [] };
    for (const file of [...(e.dataTransfer?.files ?? [])]) {
      try { res.added.push(await api.invoke('prep:docs:importData', { name: file.name, kind: kindVal(), subject: subjectVal(), data: new Uint8Array(await file.arrayBuffer()), tab: f.tab })); }
      catch (err) { res.errors.push(`${file.name}: ${errMsg(err)}`); }
    }
    await report(res);
  });
}

/** Lista de documentos del panel, agrupada por materia si hace falta. */
export function renderDocs(box: HTMLElement, docs: DocMeta[], after: () => void, group = true) {
  if (!docs.length) { box.innerHTML = `<p class="muted small">${esc(T('Nothing added yet.'))}</p>`; return; }
  const bySub = new Map<string, DocMeta[]>();
  for (const d of docs) { const k = group ? d.subject : ''; bySub.set(k, [...(bySub.get(k) ?? []), d]); }
  let html = '';
  for (const [sub, list] of [...bySub].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (group && bySub.size > 1) html += `<h4 class="sec">${esc(sub || T('No subject'))}</h4>`;
    html += list.map((d) => `<div class="doc-row"><div class="grow"><div class="t">${esc(d.title)}</div>
      <small>${esc(kindName(d.kind))} · ${esc(T('{n} words', { n: d.words }))}</small></div>
      <button class="icon-btn danger" data-del="${d.id}" type="button" title="${esc(T('Delete'))}"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button></div>`).join('');
  }
  box.innerHTML = html;
  box.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm(T('Delete this document?'))) return;
    await api.invoke('prep:docs:delete', b.dataset.del);
    after();
  }));
}

// ═══════════════════════════ SESIONES ═══════════════════════════
// Cada pestaña trabaja por sesiones: escribes (o pegas) tus datos, pulsas «Empezar sesión» y se usan en esa sesión. Con
// «Nueva sesión» todo empieza de cero: el chat se vacía y los documentos de la sesión anterior se borran de este equipo.
export interface SetupField { key: string; label: () => string; placeholder: () => string; rows?: number; kind?: DocMeta['kind'] }
export interface SetupOpts { tab: PrepTab; title: () => string; intro: () => string; fields: SetupField[]; startLabel: () => string; start: (vals: Record<string, string>) => Promise<string> }

export function sessionSetup(chat: Chat, o: SetupOpts) {
  const vals: Record<string, string> = {};
  let have: DocMeta[] = [], started = false, summary = '';
  const msg = chat.bot(() => started
    ? `<div class="session-on"><b>${esc(T('▶ Session started'))}</b><p>${esc(summary)}</p></div>`
    : `<div class="setup-card"><h4>${esc(o.title())}</h4><p class="muted small">${esc(o.intro())}</p>
      ${have.length ? `<p class="small">${esc(T('Already in this session:'))} ${have.map((d) => `<span class="tag">${esc(d.title)} · ${esc(kindName(d.kind))}</span>`).join(' ')}</p>` : ''}
      ${o.fields.map((f) => `<label class="sfield">${esc(f.label())}${f.rows
        ? `<textarea data-f="${f.key}" rows="${f.rows}" placeholder="${esc(f.placeholder())}">${esc(vals[f.key] ?? '')}</textarea>`
        : `<input data-f="${f.key}" placeholder="${esc(f.placeholder())}" value="${esc(vals[f.key] ?? '')}" />`}</label>`).join('')}
      <div class="row">${btn('go', o.startLabel(), true)}</div>
      <p class="muted small">${esc(T('The data you add here is used only in this session. «New session» (top right) starts again from zero.'))}</p></div>`,
  (el) => {
    el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-f]').forEach((x) => x.addEventListener('input', () => { vals[x.dataset.f!] = x.value; }));
    on(el, {
      go: async (b) => {
        if (started) return;
        b.disabled = true;
        try {
          summary = await o.start(vals);
          started = true;
          msg.update();
        } catch (e) { b.disabled = false; chat.error(errMsg(e)); }
      },
    });
  });
  void api.invoke('prep:session:info', o.tab).then((r: { docs: DocMeta[] }) => { have = r.docs; if (!started) msg.update(); }).catch(() => {});
}

/** Guarda en la sesión de la pestaña los textos de los campos que son documentos (los vacíos se ignoran). */
export async function saveFields(tab: PrepTab, fields: SetupField[], vals: Record<string, string>, subject = ''): Promise<DocMeta[]> {
  const out: DocMeta[] = [];
  for (const f of fields) {
    const text = (vals[f.key] ?? '').trim();
    if (f.kind && text) out.push(await api.invoke('prep:docs:add', { kind: f.kind, title: '', subject, text, tab }));
  }
  return out;
}

/**
 * «Nueva sesión»: pide confirmación, empieza de cero y vuelve a pintar la pestaña. Los documentos de la sesión anterior van a
 * la papelera: el chat nuevo ofrece «Deshacer» (vale 7 días, hasta la siguiente sesión nueva).
 */
export async function newSession(tab: PrepTab, chat: Chat, reset: () => void) {
  const info: { docs: DocMeta[] } = await api.invoke('prep:session:info', tab);
  const n = info.docs.length;
  const ask = n === 1 ? T('Start a new session from zero? The chat is cleared and the document of this session goes to the trash (you can undo it for 7 days). Your points and review progress stay.')
    : n ? T('Start a new session from zero? The chat is cleared and the {n} documents of this session go to the trash (you can undo it for 7 days). Your points and review progress stay.', { n })
    : T('Start a new session from zero? The chat is cleared. Your points and review progress stay.');
  if (!confirm(ask)) return;
  const r: { removed: number } = await api.invoke('prep:session:new', tab);
  reset();
  toast(T('New session ✓'));
  if (!r.removed) return;
  let undone = false;
  const removed = r.removed;
  const msg = chat.bot(() => undone ? p(T('The previous session is back ✓'))
    : `<div class="undo-bar"><span>${esc(removed === 1 ? T('The document of the previous session went to the trash.') : T('{n} documents of the previous session went to the trash.', { n: removed }))}</span>${btn('undo', T('↶ Undo'))}</div>`,
  (el) => on(el, {
    undo: async (b) => {
      b.disabled = true;
      try {
        await api.invoke('prep:session:undo', tab);
        reset();
        undone = true;
        chat.bot(() => p(T('The previous session is back ✓')));
        toast(T('Previous session restored ✓'));
      } catch (e) { b.disabled = false; chat.error(errMsg(e)); }
      void msg;
    },
  }));
}

// ---------- Qué mira cada punto de la evaluación: nombre corto, por qué importa, cómo hacerlo y un ejemplo ----------
export function checkTitle(id: string): string {
  return ({
    length: T('Length'), s: T('Situation'), t: T('Task'), a: T('Action'), r: T('Result'), numbers: T('Numbers'), owner: T('Your role'),
    keys: T('Key ideas'), hedges: T('Confident wording'), structure: T('Structure'), specific: T('Concrete example'),
  } as Record<string, string>)[id] ?? id;
}
export function checkHelp(id: string): { why: string; how: string; ex: string } | null {
  switch (id) {
    case 'length': return { why: T('Too short sounds unprepared; too long makes the listener lose the thread. One to two minutes is what interviewers expect.'), how: T('Give each part of the map one or two sentences. If you run long, cut the background and keep the actions and the result.'), ex: T('At my last job… My goal was… So I… As a result…') };
    case 's': return { why: T('Without context, the interviewer cannot picture the problem or judge how hard it was.'), how: T('Start with where and when, and what was going on, in one sentence.'), ex: T('Last year, at a logistics company, our orders were arriving two days late.') };
    case 't': return { why: T('It shows what was in your hands, so they can judge your responsibility.'), how: T('Say what you had to achieve or fix, starting with «My goal was…» or «I had to…».'), ex: T('My goal was to cut the delay to one day without hiring more people.') };
    case 'a': return { why: T('This is the part they evaluate most: what YOU did, your decisions and your skills.'), how: T('Tell two or three concrete steps in the first person, with verbs like «I analysed», «I proposed», «I built».'), ex: T('I analysed where the orders stopped, proposed a new route and trained two colleagues to use it.') };
    case 'r': return { why: T('A story without an ending leaves them wondering if it worked. The result is what they remember.'), how: T('Say how it ended and what changed thanks to you; add what you learned if it fits.'), ex: T('As a result, deliveries arrived on time and customer complaints dropped by half.') };
    case 'numbers': return { why: T('Numbers make your result believable and easy to remember.'), how: T('Add how much, how many or how long. An estimate is fine if you say so.'), ex: T('We went from 48 to 24 hours, about 30% faster.') };
    case 'owner': return { why: T('If you only say «we», they cannot tell what you did yourself.'), how: T('Use «I» for your own actions and «we» only for the team result.'), ex: T('I designed the plan; together we launched it in two weeks.') };
    case 'keys': return { why: T('Each question has ideas the interviewer is listening for. Missing them makes the answer sound generic.'), how: T('Look at the ideas worth adding below and work in the ones that are true for you.'), ex: T('I listened to both sides, we agreed on a plan and I followed up every week.') };
    case 'hedges': return { why: T('Words like «maybe», «kind of» or «um» make you sound unsure, even when you know the answer.'), how: T('Say your point directly. Replace a filler with a short silent pause.'), ex: T('I decided to change the process. (instead of «I kind of maybe changed the process»)') };
    case 'structure': return { why: T('Signposts help the listener follow you and make you sound organized.'), how: T('Use simple connectors: first, then, because, for example, finally.'), ex: T('First, I checked the data. Then I talked to the team. Finally, we tested the change.') };
    case 'specific': return { why: T('A real example is the proof that what you say is true.'), how: T('Add one short, real situation with a detail (a name, a place, a number).'), ex: T('For example, last month a client asked for a report in one day and I delivered it in four hours.') };
    default: return null;
  }
}
