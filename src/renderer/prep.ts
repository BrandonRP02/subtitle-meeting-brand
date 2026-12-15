// Pestañas «Interview», «Study», «Teach» y «Coach» como conversaciones: el asistente pregunta, explica y muestra resultados en
// mensajes; tú respondes en la caja de abajo. Las opciones y los documentos están en el panel lateral. Todo es local y sin IA:
// la lógica (preguntas, evaluación, tarjetas, planes, agendas) vive en el proceso principal.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../shared';
import { getLang, T, translateRendered } from '../i18n';
import { Chat, esc, type BotMsg, type Mode } from './chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from './guide';
import type { VoiceReport } from './voice';

const api = window.api;
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const errMsg = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const tags = (items: string[], cls = '') => (items.length ? `<div class="tags">${items.map((x) => `<span class="tag ${cls}">${esc(x)}</span>`).join('')}</div>` : '');
const bullets = (items: string[]) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const p = (s: string) => `<p>${esc(s)}</p>`;
const btn = (act: string, label: string, primary = false, extra = '') => `<button type="button" class="${primary ? 'cta small' : 'ghost'}" data-act="${act}"${extra}>${esc(label)}</button>`;
const sel = (id: string) => document.getElementById(id) as HTMLSelectElement;
const words = (s: string) => (s.match(/[\p{L}\p{N}']+/gu) ?? []).length;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** Conecta los botones `data-act` de un mensaje con sus acciones. */
const on = (el: HTMLElement, acts: Record<string, (b: HTMLButtonElement) => void>) =>
  el.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { const f = acts[b.dataset.act!]; if (f) b.onclick = () => f(b); });

const levelName = (l: number) => (l === 1 ? T('Basic') : l === 2 ? T('Intermediate') : T('Advanced'));
const catName = (c: string) => ({
  intro: T('About you'), behavioral: T('Behavioral (STAR)'), situational: T('Situational'), thinking: T('Problem solving'),
  closing: T('Closing'), meeting: T('Work meetings'), docs: T('From my CV and job posting'), custom: T('My own question banks'),
} as Record<string, string>)[c] ?? c;
const kindName = (k: string) => (k === 'cv' ? T('CV') : k === 'job' ? T('Job posting') : k === 'iq' ? T('Question bank') : k === 'qa' ? T('Q&A') : k === 'assignment' ? T('Assignment') : T('Notes'));
const days = (n: number) => (n === 1 ? T('1 day') : T('{n} days', { n }));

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

// «¿Cómo te fue?»: cada botón dice, con palabras sencillas, cuándo volverás a ver esa pregunta o tarjeta
const gradeName = (g: number) => (g === 0 ? T('Again') : g === 1 ? T('Hard') : g === 2 ? T('Good') : T('Easy'));
const gradeWhen = (g: number) => (g === 0 ? T('back in minutes') : g === 1 ? T('back soon') : g === 2 ? T('back in a few days') : T('back much later'));
const gradeBtns = (suggested: number | undefined, numbered: boolean) => `<div class="grades">${[0, 1, 2, 3].map((g) => `<button class="ghost g${g}${g === suggested ? ' sug' : ''}" data-g="${g}" type="button"><b>${numbered ? `${g + 1} · ` : ''}${esc(gradeName(g))}</b><small>${esc(gradeWhen(g))}</small></button>`).join('')}</div>`;
const gradedLine = (g: number) => `<p class="muted small">${esc(T('Rated: {g} · {when}', { g: gradeName(g), when: gradeWhen(g) }))}</p>`;
const scoreBar = (n: number, max: number, unit = '') => {
  const pct = Math.round((100 * n) / Math.max(1, max));
  return `<div class="score ${pct >= 75 ? 'good' : pct >= 50 ? 'mid' : 'low'}"><div class="score-num">${n}<small>${unit || ` / ${max}`}</small></div><div class="meter"><i style="width:${pct}%"></i></div></div>`;
};
const covHtml = (c: Coverage) => (c.words < 3 ? p(T('Write a little more so there is something to compare.')) : `${scoreBar(c.pct, 100, '%')}
  <p class="muted small">${esc(T('of the ideas are in your draft ({n} words).', { n: c.words }))}</p>
  ${c.miss.length ? `<div class="box"><h4>${esc(T('Missing from your draft'))}</h4>${tags(c.miss, 'bad')}</div>` : ''}
  ${c.hit.length ? `<div class="box"><h4>${esc(T('Already covered'))}</h4>${tags(c.hit, 'ok')}</div>` : ''}`);

/** Los pasos de una buena respuesta según el tipo de pregunta. */
function howToAnswer(q: Question): string {
  const steps = q.star ? [T('Situation: where and when'), T('Task: what you had to achieve'), T('Action: what you did, with «I»'), T('Result: the outcome, with numbers')]
    : q.cat === 'intro' ? [T('Present: who you are and what you do now'), T('Past: one or two achievements that fit the role'), T('Future: why this job is your next step')]
    : q.cat === 'situational' || q.cat === 'thinking' ? [T('Clarify: what is the goal and what do you know?'), T('Plan: say your steps in order'), T('Check: how you would know it worked, and the main risk')]
    : q.cat === 'closing' ? [T('Show interest: ask about the team and its challenges'), T('Ask about the next steps of the process'), T('Thank them and repeat why you fit')]
    : q.cat === 'meeting' ? [T('Say your main point first'), T('Give one reason or fact'), T('End with the next step: who does what, and by when')]
    : [];
  return steps.length ? `<ol class="howto-steps">${steps.map((x) => { const i = x.indexOf(': '); return `<li><span>${i > 0 ? `<b>${esc(x.slice(0, i))}</b>: ${esc(x.slice(i + 2))}` : esc(x)}</span></li>`; }).join('')}</ol>` : '';
}

/** Evita pulsar dos veces mientras llega la respuesta. */
async function busy<R>(b: HTMLButtonElement | null, fn: () => Promise<R>): Promise<R | undefined> {
  if (b) b.disabled = true;
  try { return await fn(); } finally { if (b) b.disabled = false; }
}

/** Marca los [huecos] de una plantilla o de un ejemplo para que se vean de un vistazo. */
const markBlanks = (s: string) => esc(s).replace(/\[[^\]]+\]/g, (m) => `<mark>${m}</mark>`);

// ═══════════════════════════ IMÁGENES SENCILLAS: esquemas, anillos, barras y líneas de tiempo ═══════════════════════════
/**
 * El esquema de una buena respuesta, como una fila de tarjetas con icono, nombre y un ejemplo corto. Con `marks`, cada parte se
 * pinta en verde (la tienes) o en rojo (falta), para ver de un vistazo qué le falta a tu respuesta.
 */
function flowHtml(q: Question, marks?: boolean[], compact = false) {
  const steps = builderSteps(kindOf(q));
  return `<div class="flow${compact ? ' compact' : ''}">${steps.map((s, i) => {
    const m = marks?.[i];
    return `${i ? '<span class="flow-arrow">→</span>' : ''}<div class="flow-step${m === true ? ' ok' : m === false ? ' bad' : ''}">
      <span class="flow-ic">${s.icon}</span><b>${esc(s.name)}${m === true ? ' ✓' : m === false ? ' ✗' : ''}</b>
      ${compact ? '' : `<small>${esc(s.example.replace(/^(E\.g\.|Ej\.:)\s*/, ''))}</small>`}</div>`;
  }).join('')}</div>`;
}
/** Anillo con la nota (0-100). */
const ringHtml = (score: number, label: string) => {
  const cls = score >= 75 ? 'good' : score >= 50 ? 'mid' : 'low';
  return `<div class="ring ${cls}" style="--p:${Math.max(0, Math.min(100, score))}"><div><b>${score}</b><small>${esc(label)}</small></div></div>`;
};
/** Barras horizontales: cuánto sacaste de cada criterio. */
const barsHtml = (rows: { label: string; v: number; max: number }[]) => `<div class="cbars">${rows.map((r) => {
  const pct = Math.round((100 * r.v) / Math.max(1, r.max));
  return `<div class="cbar ${pct >= 75 ? 'good' : pct >= 50 ? 'mid' : 'low'}"><span>${esc(r.label)}</span><div class="meter"><i style="width:${pct}%"></i></div><small>${r.v}/${r.max}</small></div>`;
}).join('')}</div>`;
/** Línea de tiempo: cada tramo ocupa lo que dura (plan de clase, agenda). */
const timelineHtml = (items: { label: string; min: number }[]) => {
  const total = items.reduce((a, x) => a + x.min, 0) || 1;
  let at = 0;
  return `<div class="timeline">${items.map((x, i) => { const s = at; at += x.min; return `<div class="tl-seg c${i % 6}" style="flex:${Math.max(x.min, total * 0.06)}" title="${esc(x.label)} · ${s}–${at} min"><b>${esc(x.label)}</b><small>${x.min} min</small></div>`; }).join('')}</div>`;
};

// ---------- Tu voz y tu tono (al responder por voz) ----------
/** Un medidor con la zona buena en verde y un punto donde estás tú. */
const gauge = (value: number, lo: number, hi: number, min: number, max: number) => {
  const pos = (v: number) => Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));
  return `<div class="gauge"><span class="zone" style="left:${pos(lo)}%;width:${pos(hi) - pos(lo)}%"></span><span class="dot" style="left:${pos(value)}%"></span></div>`;
};
function voiceHtml(v: VoiceReport) {
  const lvl = (n: number) => (n >= 75 ? 'good' : n >= 50 ? 'mid' : 'low');
  const rows = [
    { k: 'pace', icon: '⏱️', name: T('Pace'), value: T('{n} words per minute', { n: v.wpm }), g: gauge(v.wpm, 110, 170, 40, 240),
      tip: v.wpm < 110 ? T('A little slow: it can sound unsure. Try to keep going between ideas and leave the pauses for after the key points.')
        : v.wpm > 170 ? T('Fast: the interviewer may lose details. Slow down a little and pause for a second after each key idea.')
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
let xp = 0;
try { xp = Math.max(0, Number(localStorage.getItem('prep:xp')) || 0); } catch { /* sin almacenamiento */ }
function renderXp() {
  const box = document.getElementById('xp');
  if (!box) return;
  const l = levelOf(xp);
  const pct = Math.round((100 * (xp - l.from)) / (l.to - l.from));
  box.innerHTML = `<div class="xp-top"><b>${esc(T('Level {n}', { n: l.level }))}</b><span>${esc(T('{a} / {b} XP', { a: xp, b: l.to }))}</span></div><div class="xp-bar"><i style="width:${pct}%"></i></div>`;
  box.title = T('Experience points: you earn them by practicing in Interview, Study, Teach and Coach.');
}
function toast(text: string, big = false) {
  const el = document.createElement('div');
  el.className = 'xp-toast' + (big ? ' big' : '');
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), big ? 2600 : 1700);
}
/** Confeti breve (no en el modo ahorro). */
function celebrate() {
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
function gainXp(n: number) {
  if (n <= 0) return;
  const before = levelOf(xp).level;
  xp += n;
  try { localStorage.setItem('prep:xp', String(xp)); } catch { /* sin almacenamiento */ }
  renderXp();
  const now = levelOf(xp).level;
  if (now > before) { toast(T('🎉 Level up! You reached level {n}', { n: now }), true); celebrate(); }
  else toast(T('+{n} XP', { n }));
}

// ---------- Panel lateral: se abre y se cierra con el botón de la cabecera (se recuerda por pestaña) ----------
const narrow = () => window.innerWidth < 1000;
function setPanel(tab: HTMLElement, open: boolean, remember = true) {
  tab.classList.toggle('panel-open', open);
  tab.querySelector('.panel-toggle')?.classList.toggle('on', open);
  if (remember && !narrow()) try { localStorage.setItem('panel:' + tab.id, open ? '1' : '0'); } catch { /* sin almacenamiento */ }
}
function initPanels() {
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
function openPanel(tabId: string, focusId?: string) {
  const tab = $(tabId);
  setPanel(tab, true);
  if (!focusId) return;
  // Solo se desplaza el panel (scrollIntoView movería también la ventana y dejaba la interfaz corrida)
  const f = $(focusId), panel = f.closest<HTMLElement>('.panel');
  if (panel) panel.scrollTo({ top: Math.max(0, f.offsetTop - 80), behavior: 'smooth' });
  f.focus({ preventScroll: true });
}

// ---------- Documentos: formulario del panel (pegar, importar o arrastrar archivos) ----------
function bindDocForm(f: { tab: PrepTab; kind: string; title: string; subject?: string; text: string; add: string; imp: string; msg: string }, after: (added: DocMeta[]) => void | Promise<void>) {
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
function renderDocs(box: HTMLElement, docs: DocMeta[], after: () => void, group = true) {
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
interface SetupField { key: string; label: () => string; placeholder: () => string; rows?: number; kind?: DocMeta['kind'] }
interface SetupOpts { tab: PrepTab; title: () => string; intro: () => string; fields: SetupField[]; startLabel: () => string; start: (vals: Record<string, string>) => Promise<string> }

function sessionSetup(chat: Chat, o: SetupOpts) {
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
async function saveFields(tab: PrepTab, fields: SetupField[], vals: Record<string, string>, subject = ''): Promise<DocMeta[]> {
  const out: DocMeta[] = [];
  for (const f of fields) {
    const text = (vals[f.key] ?? '').trim();
    if (f.kind && text) out.push(await api.invoke('prep:docs:add', { kind: f.kind, title: '', subject, text, tab }));
  }
  return out;
}

/** «Nueva sesión»: pide confirmación (dice cuántos documentos se borran), empieza de cero y vuelve a pintar la pestaña. */
async function newSession(tab: PrepTab, reset: () => void) {
  const info: { docs: DocMeta[] } = await api.invoke('prep:session:info', tab);
  const n = info.docs.length;
  const ask = n === 1 ? T('Start a new session from zero? The chat is cleared and the document of this session is deleted from this PC. Your points and review progress stay.')
    : n ? T('Start a new session from zero? The chat is cleared and the {n} documents of this session are deleted from this PC. Your points and review progress stay.', { n })
    : T('Start a new session from zero? The chat is cleared. Your points and review progress stay.');
  if (!confirm(ask)) return;
  await api.invoke('prep:session:new', tab);
  reset();
  toast(T('New session ✓'));
}

// ---------- Qué mira cada punto de la evaluación: nombre corto, por qué importa, cómo hacerlo y un ejemplo ----------
function checkTitle(id: string): string {
  return ({
    length: T('Length'), s: T('Situation'), t: T('Task'), a: T('Action'), r: T('Result'), numbers: T('Numbers'), owner: T('Your role'),
    keys: T('Key ideas'), hedges: T('Confident wording'), structure: T('Structure'), specific: T('Concrete example'),
  } as Record<string, string>)[id] ?? id;
}
function checkHelp(id: string): { why: string; how: string; ex: string } | null {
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

// ═══════════════════════════ PRÁCTICA DE PREGUNTAS (Entrevista y Coach › Ensayar) ═══════════════════════════
interface PracticeCfg {
  chat: Chat; level: string; cat: string; lang: string; count: string;
  /** Casilla del panel que permite enviar tu CV y la oferta al pedir ejemplos con IA. */
  cv?: string;
  intro: (n: number) => string;
  onStats?: (s: InterviewStats) => void; onGraded?: () => void; onEnd?: () => void;
}
interface Turn { i: number; answer?: string; fb?: Feedback; sug?: number; grade?: number; skipped?: boolean; retried?: boolean; secs?: number; q?: BotMsg; fbMsg?: BotMsg; hints?: number; voice?: VoiceReport }
interface Ex { label: string; text: string }

function makePractice(c: PracticeCfg) {
  let qs: Question[] = [];
  let turns: Turn[] = [];
  let active = false;
  let timer = 0, t0 = 0;
  const scores: number[] = [];
  const misses = new Map<string, { n: number; msg: string }>();
  const val = (id: string) => sel(id).value;
  const cur = () => turns[turns.length - 1];

  const tick = () => {
    clearInterval(timer);
    t0 = Date.now();
    timer = window.setInterval(() => { const el = cur()?.q?.el.querySelector('[data-time]'); if (el) el.textContent = mmss(Math.floor((Date.now() - t0) / 1000)); }, 1000);
  };
  const stop = (t: Turn) => { clearInterval(timer); t.secs = Math.floor((Date.now() - t0) / 1000); };

  const answerMode = (): Mode => ({
    placeholder: () => T('Write your answer, or press the microphone and say it out loud…'),
    send: (text) => submit(text),
    voice: { lang: () => plang(), onResult: (text, rep) => submit(text, rep) },
    note: (text) => {
      const n = words(text);
      if (!n) return T('Enter to send · Shift+Enter for a new line');
      return `${T('{n} words', { n })} · ${n < 40 ? T('A bit short: add an example and its result.') : n <= 180 ? T('Good length.') : T('Long: try to be more concise.')}`;
    },
  });
  const waitMode = (): Mode => ({
    placeholder: () => T('Rate how it went above (or press 1–4) to get the next question'),
    key: (e, text) => {
      const t = cur();
      if (!text.trim() && /^[1-4]$/.test(e.key) && t?.fbMsg && t.grade === undefined && !t.retried) { e.preventDefault(); void grade(t, Number(e.key) - 1, t.fbMsg, null); return true; }
      return false;
    },
  });
  const isLive = (t: Turn) => active && turns.includes(t) && t === cur();
  /** Las ayudas solo valen mientras la pregunta está abierta (sin respuesta enviada ni estructura revelada). */
  const canHelp = (t: Turn) => isLive(t) && t.answer === undefined && !t.fbMsg && !t.skipped;

  async function start() {
    const r: { questions: Question[]; stats: InterviewStats } = await api.invoke('prep:iv:start', { level: val(c.level), cat: val(c.cat), lang: val(c.lang), count: Number(val(c.count)) });
    c.onStats?.(r.stats);
    if (!r.questions.length) { c.chat.bot(() => p(T('No questions match. Add your CV or a job posting under «My documents», or choose another type.'))); return; }
    qs = r.questions; turns = []; scores.length = 0; misses.clear(); active = true;
    const n = qs.length;
    c.chat.bot(() => p(c.intro(n)));
    ask(0);
  }

  function ask(i: number) {
    const t: Turn = { i };
    turns.push(t);
    // Los botones actúan sobre el intento ACTUAL de esta pregunta (tras «Intentarlo de nuevo» hay un intento nuevo con el mismo mensaje)
    const now = () => { const ct = cur(); return ct && ct.q === t.q ? ct : t; };
    t.q = c.chat.bot(() => questionHtml(t), (el) => on(el, {
      reveal: () => reveal(now()), skip: () => skip(now()),
      hint: () => hint(now()), tpl: () => showTemplate(now()), build: () => startBuilder(now()), ai: (b) => void aiExamples(now(), b),
    }));
    tick();
    c.chat.setMode(answerMode());
    c.chat.focus();
  }

  function questionHtml(t: Turn) {
    const q = qs[t.i];
    const ct = cur();
    const at = ct && ct.q === t.q ? ct : t;                // el intento actual de esta pregunta
    const live = at === cur() && active && at.answer === undefined && !at.skipped && at.grade === undefined && !at.fb && !at.fbMsg;
    const how = howToAnswer(q);
    return `<div class="qhead">
        <span class="chip lv${q.level}">${esc(levelName(q.level))}</span><span class="chip">${esc(catName(q.cat))}</span>
        ${q.from ? `<span class="chip hot" title="${esc(q.from)}">📄 ${esc(q.from.length > 28 ? q.from.slice(0, 28) + '…' : q.from)}</span>` : ''}
        <span class="grow"></span><span class="qtime" data-time>${mmss(at.secs ?? (live ? Math.floor((Date.now() - t0) / 1000) : 0))}</span>
        <span class="chip">${t.i + 1} / ${qs.length}</span></div>
      <div class="qtext">${esc(q.text)}</div>
      <p class="flow-title">${esc(T('🧭 How a good answer looks, step by step:'))}</p>
      ${flowHtml(q, undefined, !live)}
      ${how && live ? `<details class="tip howto"><summary>${esc(T('How to answer'))}</summary>${how}</details>` : ''}
      <details class="tip"><summary>${esc(T('What are they looking for?'))}</summary><p>${esc(q.tip)}</p></details>
      ${at.skipped ? `<p class="muted small">${esc(T('Skipped.'))}</p>` : live ? `
        <p class="help-title">${esc(T('Not sure what to say? Get help:'))}</p>
        <div class="row help-row">${btn('hint', (at.hints ?? 0) < 3 ? T('💡 Hint ({n}/3)', { n: (at.hints ?? 0) + 1 }) : T('💡 No more hints'), false, (at.hints ?? 0) >= 3 ? ' disabled' : '')}${btn('tpl', T('📝 Answer template'))}${btn('build', T('🧱 Build it step by step'))}${btn('ai', T('✨ Example answers (AI)'))}</div>
        <div class="row">${btn('reveal', T('Show a model structure'))}${btn('skip', T('Skip'))}</div>` : ''}`;
  }

  /** Idioma en que se practica (el de las preguntas): sirve para la plantilla y los conectores del constructor. */
  const plang = (): L => { const v = val(c.lang); return v === 'en' || v === 'es' ? v : getLang(); };

  // ---------- Ayudas para no empezar en blanco ----------
  /** Pistas que se revelan poco a poco: la estructura, las ideas que conviene tocar y cómo empezar. */
  function hint(t: Turn) {
    if (!canHelp(t) || (t.hints ?? 0) >= 3) return;
    const n = t.hints = (t.hints ?? 0) + 1;
    t.q?.update();
    const q = qs[t.i];
    c.chat.bot(() => {
      if (n === 1) return `<h4 class="ask">${esc(T('💡 Hint 1 of 3 · the structure'))}</h4>${howToAnswer(q) || p(q.outline)}`;
      if (n === 2) return `<h4 class="ask">${esc(T('💡 Hint 2 of 3 · ideas worth mentioning'))}</h4>${tags(keyLabels(q.keys, getLang()))}<p class="muted small">${esc(q.tip)}</p>`;
      const tpl = template(kindOf(q), plang());
      return `<h4 class="ask">${esc(T('💡 Hint 3 of 3 · how to start'))}</h4><div class="box tpl">${markBlanks(tpl.split(/(?<=[.?!])\s/)[0])}</div>
        <div class="row">${btn('tpl', T('See the whole template'))}</div>`;
    }, (el) => on(el, { tpl: () => showTemplate(t) }));
  }

  /** Una respuesta con [huecos] en el idioma de la práctica: la usas como punto de partida y completas tus datos. */
  function showTemplate(t: Turn) {
    if (!canHelp(t)) return;
    const q = qs[t.i];
    c.chat.bot(() => {
      const tpl = template(kindOf(q), plang());
      return `<h4 class="ask">${esc(T('📝 An answer template'))}</h4><div class="box tpl">${markBlanks(tpl)}</div>
        <p class="muted small">${esc(T('Replace each [blank] with your own facts: {n} to fill in. Then send it and I will check it.', { n: blanks(tpl) }))}</p>
        <div class="row">${btn('use', T('Use this template'), true)}</div>`;
    }, (el) => on(el, { use: () => useText(t, template(kindOf(q), plang())) }));
  }

  /** Pone un texto en la caja para que lo edites y selecciona el primer [hueco]. */
  function useText(t: Turn, text: string) {
    if (!canHelp(t)) return;
    c.chat.setMode(answerMode(), text);
    const box = c.chat.input;
    box.focus({ preventScroll: true });
    const a = text.indexOf('['), b = text.indexOf(']', a);
    if (a >= 0 && b > a) box.setSelectionRange(a, b + 1);
    c.chat.grow();
  }

  /** Constructor paso a paso: te pregunta cada parte (p. ej. Situación, Tarea, Acción, Resultado) y une tus frases. */
  function startBuilder(t: Turn) {
    if (!canHelp(t)) return;
    const q = qs[t.i];
    const steps = builderSteps(kindOf(q));
    const parts: string[] = [];
    const n = steps.length;
    c.chat.bot(() => p(T('Let us build your answer together in {n} short steps. Answer each one with a sentence or two; I will put them together.', { n })));
    const askStep = (i: number) => {
      const s = () => builderSteps(kindOf(qs[t.i]))[i];                    // se vuelve a leer: así cambia de idioma con el resto
      c.chat.bot(() => `<p class="step-n">${esc(T('Step {a} of {b}', { a: i + 1, b: n }))}</p><p><b>${esc(s().ask)}</b></p><p class="muted small">${esc(s().example)}</p>
        ${i === 0 ? `<div class="row">${btn('stop', T('Stop building'))}</div>` : ''}`, (el) => on(el, { stop: () => { if (isLive(t)) { c.chat.setMode(answerMode()); c.chat.focus(); } } }));
      c.chat.setMode({
        placeholder: () => T('Write this part in a sentence or two…'),
        send: (text) => {
          if (!canHelp(t)) return;
          c.chat.me(text);
          parts[i] = text;
          if (i + 1 < n) askStep(i + 1); else finish();
        },
      });
      c.chat.focus();
    };
    const finish = () => {
      const answer = assemble(parts, steps.map((s) => s.lead[plang()]));
      gainXp(2);
      c.chat.bot(() => `<h4 class="ask">${esc(T('🧱 Your answer, put together'))}</h4><div class="box good"><p>${esc(answer)}</p></div>
        <p class="muted small">${esc(T('Read it out loud. You can check it as it is or edit it first.'))}</p>
        <div class="row">${btn('check', T('Check this answer'), true)}${btn('edit', T('Edit it first'))}</div>`,
      (el) => on(el, { check: () => { if (isLive(t) && t.answer === undefined) void submit(answer); }, edit: () => useText(t, answer) }));
      c.chat.setMode(answerMode(), answer);
    };
    askStep(0);
  }

  /** Respuestas de ejemplo con la IA (solo al pulsar el botón). Sin clave o sin conexión, se ofrecen las ayudas sin IA. */
  async function aiExamples(t: Turn, b: HTMLButtonElement) {
    if (!canHelp(t)) return;
    b.disabled = true;
    const q = qs[t.i];
    const useCv = !!(c.cv && (document.getElementById(c.cv) as HTMLInputElement | null)?.checked);
    let list: Ex[] | null = null, err = '';
    const msg = c.chat.bot(() => {
      if (err) return `<p class="error">${esc(err)}</p>${p(T('Meanwhile, the answer template and the step-by-step builder work without AI.'))}
        <div class="row">${btn('tpl', T('📝 Answer template'))}${btn('build', T('🧱 Build it step by step'))}</div>`;
      if (!list) return `<p class="muted">${esc(T('✨ Writing example answers…'))}</p>`;
      return `<h4 class="ask">${esc(T('✨ Example answers'))}</h4>
        ${list.map((x, i) => `<div class="box ex"><h4>${esc(x.label)}</h4><p>${markBlanks(x.text)}</p><div class="row">${btn('u' + i, T('Use as a starting point'))}</div></div>`).join('')}
        <p class="muted small">${esc(T('Use them as a guide, not to memorize: change the details and tell your own story.'))} ${esc(useCv ? T('Sent to your AI provider: the question, your CV and the job posting (with the private data you chose to hide).') : T('Sent to your AI provider: only the question and its tips.'))}</p>`;
    }, (el) => {
      const acts: Record<string, () => void> = { tpl: () => showTemplate(t), build: () => startBuilder(t) };
      (list ?? []).forEach((x, i) => (acts['u' + i] = () => useText(t, x.text)));
      on(el, acts);
    });
    try {
      list = await api.invoke('prep:ai:examples', { id: q.id, lang: val(c.lang), useCv });
      if (!list?.length) err = T('The AI did not return examples. Try again in a moment.');
    } catch (e) { err = errMsg(e); }
    msg.update();
    b.disabled = false;
  }

  async function submit(text: string, voice?: VoiceReport) {
    const t = cur();
    if (!t || !active || t.answer !== undefined) return;
    t.answer = text;
    if (voice) t.voice = voice;
    stop(t);
    c.chat.me(text, !!voice);
    if (voice) gainXp(3);                              // responder en voz alta vale un poco más
    t.q?.update();
    c.chat.setMode(waitMode());
    try {
      const r: { feedback: Feedback; grade: number } = await api.invoke('prep:iv:evaluate', { id: qs[t.i].id, answer: text });
      t.fb = r.feedback; t.sug = r.grade;
      for (const k of r.feedback.checks) if (!k.ok) { const e = misses.get(k.id) ?? { n: 0, msg: k.msg }; misses.set(k.id, { n: e.n + 1, msg: k.msg }); }
    } catch (e) { t.answer = undefined; c.chat.error(errMsg(e)); c.chat.setMode(answerMode(), text); return; }
    feedback(t);
    if (t.fb && t.fb.checks.length > 1) { gainXp(answerXp(t.fb.score)); if (t.fb.score >= 75) celebrate(); }
  }

  function reveal(t: Turn) { if (!isLive(t) || t.fbMsg) return; stop(t); t.q?.update(); feedback(t); c.chat.setMode(waitMode()); }
  function skip(t: Turn) { if (!isLive(t) || t.fbMsg) return; stop(t); t.skipped = true; t.q?.update(); next(); }

  /** Resultado de la evaluación (o solo la estructura modelo) y los botones de «¿cómo te fue?», que fijan cuándo vuelve a salir. */
  function feedback(t: Turn) {
    const msg: BotMsg = t.fbMsg = c.chat.bot(() => feedbackHtml(t), (el) => {
      el.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) => (b.onclick = () => void grade(t, Number(b.dataset.g), msg, b)));
      on(el, {
        retry: () => retry(t, msg),
        better: () => { if (t.answer && t.fb) retry(t, msg, improveAnswer(t.answer, t.fb.checks.filter((k) => !k.ok).map((k) => k.id), t.fb.misses, plang())); },
      });
    }, async () => {
      if (t.answer === undefined || !t.fb) return;          // nueva evaluación de la misma respuesta, ya con la pregunta en el idioma nuevo
      try { t.fb = ((await api.invoke('prep:iv:evaluate', { id: qs[t.i].id, answer: t.answer })) as { feedback: Feedback }).feedback; } catch { /* se queda la anterior */ }
    });
  }

  function feedbackHtml(t: Turn) {
    const q = qs[t.i], fb = t.fb;
    let html = '';
    if (fb && fb.checks.length > 1) {
      const cls = fb.score >= 75 ? 'good' : fb.score >= 50 ? 'mid' : 'low';
      const good = fb.checks.filter((k) => k.ok), bad = fb.checks.filter((k) => !k.ok).sort((a, b) => (b.max - b.points) - (a.max - a.points));
      const secs = Math.round((fb.words / 130) * 60);
      // 1) La nota y el mapa de tu respuesta (qué partes tiene y cuáles faltan)
      const marks = fb.star ? [fb.star.s, fb.star.t, fb.star.a, fb.star.r] : undefined;
      html += `<p class="verdict ${cls}">${esc(fb.score >= 75 ? T('Strong answer! Keep this structure.') : fb.score >= 50 ? T('Good start. Add what is missing and try again.') : T('Needs work. Follow the structure below and try again.'))}</p>
        <div class="fb-top">${ringHtml(fb.score, T('out of 100'))}<div class="fb-sum"><h4>${esc(T('Summary'))}</h4>
          <p>${esc(T('Your answer has {w} words, about {s} seconds said out loud.', { w: fb.words, s: secs }))} ${esc(good.length ? T('It does well on {n} of the {m} points the checklist looks at.', { n: good.length, m: fb.checks.length }) : T('None of the points of the checklist is there yet, which is normal at the start.'))}
          ${esc(bad.length ? T('The biggest gain now is: {x}', { x: checkTitle(bad[0].id) }) + (bad[1] ? T(', and then: {x}', { x: checkTitle(bad[1].id) }) : '') + '.' : T('There is nothing important missing: now work on saying it naturally.'))}</p></div></div>
        ${marks ? `<p class="flow-title">${esc(T('🗺️ Map of your answer: green = it is there, red = it is missing'))}</p>${flowHtml(q, marks, true)}` : ''}
        ${barsHtml(fb.checks.map((k) => ({ label: checkTitle(k.id), v: k.points, max: k.max })))}`;
      // 2) Lo que ya funciona
      if (good.length) html += `<div class="box good"><h4>${esc(T('✅ What already works'))}</h4><ul>${good.map((k) => `<li>${esc(k.msg)}</li>`).join('')}</ul></div>`;
      // 3) Qué mejorar, explicado: por qué importa, cómo hacerlo y un ejemplo
      if (bad.length) html += `<div class="box"><h4>${esc(T('🔧 What to improve, one by one'))}</h4>${bad.map((k) => {
        const h = checkHelp(k.id);
        return `<div class="improve"><b>${esc(k.msg)}</b>${h ? `<p><span class="lbl">${esc(T('Why it matters:'))}</span> ${esc(h.why)}</p><p><span class="lbl">${esc(T('How to do it:'))}</span> ${esc(h.how)}</p><p class="ex">«${esc(h.ex)}»</p>` : ''}</div>`;
      }).join('')}</div>`;
      if (fb.misses.length) html += `<div class="box"><h4>${esc(T('Ideas worth adding'))}</h4>${tags(fb.misses, 'bad')}<p class="muted small">${esc(T('Interviewers listen for these ideas in this kind of question. Mention the ones that are true for you.'))}</p></div>`;
      if (fb.hits.length) html += `<div class="box"><h4>${esc(T('Ideas you covered'))}</h4>${tags(fb.hits, 'ok')}</div>`;
      // 4) Cómo te oiría quien entrevista
      html += `<div class="box"><h4>${esc(T('👂 How an interviewer would hear it'))}</h4><p>${esc(fb.score >= 75
        ? T('Clear and convincing: they can follow your story from start to end and they remember a concrete result. They will probably ask a follow-up question about the details, so be ready to go deeper.')
        : fb.score >= 50 ? T('They understand what you mean, but some parts are vague. Interviewers fill gaps with doubts: if a step or a number is missing, they may think you were not really involved. Add the missing parts so they do not have to guess.')
        : T('It is hard for them to see what you did and why it mattered. That is not a problem with your experience but with the way you tell it: follow the steps of the map, one or two sentences each, and it will change a lot.'))}</p></div>`;
      // 5) Una versión más fuerte para practicar
      if (t.answer && bad.length) {
        const better = improveAnswer(t.answer, bad.map((k) => k.id), fb.misses, plang());
        html += `<div class="box better"><h4>${esc(T('✨ A stronger version to practice'))}</h4><p>${markBlanks(better)}</p>
          <p class="muted small">${esc(T('It is your answer plus what was missing. Replace each [blank] with your own facts and say it out loud.'))}</p>
          ${t.grade === undefined && !t.retried ? `<div class="row">${btn('better', T('Practice this version'), true)}</div>` : ''}</div>`;
      }
    }
    if (t.voice) html += voiceHtml(t.voice);
    html += `<div class="box good"><h4>${esc(q.src === 'custom' ? T('Your model answer') : T('Structure of a strong answer'))}</h4><p>${esc(q.outline)}</p></div>`;
    if (t.grade !== undefined) return html + gradedLine(t.grade);
    if (t.retried) return html;
    return html + `<h4 class="ask">${esc(T('How did it go? This decides when you will see this question again'))}</h4>${gradeBtns(t.sug, true)}
      ${t.answer !== undefined ? `<div class="row">${btn('retry', T('Try again'))}</div>` : ''}
      ${fb && fb.checks.length > 1 ? `<p class="muted small">${esc(T('This is a checklist of form (structure, figures, key ideas, wording), not a judge of whether your content is good or true. Use it to rehearse.'))}</p>` : ''}`;
  }

  async function grade(t: Turn, g: number, msg: BotMsg, b: HTMLButtonElement | null) {
    if (t.grade !== undefined || t.retried || !isLive(t)) return;
    t.grade = g;                                        // marcado ya: un doble clic o la tecla no lo envían dos veces
    if (b) b.disabled = true;
    try {
      const fb = t.fb;
      const stats: InterviewStats = await api.invoke('prep:iv:grade', { id: qs[t.i].id, grade: g, ...(fb && fb.checks.length > 1 ? { score: fb.score } : {}) });
      if (fb && fb.checks.length > 1) scores.push(fb.score);
      msg.update();
      c.onStats?.(stats);
      c.onGraded?.();
      next();
    } catch (e) { t.grade = undefined; if (b) b.disabled = false; c.chat.error(errMsg(e)); }
  }

  /** Otra vez la misma pregunta, con tu respuesta en la caja para mejorarla. */
  function retry(t: Turn, msg: BotMsg, text?: string) {
    if (!isLive(t) || t.grade !== undefined) return;
    t.retried = true;
    msg.update();
    const again: Turn = { i: t.i, q: t.q, hints: t.hints };
    turns.push(again);
    t.q?.update();                                     // vuelven las ayudas bajo la pregunta
    tick();
    const prefill = text ?? t.answer ?? '';
    c.chat.setMode(answerMode(), prefill);
    c.chat.focus();
    const a = prefill.indexOf('['), b = prefill.indexOf(']', a);     // con una versión con [huecos], se selecciona el primero
    if (a >= 0 && b > a) c.chat.input.setSelectionRange(a, b + 1);
    c.chat.grow();
  }

  function next() {
    const t = cur();
    if (t && t.i + 1 < qs.length) { ask(t.i + 1); return; }
    summary();
  }

  function summary() {
    active = false;
    clearInterval(timer);
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    const worst = [...misses.values()].sort((a, b) => b.n - a.n).slice(0, 3);
    const n = qs.length;
    const lvSel = sel(c.level);
    const lv = lvSel.value === '1' ? 1 : lvSel.value === '2' ? 2 : lvSel.value === '3' ? 3 : 0;   // 0 = mezcla o cualquier nivel
    const up = avg !== null && avg >= 75 && lv !== 3, down = avg !== null && avg < 50 && lv !== 1;
    const now = (m: string) => translateRendered(m, getLang()) ?? m;                               // los fallos guardados pueden estar en el idioma anterior
    c.chat.bot(() => {
      const advice = avg === null ? '' : avg >= 75 ? (lv === 3 ? T('Great work! You can handle the hardest level.') : T('Great work! Time for a harder level.'))
        : avg >= 50 ? T('Good progress. Practice again to raise your score.') : T('This is how it improves: follow the structure of a strong answer and try again.');
      return `<h3>${esc(T('Practice complete'))}</h3>
        <div class="tiles"><div class="tile"><b>${n}</b><span>${esc(T('questions'))}</span></div>${avg === null ? '' : `<div class="tile"><b>${avg}</b><span>${esc(T('average score'))}</span></div>`}</div>
        ${advice ? `<p class="verdict ${avg !== null && avg >= 75 ? 'good' : avg !== null && avg >= 50 ? 'mid' : 'low'}">${esc(advice)}</p>` : ''}
        ${worst.length ? `<h4 class="ask">${esc(T('What to work on first'))}</h4><ul class="checks">${worst.map((w) => `<li class="bad"><span>${esc(now(w.msg))}</span><span class="pts">×${w.n}</span></li>`).join('')}</ul>` : ''}
        <p class="muted small">${esc(T('The questions you rated «Again» or «Hard» come back soon; the easy ones wait longer.'))}</p>
        <div class="row">${btn('again', T('Practice again'), true)}${up ? btn('up', T('Try a harder level')) : ''}${down ? btn('down', T('Try an easier level')) : ''}</div>`;
    }, (el) => on(el, {
      again: () => void run(),
      up: () => { lvSel.value = String(lv ? lv + 1 : 3); void run(); },
      down: () => { lvSel.value = String(lv ? lv - 1 : 1); void run(); },
    }));
    c.chat.setMode(null);
    c.onEnd?.();
  }

  /** El idioma cambió: las mismas preguntas en el idioma nuevo (el chat las repinta después). */
  async function relang() {
    if (!qs.length) return;
    const ids = qs.map((q) => q.id);
    try {
      const r: ({ q: Question } | null)[] = await api.invoke('prep:iv:relang', { ids, lang: val(c.lang) });
      if (qs.length === ids.length && qs.every((q, i) => q.id === ids[i])) r.forEach((x, i) => { if (x) qs[i] = x.q; });
    } catch { /* se queda con el texto anterior */ }
  }

  const run = () => start().catch((e) => c.chat.error(errMsg(e)));
  /** Sesión nueva: se olvida la práctica en curso. */
  const reset = () => { active = false; clearInterval(timer); qs = []; turns = []; scores.length = 0; misses.clear(); };
  return { run, relang, reset, active: () => active };
}

// ═══════════════════════════ ENTREVISTA ═══════════════════════════
let ivChat: Chat;
let ivPractice: ReturnType<typeof makePractice>;
let ivStats: InterviewStats | null = null;

function ivStatsLine() {
  const s = ivStats;
  $('iv-stats').innerHTML = s ? T('To review today: <b>{due}</b> · New: <b>{fresh}</b> · Streak: <b>{streak}</b>', { due: s.due, fresh: s.fresh, streak: days(s.streak) }) : '';
}
async function ivRefreshStats() {
  try { ivStats = await api.invoke('prep:iv:state', { lang: sel('iv-lang').value }); } catch { /* sin datos todavía */ }
  ivStatsLine();
}

async function ivDocs() {
  const all: DocMeta[] = await api.invoke('prep:docs:list', 'interview');
  renderDocs($('ivd-list'), all.filter((d) => ['cv', 'job', 'iq'].includes(d.kind)), () => void ivDocs(), false);
}

/** Tu CV frente a la oferta: lo que piden y tienes, lo que falta y lo que sobra. */
async function ivGap() {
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
async function ivProgress() {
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
async function ivDefaultSend(text: string) {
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
function offerSave(chat: Chat, tab: PrepTab, text: string, kinds: [string, string][], after: () => Promise<void>, extra?: { label: () => string; run: () => void }) {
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
function ivWelcome() {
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

function initInterview() {
  const root = $('tab-interview').querySelector<HTMLElement>('.chat-main')!;
  ivChat = new Chat(root, () => ({ placeholder: () => T('Type «start» or paste your CV or a job posting'), send: ivDefaultSend }));
  ivPractice = makePractice({
    chat: ivChat, level: 'iv-level', cat: 'iv-cat', lang: 'iv-lang', count: 'iv-count', cv: 'iv-usecv',
    intro: (n) => T('Here we go: {n} questions. Answer each one below as if you were speaking; I will check the structure, the key ideas and the length.', { n }),
    onStats: (s) => { ivStats = s; ivStatsLine(); },
  });
  ivChat.setChips([
    { label: () => T('Start practice'), run: () => void ivPractice.run(), primary: true },
    { label: () => T('Compare my CV with the job'), run: () => void ivGap() },
    { label: () => T('My progress'), run: () => void ivProgress() },
    { label: () => T('Add documents'), run: () => openPanel('tab-interview', 'ivd-text') },
  ]);
  ivWelcome();
  $('tab-interview').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('interview', () => {
    ivPractice.reset(); ivChat.clear(); ivChat.setMode(null); ivWelcome(); void ivDocs(); void ivRefreshStats();
  });
  bindDocForm({ tab: 'interview', kind: 'ivd-kind', title: 'ivd-title', text: 'ivd-text', add: 'ivd-add', imp: 'ivd-import', msg: 'ivd-msg' }, async () => { await ivDocs(); await ivRefreshStats(); });
  sel('iv-lang').addEventListener('change', () => void ivRefreshStats());
  void ivDocs(); void ivRefreshStats();
}

// ═══════════════════════════ ESTUDIO ═══════════════════════════
let stChat: Chat;
let subject = '';
let libDocs: DocMeta[] = [];
const STUDY_KINDS = ['notes', 'qa', 'assignment'];

async function loadSubjects() {
  libDocs = (await api.invoke('prep:docs:list', 'study')).filter((d: DocMeta) => STUDY_KINDS.includes(d.kind));
  const subs = [...new Set(libDocs.map((d) => d.subject).filter(Boolean))].sort();
  if (subject && !subs.includes(subject)) subject = '';
  sel('st-subject').innerHTML = `<option value="">${esc(T('All subjects'))}</option>` + subs.map((s) => `<option value="${esc(s)}"${s === subject ? ' selected' : ''}>${esc(s)}</option>`).join('');
  $('stl-subjects').innerHTML = subs.map((s) => `<option value="${esc(s)}"></option>`).join('');
}

let stCounts: { due: number; fresh: number; total: number } | null = null;
async function stRefresh() {
  await loadSubjects();
  const si = $<HTMLInputElement>('stl-subject');
  if (!si.value && subject) si.value = subject;                 // los apuntes nuevos van a la materia que estás viendo
  renderDocs($('stl-list'), libDocs, () => void stRefresh());
  try { stCounts = await api.invoke('prep:st:stats', subject); } catch { stCounts = null; }
  stStatsLine();
}
function stStatsLine() {
  const s = stCounts;
  $('st-stats').innerHTML = s && s.total ? T('To review today: <b>{due}</b> · New: <b>{fresh}</b> · Cards: <b>{total}</b>', { due: s.due, fresh: s.fresh, total: s.total }) : '';
}

const notesMissing = () => `${p(T('You have no notes yet. Add them in the side panel (paste text or drop .txt, .md, .docx or .pdf files): definitions, key sentences and Q&A pairs become flashcards and quiz questions.'))}
  <div class="row">${btn('addnotes', T('Add your notes'), true)}</div>`;
const teachNotesMissing = () => `${p(T('You have no notes yet. Add them in the side panel (paste text or drop .txt, .md, .docx or .pdf files) and every heading becomes a topic you can teach.'))}
  <div class="row">${btn('addnotes', T('Add your notes'), true)}</div>`;
const wireNotes = (tabId: string, textId: string) => (el: HTMLElement) => on(el, { addnotes: () => openPanel(tabId, textId) });

// ---------- Tarjetas ----------
interface CardTurn { c: Card; n: number; of: number; tried?: string; revealed: boolean; grade?: number; msg?: BotMsg; hint?: 0 | 1 | 2 }

/** Cuánto de lo que escribiste antes de girar coincide con la respuesta (palabras con contenido en común). */
function recall(tried: string, back: string): number | null {
  const want = contentWords(back, 12);
  if (!want.length) return null;
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const got = new Set((norm(tried).match(/[\p{L}\p{N}]{5,}/gu) ?? []).map((w) => w.slice(0, 6)));
  return Math.round((100 * want.filter((w) => got.has(norm(w).slice(0, 6))).length) / want.length);
}
let deck: Card[] = [];
let cardAt = -1, cardDone = 0;
let curCard: CardTurn | null = null;

async function stcStart(cram: boolean) {
  const cards: Card[] = await api.invoke('prep:st:cards', { subject, count: 20, cram });
  if (!cards.length) {
    const total = stCounts?.total ?? 0;
    stChat.bot(() => (total ? `${p(T('Nothing due right now. Come back later or use «Cram».'))}<div class="row">${btn('cram', T('Cram: shuffle everything'), true)}</div>` : notesMissing()),
      (el) => on(el, { cram: () => void stcStart(true), addnotes: () => openPanel('tab-study', 'stl-text') }));
    return;
  }
  deck = cards; cardAt = -1; cardDone = 0;
  const n = deck.length;
  stChat.bot(() => p(cram ? T('Cram session: {n} random cards. Try to remember each answer before you flip it.', { n }) : T('{n} cards to review. Try to remember each answer before you flip it.', { n })));
  stcNext();
}

function stcNext() {
  if (++cardAt >= deck.length) { stcEnd(); return; }
  const t: CardTurn = { c: deck[cardAt], n: cardAt + 1, of: deck.length, revealed: false };
  curCard = t;
  t.msg = stChat.bot(() => cardHtml(t), (el) => {
    on(el, { flip: () => stcReveal(t), hint: () => { if (t === curCard && !t.revealed && (t.hint ?? 0) < 2) { t.hint = ((t.hint ?? 0) + 1) as 1 | 2; t.msg?.update(); } } });
    el.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((b) => (b.onclick = () => void stcGrade(t, Number(b.dataset.g))));
  }, async () => { if (t.c.hint) t.c.hint = translateRendered(t.c.hint, getLang()) ?? t.c.hint; });
  stChat.setMode(cardMode());
  stChat.focus();
}

function cardHtml(t: CardTurn) {
  const c = t.c;
  const typeName = c.type === 'def' ? T('Definition') : c.type === 'cloze' ? T('Fill in the blank') : c.type === 'topic' ? T('Explain it') : T('Question');
  const src = c.section && c.section !== c.doc ? `${c.doc} › ${c.section}` : c.doc;
  const back = c.type === 'cloze' ? esc(c.front).replace('_____', `<mark>${esc(c.back)}</mark>`) : esc(c.back);
  return `<div class="qhead"><span class="chip">${esc(typeName)}</span>
      ${c.status === 'due' ? `<span class="chip hot">${esc(T('review'))}</span>` : c.status === 'new' ? `<span class="chip">${esc(T('new'))}</span>` : ''}
      <span class="grow"></span><span class="chip">${t.n} / ${t.of}</span></div>
    <div class="fc-front">${esc(c.front)}</div>
    ${c.hint ? `<p class="muted small">💡 ${esc(c.hint)}</p>` : ''}
    ${!t.revealed && t.hint ? `<div class="box hintbox"><h4>${esc(T('Hint {n} of 2', { n: t.hint }))}</h4><p>${esc(cardHint(c.back, t.hint))}</p></div>` : ''}
    ${!t.revealed ? `<div class="row">${btn('flip', T('Show answer'), true)}${(t.hint ?? 0) < 2 ? btn('hint', T('💡 Give me a hint')) : ''}</div>`
      : `<div class="box good"><div class="fc-back">${back}</div></div>
        ${(() => { const r = t.tried ? recall(t.tried, c.back) : null; return r === null ? '' : `<p class="verdict ${r >= 70 ? 'good' : r >= 40 ? 'mid' : 'low'}">${esc(r >= 70 ? T('Great memory! You remembered {n}% of the key words.', { n: r }) : T('You remembered {n}% of the key words.', { n: r }))}</p>`; })()}
        ${t.grade === undefined ? `<h4 class="ask">${esc(T('How well did you remember it?'))}</h4>${gradeBtns(undefined, true)}` : gradedLine(t.grade)}`}
    <p class="src">📄 ${esc(src)}</p>`;
}

const cardMode = (): Mode => {
  const t = curCard;
  if (t && t.revealed) return {
    placeholder: () => T('Press 1–4 to rate how well you remembered it'),
    key: (e, text) => { if (!text.trim() && /^[1-4]$/.test(e.key)) { e.preventDefault(); void stcGrade(t, Number(e.key) - 1); return true; } return false; },
  };
  return {
    placeholder: () => T('Type what you remember, or just press Enter to flip the card'),
    send: (text) => { if (t) { stChat.me(text); t.tried = text; stcReveal(t); } },
    key: (e, text) => { if (e.key === 'Enter' && !e.shiftKey && !text.trim() && t) { e.preventDefault(); stcReveal(t); return true; } return false; },
  };
};

function stcReveal(t: CardTurn) {
  if (t.revealed || t !== curCard) return;
  t.revealed = true;
  t.msg?.update();
  stChat.setMode(cardMode());
  stChat.scroll(true);
}

async function stcGrade(t: CardTurn, g: number) {
  if (t.grade !== undefined || t !== curCard || !t.revealed) return;
  t.grade = g;
  t.msg?.update();
  try { await api.invoke('prep:st:grade', { id: t.c.id, grade: g }); } catch { /* se sigue con la siguiente */ }
  cardDone++;
  gainXp(g >= 2 ? (t.hint ? 2 : 3) : 1);                // sin pistas vale un poco más
  if (g === 0) deck.push(t.c);                          // lo que falla vuelve a salir en esta misma sesión
  stcNext();
}

function stcEnd() {
  curCard = null;
  const n = cardDone;
  stChat.bot(() => `<h3>${esc(T('Session complete'))}</h3>${p(T('{n} cards reviewed.', { n }))}
    <p class="verdict good">${esc(T('Come back tomorrow: the cards that were hard return sooner.'))}</p>
    <div class="row">${btn('quiz', T('Now take the quiz'), true)}</div>`, (el) => on(el, { quiz: () => void stqStart() }));
  stChat.setMode(null);
  void stRefresh();
}

// ---------- Cuestionario ----------
interface QuizTurn { it: QuizItem; n: number; of: number; pick?: number; msg?: BotMsg; gone?: number[]; combo?: number }
let quiz: QuizItem[] = [];
let quizAt = -1, quizOk = 0;
let combo = 0, fiftyUsed = false;                      // aciertos seguidos y comodín 50/50 (uno por cuestionario)
let curQuiz: QuizTurn | null = null;
const wrong: QuizItem[] = [];

async function stqStart() {
  quiz = await api.invoke('prep:st:quiz', { subject, n: Number(sel('stq-n').value) });
  if (!quiz.length) {
    const has = libDocs.length > 0;
    stChat.bot(() => (has ? p(T('Not enough material for a quiz yet: add more notes with definitions («X is…») or full sentences.')) : notesMissing()), wireNotes('tab-study', 'stl-text'));
    return;
  }
  quizAt = -1; quizOk = 0; wrong.length = 0; combo = 0; fiftyUsed = false;
  const n = quiz.length;
  stChat.bot(() => p(T('Quiz: {n} multiple-choice questions from your notes. Pick an answer or type its letter.', { n })) +
    p(T('You have one 50/50 lifeline, and three right answers in a row give you bonus points. Good luck!')));
  stqNext();
}

function stqNext() {
  if (++quizAt >= quiz.length) { stqEnd(); return; }
  const t: QuizTurn = { it: quiz[quizAt], n: quizAt + 1, of: quiz.length };
  curQuiz = t;
  t.msg = stChat.bot(() => quizHtml(t), (el) => {
    el.querySelectorAll<HTMLButtonElement>('.opt').forEach((b) => (b.onclick = () => stqPick(t, Number(b.dataset.i))));
    on(el, {
      next: () => { if (t === curQuiz) stqNext(); },
      fifty: () => { if (t === curQuiz && t.pick === undefined && !fiftyUsed) { fiftyUsed = true; t.gone = fiftyFifty(t.it.options.length, t.it.answer); t.msg?.update(); } },
    });
  });
  stChat.setMode(quizMode());
}

function quizHtml(t: QuizTurn) {
  const it = t.it, done = t.pick !== undefined, ok = t.pick === it.answer;
  return `<div class="qhead"><span class="chip">${esc(it.kind === 'def' ? T('Definition') : T('Fill in the blank'))}</span><span class="grow"></span><span class="chip">${t.n} / ${t.of}</span></div>
    <div class="qtext">${esc(it.prompt)}</div>
    <div class="opts">${it.options.map((o, i) => { const gone = !done && !!t.gone?.includes(i); return `<button class="opt${done && i === it.answer ? ' right' : done && i === t.pick ? ' wrong' : ''}${gone ? ' gone' : ''}" data-i="${i}" type="button"${done || gone ? ' disabled' : ''}><span class="opt-k">${'ABCD'[i] ?? i + 1}</span>${esc(o)}</button>`; }).join('')}</div>
    ${!done && t === curQuiz && !fiftyUsed && it.options.length > 2 ? `<div class="row">${btn('fifty', T('🎯 50/50 lifeline'))}</div>` : ''}
    ${done ? `${ok && (t.combo ?? 0) >= 3 ? `<p class="verdict good">${esc(T('🔥 {n} in a row! Bonus points.', { n: t.combo ?? 0 }))}</p>` : ''}
      <div class="box ${ok ? 'good' : ''}"><h4>${esc(ok ? T('Correct') : T('Not quite'))}</h4><p>${esc(it.explain)}</p><p class="src">📄 ${esc(it.source)}</p></div>
      ${t === curQuiz ? `<div class="row">${btn('next', t.n < t.of ? T('Next') : T('See result'), true)}</div>` : ''}` : ''}`;
}

const quizMode = (): Mode => {
  const t = curQuiz;
  if (t && t.pick !== undefined) return {
    placeholder: () => T('Press Enter for the next question'),
    key: (e) => { if (e.key === 'Enter' && t === curQuiz) { e.preventDefault(); stqNext(); return true; } return false; },
  };
  return {
    placeholder: () => T('Type the letter of your answer (A, B, C or D) or click it above'),
    send: (text) => {
      const k = text.trim().toLowerCase();
      const i = /^[a-d]$/.test(k) ? k.charCodeAt(0) - 97 : /^[1-4]$/.test(k) ? Number(k) - 1 : -1;
      if (t && i >= 0 && i < t.it.options.length) stqPick(t, i);
      else void stDefaultSend(text);                   // no es una letra: se busca en tus apuntes sin perder el cuestionario
    },
  };
};

function stqPick(t: QuizTurn, i: number) {
  if (t.pick !== undefined || t !== curQuiz || t.gone?.includes(i)) return;
  t.pick = i;
  const ok = i === t.it.answer;
  if (ok) { quizOk++; combo++; t.combo = combo; gainXp(5 + (combo >= 3 ? 2 : 0)); } else { wrong.push(t.it); combo = 0; gainXp(1); }
  void api.invoke('prep:st:quizResult', { cardId: t.it.cardId, ok });
  t.msg?.update();
  stChat.setMode(quizMode());
  stChat.scroll(true);
}

function stqEnd() {
  curQuiz = null;
  const ok = quizOk, n = quiz.length, bad = [...wrong];
  if (n && ok === n) celebrate();
  stChat.bot(() => `<h3>${esc(T('Quiz complete'))}</h3>${scoreBar(ok, n)}
    ${bad.length ? `<h4 class="ask">${esc(T('Review these'))}</h4>${bad.map((w) => `<div class="passage"><b>${esc(w.prompt)}</b>${esc(w.explain)}<div class="src">📄 ${esc(w.source)}</div></div>`).join('')}` : p(T('Perfect score!'))}
    <div class="row">${btn('cards', T('Review the flashcards'), true)}${btn('again', T('Another quiz'))}</div>`,
  (el) => on(el, { cards: () => void stcStart(false), again: () => void stqStart() }));
  stChat.setMode(null);
}

// ---------- Preguntar a tus apuntes y desglosar tareas ----------
const passageHtml = (ps: Passage, stems: string[]) => `<div class="passage"><b>${esc(ps.doc)}${ps.heading ? ' › ' + esc(ps.heading) : ''}</b>${highlight(ps.snippet, stems)}
  ${ps.text.length > ps.snippet.length + 20 ? `<details><summary>${esc(T('Show the whole passage'))}</summary><p>${highlight(ps.text, stems)}</p></details>` : ''}</div>`;

async function stAsk(q: string) {
  try {
    const r: { hits: Passage[]; stems: string[] } = await api.invoke('prep:st:ask', { q, subject });
    stChat.bot(() => (r.hits.length ? `<p class="muted small">${esc(T('The passages of your notes that best match your question:'))}</p>${r.hits.map((h) => passageHtml(h, r.stems)).join('')}
        <div class="row">${btn('explain', T('✨ Explain it simply (AI)'))}</div>`
      : libDocs.length ? p(T('Nothing found in your notes. Try other words, or add more notes in the Library.')) : notesMissing()),
    (el) => on(el, { addnotes: () => openPanel('tab-study', 'stl-text'), explain: (b) => void stExplain(q, b) }));
  } catch (e) { stChat.error(errMsg(e)); }
}

/** La IA explica con palabras sencillas lo que dicen tus apuntes sobre la pregunta (solo se envían esos fragmentos). */
async function stExplain(q: string, b: HTMLButtonElement) {
  b.disabled = true;
  let r: { text: string; sources: string[] } | null = null, err = '';
  const msg = stChat.bot(() => (err ? `<p class="error">${esc(err)}</p>` : !r ? `<p class="muted">${esc(T('✨ Thinking about how to explain it…'))}</p>`
    : `<h4 class="ask">${esc(T('✨ In simple words'))}</h4>${r.text.split(/\n+/).filter(Boolean).map((x) => p(x.replace(/^\s*[-*•]\s*/, '• '))).join('')}
      <p class="src">📄 ${r.sources.map((s, i) => `[${i + 1}] ${esc(s)}`).join(' · ')}</p>
      <p class="muted small">${esc(T('Sent to your AI provider: your question and these excerpts from your notes.'))}</p>`));
  try { r = await api.invoke('prep:ai:explain', { q, subject }); } catch (e) { err = errMsg(e); }
  msg.update();
  b.disabled = false;
}

async function stDefaultSend(text: string) {
  stChat.me(text);
  if (words(text) >= 60) {
    offerSave(stChat, 'study', text, [['notes', T('Notes')], ['qa', T('Q&A')], ['assignment', T('Assignment')]], () => stRefresh(),
      { label: () => T('Break it down as an assignment'), run: () => void stBreakdown(text) });
    return;
  }
  await stAsk(text);
}

const assignMode = (): Mode => ({
  placeholder: () => T('Paste the assignment or exam questions and press Enter'),
  send: (text) => { stChat.me(text); stChat.setMode(null); void stBreakdown(text); },
});

function stAssignPrompt() {
  const saved = libDocs.filter((d) => d.kind === 'assignment');
  stChat.bot(() => `${p(T('Paste the assignment or the exam questions below and I will break them down: how to structure each answer, which ideas from your notes to cover and where to find them. I will not write the answer for you.'))}
    ${saved.length ? `<p class="muted small">${esc(T('Or pick a saved assignment:'))}</p><div class="row">${saved.map((d, i) => btn('a' + i, d.title)).join('')}</div>` : ''}`,
  (el) => {
    const acts: Record<string, () => void> = {};
    saved.forEach((d, i) => (acts['a' + i] = async () => {
      const doc = await api.invoke('prep:docs:get', d.id);
      stChat.me(d.title);
      stChat.setMode(null);
      if (doc?.text) void stBreakdown(doc.text);
    }));
    on(el, acts);
  });
  stChat.setMode(assignMode());
  stChat.focus();
}

async function stBreakdown(text: string) {
  try {
    const items: AssignItem[] = await api.invoke('prep:st:assign', { text, subject });
    const cov: (Coverage | null)[] = items.map(() => null);
    const msg = stChat.bot(() => (items.length ? items.map((it, i) => `<div class="item-card">
        <h3>${esc(it.n)}. ${esc(it.text)}</h3>
        <div class="box"><h4>${esc(T('How to structure your answer'))}</h4><ol>${it.shape.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>
        ${it.ideas.length ? `<div class="box"><h4>${esc(T('Ideas to cover'))}</h4>${tags(it.ideas)}</div>` : ''}
        <div class="box"><h4>${esc(T('Where to look in your notes'))}</h4>${it.passages.length ? it.passages.map((ps) => passageHtml(ps, it.ideas.map(stemW))).join('')
          : `<p class="muted">${esc(T('No passage found. Add your notes in the Library to get pointers here.'))}</p>`}</div>
        ${it.ideas.length ? `<div class="row">${btn('d' + i, T('Check my draft against these ideas'))}</div>` : ''}
        ${cov[i] ? covHtml(cov[i]!) : ''}</div>`).join('') : p(T('I could not find questions in that text. Number them (1., 2., …) or put each one on its own line.'))),
    (el) => {
      const acts: Record<string, () => void> = {};
      items.forEach((it, i) => (acts['d' + i] = () => {
        stChat.bot(() => p(T('Paste or write your draft for question {n} below and I will check which ideas it covers.', { n: it.n })));
        stChat.setMode({
          placeholder: () => T('Your draft for question {n}…', { n: it.n }),
          send: async (draft) => {
            stChat.me(draft);
            stChat.setMode(null);
            const c: Coverage = await api.invoke('prep:st:check', { answer: draft, ideas: it.ideas });
            stChat.bot(() => covHtml(c));
            cov[i] = c; msg.update();
          },
        });
        stChat.focus();
      }));
      on(el, acts);
    });
  } catch (e) { stChat.error(errMsg(e)); }
}

/** Bienvenida de Estudio y el inicio de la sesión: pegas tus apuntes y empiezan las tarjetas. */
function stWelcome() {
  stChat.bot(() => `<h3>${esc(T('Study with your notes'))}</h3>
    ${p(T('Ask me anything about your notes and I will find the passages that answer it. I can also quiz you with flashcards and multiple-choice questions made from them, or break down an assignment.'))}
    ${p(T('Flashcards have hints, the quiz has a 50/50 lifeline and streak bonuses, and I can explain your notes in simple words.'))}`);
  const fields: SetupField[] = [
    { key: 'subject', label: () => T('Subject or exam (optional)'), placeholder: () => T('E.g. Biology, final exam') },
    { key: 'notes', kind: 'notes', rows: 4, label: () => T('Your notes'), placeholder: () => T('Paste your notes or the material of the test (you can also drop files in the side panel)') },
  ];
  sessionSetup(stChat, {
    tab: 'study', fields,
    title: () => T('Start a study session'),
    intro: () => T('Paste the notes of the subject or test you are preparing and press «Start session»: I will turn them into flashcards straight away.'),
    startLabel: () => T('▶ Start session'),
    start: async (vals) => {
      const subj = (vals.subject ?? '').trim();
      const saved = await saveFields('study', fields, vals, subj);
      await stRefresh();
      if (!libDocs.length) return T('There are no notes in this session yet: paste some above in a new session or add them in the side panel.');
      void stcStart(false);
      return saved.length ? T('Using in this session: {list}.', { list: saved.map((d) => d.title).join(', ') }) : T('Using the notes already in this session.');
    },
  });
}

function initStudy() {
  const root = $('tab-study').querySelector<HTMLElement>('.chat-main')!;
  stChat = new Chat(root, () => ({ placeholder: () => T('Ask your notes anything, e.g. how do muscle cells get their energy?'), send: stDefaultSend }));
  stChat.setChips([
    { label: () => T('Review flashcards'), run: () => void stcStart(false), primary: true },
    { label: () => T('Take a quiz'), run: () => void stqStart() },
    { label: () => T('Cram: shuffle everything'), run: () => void stcStart(true) },
    { label: () => T('Break down an assignment'), run: () => stAssignPrompt() },
    { label: () => T('Add notes'), run: () => openPanel('tab-study', 'stl-text') },
  ]);
  stWelcome();
  $('tab-study').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('study', () => {
    curCard = null; curQuiz = null; deck = []; subject = '';
    stChat.clear(); stChat.setMode(null); stWelcome(); void stRefresh();
  });
  bindDocForm({ tab: 'study', kind: 'stl-kind', title: 'stl-title', subject: 'stl-subject', text: 'stl-text', add: 'stl-add', imp: 'stl-import', msg: 'stl-msg' }, () => stRefresh());
  sel('st-subject').addEventListener('change', (e) => {
    subject = (e.target as HTMLSelectElement).value;
    curCard = null; curQuiz = null; stChat.setMode(null);      // otra materia: tarjetas y cuestionario empiezan de cero
    const s = subject;
    stChat.bot(() => p(s ? T('Now studying: {s}.', { s }) : T('Now studying: all subjects.')));
    void stRefresh();
  });
  void stRefresh();
}

// ═══════════════════════════ ENSEÑAR ═══════════════════════════
let tcChat: Chat;
let tcSubject = '';
let tcHasNotes = false;
let tcTopics: LessonTopic[] = [];
let tcLast: { plan: LessonPlan; markdown: string; args: TcArgs } | null = null;
interface TcArgs { subject: string; topic: string; minutes: number; audience: string }
const audName = (a: string) => (a === 'beginners' ? T('Beginners') : a === 'advanced' ? T('Advanced') : T('General audience'));
const tcArgs = (topic?: string): TcArgs => ({ subject: tcSubject, topic: topic ?? sel('tc-topic').value, minutes: Number(sel('tc-min').value), audience: sel('tc-aud').value });

async function tcLoad() {
  await loadSubjects();                              // la lista de materias (sugerencias) que comparte con Estudio
  // Los apuntes de la sesión de Enseñar (cada pestaña tiene su sesión)
  const docs = (await api.invoke('prep:docs:list', 'teach') as DocMeta[]).filter((d) => d.kind === 'notes' || d.kind === 'qa');
  tcHasNotes = docs.length > 0;
  const subs = [...new Set(docs.map((d) => d.subject).filter(Boolean))].sort();
  if (tcSubject && !subs.includes(tcSubject)) tcSubject = '';
  sel('tc-subject').innerHTML = `<option value="">${esc(T('All subjects'))}</option>` + subs.map((s) => `<option value="${esc(s)}"${s === tcSubject ? ' selected' : ''}>${esc(s)}</option>`).join('');
  tcTopics = await api.invoke('prep:teach:topics', tcSubject);
  const ts = sel('tc-topic'), keep = ts.value;
  ts.innerHTML = `<option value="">${esc(T('The whole subject'))}</option>` + tcTopics.map((t) => `<option value="${esc(t.id)}">${esc(t.heading)} · ${esc(t.doc)}</option>`).join('');
  ts.value = tcTopics.some((t) => t.id === keep) ? keep : '';
  renderDocs($('tcn-list'), docs, () => void tcLoad());
  const si = $<HTMLInputElement>('tcn-subject');
  if (!si.value && tcSubject) si.value = tcSubject;  // los apuntes nuevos van a la materia que estás viendo
  $('tc-stats').innerHTML = tcTopics.length ? T('<b>{n}</b> topics in your notes', { n: tcTopics.length }) : '';
}

/** El tema de tus apuntes que más se parece a lo que escribiste (por palabras en común con su título). */
function matchTopic(text: string): LessonTopic | null {
  const ws = new Set((normW(text).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2).map(stemW));
  let best: LessonTopic | null = null, top = 0;
  for (const t of tcTopics) {
    const hw = (normW(t.heading).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2).map(stemW);
    const score = hw.filter((w) => ws.has(w)).length / Math.max(1, Math.sqrt(hw.length));
    if (score > top) { top = score; best = t; }
  }
  return top > 0 ? best : null;
}

async function tcPlan(args: TcArgs) {
  try {
    let r: { plan: LessonPlan; markdown: string } = await api.invoke('prep:teach:plan', args);
    tcLast = { ...r, args };
    let msgTxt = '';
    tcChat.bot(() => planHtml(r.plan), (el) => {
      const say = (t: string) => { msgTxt = t; const m = el.querySelector('[data-msg]'); if (m) m.textContent = t; };
      on(el, {
        copy: async () => { try { await api.invoke('clipboard:copy', r.markdown); say(T('Copied.')); } catch (e) { say(errMsg(e)); } },
        save: async (b) => { try { const f = await busy(b, () => api.invoke('prep:teach:save', args) as Promise<string | null>); if (f) say(T('Saved to {path}', { path: f })); } catch (e) { say(errMsg(e)); } },
        rehearse: () => { tcChat.setMode(null); tcChat.focus(); },
      });
      if (msgTxt) say(msgTxt);
    }, async () => { r = await api.invoke('prep:teach:plan', args); if (tcLast?.args === args) tcLast = { ...r, args }; });
    tcChat.setMode(null);
  } catch (e) {
    const m = errMsg(e);
    tcChat.bot(() => (tcTopics.length ? p(m) : teachNotesMissing()), wireNotes('tab-teach', 'tcn-text'));
  }
}

function planHtml(pl: LessonPlan) {
  const fit = pl.fit.verdict === 'long' ? T('Your notes for this topic take about {a} minutes to explain, and you have {b} for the explanation: choose a narrower topic or a longer class.', { a: pl.fit.spoken, b: pl.fit.direct })
    : pl.fit.verdict === 'short' ? (pl.fit.spoken < 2 ? T('Your notes cover less than 2 minutes of the {b} you have for the explanation: add examples or activities to your notes, or choose a wider topic.', { b: pl.fit.direct })
      : T('Your notes cover about {a} minutes of the {b} you have for the explanation: add examples or activities to your notes, or choose a wider topic.', { a: pl.fit.spoken, b: pl.fit.direct }))
    : T('Your notes fit the {b} minutes of explanation (about {a} minutes of talking).', { a: pl.fit.spoken, b: pl.fit.direct });
  return `<h3>${esc(pl.title)}</h3>
    <div class="qhead"><span class="chip">${esc(T('{n} min', { n: pl.minutes }))}</span><span class="chip">${esc(audName(pl.audience))}</span>${pl.subject ? `<span class="chip hot">${esc(pl.subject)}</span>` : ''}</div>
    <p class="flow-title">${esc(T('🕒 Your class at a glance'))}</p>${timelineHtml(pl.steps.map((s) => ({ label: s.phase, min: s.minutes })))}
    <p class="muted small">${esc(fit)} ${esc(T('This plan is built from your notes with fixed rules: adapt it to your class.'))}</p>
    <div class="box good"><h4>${esc(T('Objectives'))}</h4><p class="muted small">${esc(T('By the end of the lesson, students will be able to:'))}</p>${bullets(pl.objectives)}</div>
    ${pl.steps.map((s, i) => { const say = sayIt(s.phase); return `<div class="item-card"><h3>${i + 1}. ${esc(s.phase)} · ${esc(T('{n} min', { n: s.minutes }))}</h3>${bullets(s.points)}
      ${say.length ? `<details class="tip say"><summary>${esc(T('💬 What you could say'))}</summary>${bullets(say)}</details>` : ''}</div>`; }).join('')}
    ${pl.vocabulary.length ? `<div class="box"><h4>${esc(T('Vocabulary'))}</h4><ul>${pl.vocabulary.map((v) => `<li><b>${esc(v.term)}</b>: ${esc(v.def)}</li>`).join('')}</ul></div>` : ''}
    ${pl.checks.length ? `<div class="box"><h4>${esc(T('Questions to ask during the lesson'))}</h4>${pl.checks.map((c) => `<details class="tip"><summary>${esc(c.q)}</summary><p>${esc(c.a)}</p></details>`).join('')}</div>` : ''}
    ${pl.exit.length ? `<div class="box"><h4>${esc(T('Exit ticket'))}</h4>${pl.exit.map((q, i) => `<p><b>${i + 1}. ${esc(q.q)}</b></p>${bullets(q.options.map((o, j) => `${'abcd'[j] ?? j + 1}) ${o}${j === q.answer ? ' ✓' : ''}`))}`).join('')}</div>` : ''}
    ${pl.studentQs.length ? `<div class="box"><h4>${esc(T('Questions students may ask'))}</h4>${bullets(pl.studentQs)}</div>` : ''}
    ${pl.homework.length ? `<div class="box"><h4>${esc(T('Follow-up tasks'))}</h4>${bullets(pl.homework)}</div>` : ''}
    <div class="box"><h4>${esc(T('Sources'))}</h4>${bullets(pl.sources)}</div>
    <div class="row">${btn('copy', T('Copy as Markdown'), true)}${btn('save', T('Save as file…'))}${btn('rehearse', T('Rehearse the explanation'))}<span class="muted small" data-msg></span></div>`;
}

/** Lo que escribes en Enseñar: un tema corto prepara una clase; una explicación larga (con un plan ya hecho) se compara con tus apuntes. */
async function tcDefaultSend(text: string, voice?: VoiceReport) {
  tcChat.me(text, !!voice);
  if (tcLast && words(text) >= 25) {
    const ideas = tcLast.plan.ideas;
    const c: Coverage = await api.invoke('prep:st:check', { answer: text, ideas });
    tcChat.bot(() => `<h4 class="ask">${esc(T('Your explanation against your notes'))}</h4>${covHtml(c)}${voice ? voiceHtml(voice) : ''}`);
    gainXp(Math.round(c.pct / 10) + (voice ? 3 : 0));
    if (c.pct >= 80) celebrate();
    return;
  }
  if (!tcTopics.length) { tcChat.bot(teachNotesMissing, wireNotes('tab-teach', 'tcn-text')); return; }
  const t = matchTopic(text);
  if (t) sel('tc-topic').value = t.id;
  const heading = t?.heading ?? '';
  if (!t) tcChat.bot(() => p(T('I did not find that topic in your notes, so I will plan the whole subject. Pick a topic in the side panel to narrow it down.')));
  else tcChat.bot(() => p(T('Preparing a class on «{t}».', { t: heading })));
  await tcPlan(tcArgs(t?.id ?? ''));
}

/** Un «alumno» te hace las preguntas del plan: respondes como en clase y ves una buena respuesta sacada de tus apuntes. */
async function tcStudents() {
  if (!tcLast) { tcChat.bot(() => p(T('Prepare a class first: then a student will ask you questions about it.'))); return; }
  const plan = tcLast.plan, subj = tcLast.args.subject;
  const items: { q: string; a?: string }[] = [...plan.checks.map((c) => ({ q: c.q, a: c.a })), ...plan.studentQs.map((q) => ({ q }))].slice(0, 6);
  if (!items.length) { tcChat.bot(() => p(T('Your notes are too short to make up student questions. Add more notes and prepare the class again.'))); return; }
  const pcts: number[] = [];
  tcChat.bot(() => p(T('Let us rehearse the class! I am a student and I will ask you {n} questions. Answer as you would in class; after each one I will show you a good answer from your notes.', { n: items.length })));
  const ask = (i: number) => {
    const it = items[i];
    let shown = false;
    const msg = tcChat.bot(() => `<p class="step-n">${esc(T('Question {a} of {b}', { a: i + 1, b: items.length }))}</p>
      <p>${esc(T('🙋 A student asks:'))}</p><div class="qtext">${esc(it.q)}</div>
      ${shown ? '' : `<div class="row">${btn('show', T('Show me a good answer'))}${btn('skip', T('Skip'))}</div>`}`,
    (el) => on(el, { show: () => { if (!shown) void answer(''); }, skip: () => { if (!shown) { shown = true; msg.update(); next(); } } }));
    const answer = async (text: string, voice?: VoiceReport) => {
      if (shown) return;
      shown = true; msg.update();
      tcChat.setMode(null);
      let good = it.a ?? '';
      if (!good) { try { const r: { hits: Passage[] } = await api.invoke('prep:st:ask', { q: it.q, subject: subj }); good = r.hits[0]?.snippet ?? ''; } catch { /* sin pasaje */ } }
      const c: Coverage | null = text && good ? await api.invoke('prep:st:check', { answer: text, ideas: contentWords(good) }) : null;
      if (c && c.words >= 3) { pcts.push(c.pct); gainXp(1 + Math.round(c.pct / 20)); }
      tcChat.bot(() => `${c && c.words >= 3 ? covHtml(c) : ''}
        <div class="box good"><h4>${esc(T('A good answer from your notes'))}</h4><p>${esc(good || T('Your notes do not answer this one: it is a good question to prepare before class.'))}</p></div>
        ${voice ? voiceHtml(voice) : ''}
        <div class="row">${btn('next', i + 1 < items.length ? T('Next question') : T('Finish'), true)}</div>`, (el) => on(el, { next: () => next() }));
    };
    tcChat.setMode({
      placeholder: () => T('Answer the student as you would in class…'),
      send: (text) => { tcChat.me(text); void answer(text); },
      voice: { lang: () => getLang(), onResult: (text, rep) => { tcChat.me(text, true); void answer(text, rep); } },
    });
    tcChat.focus();
    let moved = false;
    const next = () => { if (moved) return; moved = true; if (i + 1 < items.length) ask(i + 1); else end(); };
  };
  const end = () => {
    tcChat.setMode(null);
    const avg = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
    if (avg !== null && avg >= 70) celebrate();
    tcChat.bot(() => `<h3>${esc(T('Class rehearsal complete'))}</h3>
      ${avg === null ? '' : `<div class="tiles"><div class="tile"><b>${pcts.length}</b><span>${esc(T('questions answered'))}</span></div><div class="tile"><b>${avg}%</b><span>${esc(T('of the key ideas covered'))}</span></div></div>`}
      <p class="verdict ${avg === null ? '' : avg >= 70 ? 'good' : avg >= 40 ? 'mid' : 'low'}">${esc(avg !== null && avg >= 70 ? T('You are ready for the class!') : T('Read the good answers again and try once more: each round you will remember more.'))}</p>
      <div class="row">${btn('again', T('Practice again'), true)}</div>`, (el) => on(el, { again: () => void tcStudents() }));
  };
  ask(0);
}

/** Bienvenida de Enseñar y el inicio de la sesión: pegas lo que vas a enseñar y se prepara la clase. */
function tcWelcome() {
  tcChat.bot(() => `<h3>${esc(T('Prepare a class'))}</h3>
    ${p(T('Tell me a topic from your notes, or choose one in the side panel, and I will build a lesson plan: objectives, a minute-by-minute plan, questions to ask, an exit ticket and follow-up tasks. Then you can rehearse your explanation here.'))}
    ${p(T('Each step of the plan comes with phrases you could say, and a student can ask you questions so you practice answering them. You can rehearse by voice too.'))}`);
  const fields: SetupField[] = [
    { key: 'subject', label: () => T('Subject (optional)'), placeholder: () => T('E.g. Biology') },
    { key: 'notes', kind: 'notes', rows: 4, label: () => T('What you are going to teach'), placeholder: () => T('Paste your notes about the topic (titles like «# Photosynthesis» become topics)') },
  ];
  sessionSetup(tcChat, {
    tab: 'teach', fields,
    title: () => T('Start a class session'),
    intro: () => T('Paste the notes of the class you are going to give and press «Start session»: I will prepare the lesson plan straight away.'),
    startLabel: () => T('▶ Start session'),
    start: async (vals) => {
      const subj = (vals.subject ?? '').trim();
      const saved = await saveFields('teach', fields, vals, subj);
      await tcLoad();
      if (!tcHasNotes) return T('There are no notes in this session yet: paste some above in a new session or add them in the side panel.');
      void tcPlan(tcArgs(''));
      return saved.length ? T('Using in this session: {list}.', { list: saved.map((d) => d.title).join(', ') }) : T('Using the notes already in this session.');
    },
  });
}

function initTeach() {
  const root = $('tab-teach').querySelector<HTMLElement>('.chat-main')!;
  tcChat = new Chat(root, () => ({
    placeholder: () => (tcLast ? T('Explain the topic to rehearse it, or type another topic') : T('Type a topic from your notes, e.g. photosynthesis')),
    send: (text) => tcDefaultSend(text),
    voice: { lang: () => getLang(), onResult: (text, rep) => tcDefaultSend(text, rep) },
  }));
  tcChat.setChips([
    { label: () => T('Prepare the class'), run: () => void tcPlan(tcArgs()), primary: true },
    { label: () => T('Rehearse the explanation'), run: () => { tcChat.bot(() => p(tcLast ? T('Explain the topic below as you would to the class and I will tell you which ideas from your notes you covered.') : T('Prepare a class first, then rehearse your explanation here.'))); tcChat.focus(); } },
    { label: () => T('Practice student questions'), run: () => void tcStudents() },
    { label: () => T('Add notes'), run: () => openPanel('tab-teach', 'tcn-text') },
  ]);
  tcWelcome();
  $('tab-teach').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('teach', () => {
    tcLast = null; tcSubject = '';
    tcChat.clear(); tcChat.setMode(null); tcWelcome(); void tcLoad();
  });
  $('tc-go').onclick = () => void tcPlan(tcArgs());
  sel('tc-subject').addEventListener('change', (e) => { tcSubject = (e.target as HTMLSelectElement).value; void tcLoad(); });
  bindDocForm({ tab: 'teach', kind: 'tcn-kind', title: 'tcn-title', subject: 'tcn-subject', text: 'tcn-text', add: 'tcn-add', imp: 'tcn-import', msg: 'tcn-msg' }, () => tcLoad());
  void tcLoad();
}

// ═══════════════════════════ COACH ═══════════════════════════
let coChat: Chat;
let coPractice: ReturnType<typeof makePractice>;
const spark = (vals: number[], max: number, label: string) => `<div class="spark" title="${esc(label)}">${vals.map((v) => `<i style="height:${Math.max(6, Math.round((Math.min(v, max) / max) * 100))}%" title="${v}"></i>`).join('')}</div>`;
const tipBoxes = (t: CoachTips) => `${t.work.length ? `<div class="box"><h4>${esc(T('To work on'))}</h4>${bullets(t.work)}</div>` : ''}${t.good.length ? `<div class="box good"><h4>${esc(T('Already working well'))}</h4>${bullets(t.good)}</div>` : ''}`;

async function coHabits() {
  let o: CoachOverview = await api.invoke('prep:coach:overview');
  coChat.bot(() => habitsHtml(o), undefined, async () => { o = await api.invoke('prep:coach:overview'); });
}

function habitsHtml(o: CoachOverview) {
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
async function coAgenda(text: string) {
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

function agendaHtml(pl: AgendaPlan) {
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

function initCoach() {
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
  $('tab-coach').querySelector<HTMLButtonElement>('.new-session')!.onclick = () => void newSession('coach', () => {
    coPractice.reset(); coChat.clear(); coChat.setMode(null); coWelcome();
  });
}

/** Bienvenida de Coach y el inicio de la sesión: el objetivo y los temas de tu próxima reunión. */
function coWelcome() {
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

// ═══════════════════════════ INICIO Y CAMBIO DE IDIOMA ═══════════════════════════
const chats = () => [ivChat, stChat, tcChat, coChat];
/** app.ts avisa con «langchange» cuando el idioma ya está puesto: todo se repinta sin perder lo que estás haciendo. */
async function languageChanged() {
  ivStatsLine(); stStatsLine(); renderXp();
  await Promise.allSettled([ivPractice.relang(), coPractice.relang(), loadSubjects(), tcLoad(), ivDocs(), stRefresh()]);
  await Promise.allSettled(chats().map((c) => c.relang()));
}

export function initPrep() {
  renderXp();
  initPanels();
  initInterview();
  initStudy();
  initTeach();
  initCoach();
  document.querySelector('nav button[data-tab="interview"]')!.addEventListener('click', () => { void ivRefreshStats(); void ivDocs(); });
  document.querySelector('nav button[data-tab="study"]')!.addEventListener('click', () => void stRefresh());
  document.querySelector('nav button[data-tab="teach"]')!.addEventListener('click', () => void tcLoad());
  window.addEventListener('langchange', () => void languageChanged());
  window.addEventListener('resize', () => document.querySelectorAll<HTMLElement>('.chat-tab.panel-open').forEach((t) => { if (narrow()) setPanel(t, false, false); }));
}
