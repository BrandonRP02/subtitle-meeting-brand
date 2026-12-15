// Práctica de preguntas (Entrevista y Coach › Ensayar): pregunta, ayudas, respuesta escrita o por voz, evaluación y repaso.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../../shared';
import { getLang, T, translateRendered } from '../../i18n';
import { Chat, esc, type BotMsg, type Mode } from '../chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from '../guide';
import type { VoiceReport } from '../voice';
import { $, api, barsHtml, btn, catName, celebrate, checkHelp, checkTitle, errMsg, flowHtml, gainXp, gradeBtns, gradedLine, howToAnswer, levelName, markBlanks, mmss, on, p, ringHtml, sel, tags, voiceHtml, words } from './common';

// ═══════════════════════════ PRÁCTICA DE PREGUNTAS (Entrevista y Coach › Ensayar) ═══════════════════════════
export interface PracticeCfg {
  chat: Chat; level: string; cat: string; lang: string; count: string;
  /** Casilla del panel que permite enviar tu CV y la oferta al pedir ejemplos con IA. */
  cv?: string;
  intro: (n: number) => string;
  onStats?: (s: InterviewStats) => void; onGraded?: () => void; onEnd?: () => void;
}
export interface Turn { i: number; answer?: string; fb?: Feedback; sug?: number; grade?: number; skipped?: boolean; retried?: boolean; secs?: number; q?: BotMsg; fbMsg?: BotMsg; hints?: number; voice?: VoiceReport }
export interface Ex { label: string; text: string }

export function makePractice(c: PracticeCfg) {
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
