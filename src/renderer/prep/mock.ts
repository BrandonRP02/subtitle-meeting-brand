// Entrevista simulada: preguntas seguidas con tiempo, sin ayudas, y un informe final (también en PDF).
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../../shared';
import { getLang, T, translateRendered } from '../../i18n';
import { Chat, esc, type BotMsg, type Mode } from '../chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from '../guide';
import type { VoiceReport } from '../voice';
import { $, api, barsHtml, btn, bullets, busy, celebrate, checkHelp, checkTitle, errMsg, gainXp, mmss, on, p, ringHtml, sel, toast, words } from './common';
import { ivChat, ivPractice, ivRefreshStats } from './interview';

// ═══════════════════════════ ENTREVISTA SIMULADA ═══════════════════════════
// Como una entrevista real: preguntas seguidas con tiempo límite, sin ayudas y sin ver la nota hasta el final. Al terminar,
// un informe con la nota global, cada pregunta, tu voz, lo que más mejorar y lo que ya haces bien (se puede guardar en PDF).
export interface MockTurn { q: Question; answer?: string; voice?: VoiceReport; fb?: Feedback; sug?: number; secs: number; timedOut?: boolean }
export interface MockResult { turns: MockTurn[]; overall: number; at: number; limit: number }
export const MOCK_LIMIT = 120;                                   // segundos por pregunta
export let mockStop: (() => void) | null = null;
export const ivLang = (): L => { const v = sel('iv-lang').value; return v === 'en' || v === 'es' ? v : getLang(); };

export function mockIntro() {
  if (mockStop) return;
  const n = Number(sel('iv-count').value) || 10;
  ivChat.bot(() => `<div class="mock-card"><h3>${esc(T('🎤 Mock interview'))}</h3>
    ${p(T('A full interview, like the real one: {n} questions from basic to advanced, {m} minutes for each one, no hints and no score until the end.', { n, m: MOCK_LIMIT / 60 }))}
    ${bullets([T('Answer each question out loud with the microphone (recommended) or by writing.'), T('When the time is up, what you have is saved and the next question comes.'), T('At the end you get a full report with your score, your voice and what to improve, which you can save as PDF.')])}
    <div class="row">${btn('go', T('▶ Start the mock interview'), true)}</div></div>`,
  (el) => on(el, { go: (b) => { b.disabled = true; void runMock(); } }));
}

export async function runMock() {
  ivPractice.reset();
  const r: { questions: Question[] } = await api.invoke('prep:iv:start', { level: 'mix', cat: 'all', lang: sel('iv-lang').value, count: Number(sel('iv-count').value) || 10 });
  const qs = r.questions;
  if (!qs.length) { ivChat.error(T('No questions match. Add your CV or a job posting under «My documents», or choose another type.')); return; }
  const turns: MockTurn[] = [];
  let timer = 0, t0 = 0, cur: MockTurn | null = null, qMsg: BotMsg | null = null, stopped = false;
  mockStop = () => { stopped = true; clearInterval(timer); mockStop = null; ivChat.setMode(null); };
  const left = () => Math.max(0, MOCK_LIMIT - Math.floor((Date.now() - t0) / 1000));

  const ask = (i: number) => {
    if (stopped) return;
    if (i >= qs.length) { void finish(); return; }
    const t: MockTurn = { q: qs[i], secs: 0 };
    cur = t; turns.push(t); t0 = Date.now();
    qMsg = ivChat.bot(() => {
      const done = t.answer !== undefined || t.timedOut;
      return `<div class="qhead"><span class="chip hot">${esc(T('🎤 Mock interview'))}</span><span class="chip">${i + 1} / ${qs.length}</span><span class="grow"></span>
        <span class="mock-clock" data-clock>${done ? mmss(t.secs) : mmss(left())}</span></div>
        <div class="qtext">${esc(t.q.text)}</div>
        ${done ? `<p class="muted small">${esc(t.answer ? T('✓ Answer saved ({t}).', { t: mmss(t.secs) }) : T('⏰ Time is up: no answer.'))}</p>`
          : `<div class="mock-bar"><i data-bar style="width:${(100 * left()) / MOCK_LIMIT}%"></i></div><p class="muted small">${esc(T('No hints here: answer as you would in the real interview. The microphone is the best way to practice.'))}</p>`}`;
    });
    ivChat.setMode({
      placeholder: () => T('Your answer (or press the microphone and say it)…'),
      send: (text) => void answer(t, text),
      voice: { lang: ivLang, onResult: (text, rep) => answer(t, text, rep) },
    });
    ivChat.focus();
    clearInterval(timer);
    timer = window.setInterval(() => {
      const l = left();
      const clock = qMsg?.el.querySelector('[data-clock]'), bar = qMsg?.el.querySelector<HTMLElement>('[data-bar]');
      if (clock) { clock.textContent = mmss(l); clock.classList.toggle('late', l <= 15); }
      if (bar) bar.style.width = `${(100 * l) / MOCK_LIMIT}%`;
      if (l <= 0) timeUp(t);
    }, 500);
  };

  const timeUp = (t: MockTurn) => {
    clearInterval(timer);
    if (t !== cur || t.answer !== undefined) return;
    t.timedOut = true;
    if (ivChat.recording) {                                            // lo grabado se transcribe y se guarda como respuesta
      void ivChat.stopRecording().then(() => { if (t.answer === undefined && !stopped) { t.secs = MOCK_LIMIT; qMsg?.update(); ask(turns.length); } });
      return;
    }
    const typed = ivChat.input.value.trim();
    if (typed) { ivChat.input.value = ''; void answer(t, typed); return; }
    t.secs = MOCK_LIMIT;
    qMsg?.update();
    ivChat.setMode({ placeholder: () => T('Next question…') });
    setTimeout(() => ask(turns.length), 900);
  };

  const answer = async (t: MockTurn, text: string, voice?: VoiceReport) => {
    if (t !== cur || t.answer !== undefined || stopped) return;
    clearInterval(timer);
    t.answer = text; t.voice = voice; t.secs = Math.min(MOCK_LIMIT, Math.floor((Date.now() - t0) / 1000));
    ivChat.me(text, !!voice);
    qMsg?.update();
    ivChat.setMode({ placeholder: () => T('Next question…') });
    try { const r2: { feedback: Feedback; grade: number } = await api.invoke('prep:iv:evaluate', { id: t.q.id, answer: text }); t.fb = r2.feedback; t.sug = r2.grade; } catch { /* sin nota */ }
    setTimeout(() => ask(turns.length), 700);
  };

  const finish = async () => {
    mockStop = null;
    clearInterval(timer);
    ivChat.setMode(null);
    // Se registra en tu progreso y en el repaso espaciado, con la valoración que sugiere la nota
    for (const t of turns) if (t.fb && t.sug !== undefined) { try { await api.invoke('prep:iv:grade', { id: t.q.id, grade: t.sug, score: t.fb.score }); } catch { /* sigue */ } }
    void ivRefreshStats();
    const overall = Math.round(turns.reduce((a, t) => a + (t.fb?.score ?? 0), 0) / Math.max(1, turns.length));
    const res: MockResult = { turns, overall, at: Date.now(), limit: MOCK_LIMIT };
    gainXp(10 + Math.round(overall / 10));
    if (overall >= 75) celebrate();
    ivChat.bot(() => mockReportHtml(res), (el) => on(el, {
      pdf: async (b) => {
        try {
          const f = await busy(b, () => api.invoke('prep:report:pdf', { title: T('Mock interview report'), html: mockPdfHtml(res) }) as Promise<string | null>);
          if (f) toast(T('Saved ✓'));
        } catch (e) { ivChat.error(errMsg(e)); }
      },
      again: () => mockIntro(),
    }));
  };
  ivChat.bot(() => p(T('Good luck! The first question comes now. Take a breath and answer calmly.')));
  setTimeout(() => ask(0), 600);
}

/** Lo que más se repite en tus respuestas: los puntos que fallan y los que ya cumples. */
export function mockStats(res: MockResult) {
  const bad = new Map<string, number>(), good = new Map<string, number>();
  for (const t of res.turns) for (const k of t.fb?.checks ?? []) (k.ok ? good : bad).set(k.id, ((k.ok ? good : bad).get(k.id) ?? 0) + 1);
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ id, n }));
  const voiced = res.turns.filter((t) => t.voice);
  const avg = (f: (v: VoiceReport) => number) => (voiced.length ? Math.round(voiced.reduce((a, t) => a + f(t.voice!), 0) / voiced.length) : 0);
  return {
    bad: top(bad), good: top(good), answered: res.turns.filter((t) => t.answer).length,
    voice: voiced.length ? { n: voiced.length, score: avg((v) => v.score), wpm: avg((v) => v.wpm), lo: voiced[0].voice!.paceLo, hi: voiced[0].voice!.paceHi,
      pitch: Math.round(voiced.reduce((a, t) => a + t.voice!.pitchVar, 0) / voiced.length * 10) / 10, fillers: Math.round(voiced.reduce((a, t) => a + t.voice!.fillers, 0) / voiced.length * 10) / 10 } : null,
  };
}
/** «en 1 respuesta» / «en 3 respuestas», y lo mismo para lo que falta. */
export const inAnswers = (n: number) => (n === 1 ? T('in 1 answer') : T('in {n} answers', { n }));
export const missingIn = (n: number) => (n === 1 ? T('missing in 1 answer') : T('missing in {n} answers', { n }));
export const voiceLine = (v: NonNullable<ReturnType<typeof mockStats>['voice']>) => (v.n === 1
  ? T('Voice score {s}/100 in 1 spoken answer · pace {w} words per minute (comfortable: {lo}–{hi}) · intonation {p} semitones · {f} fillers per 100 words.', { s: v.score, w: v.wpm, lo: v.lo, hi: v.hi, p: v.pitch, f: v.fillers })
  : T('Voice score {s}/100 in {n} spoken answers · pace {w} words per minute (comfortable: {lo}–{hi}) · intonation {p} semitones · {f} fillers per 100 words.', { s: v.score, n: v.n, w: v.wpm, lo: v.lo, hi: v.hi, p: v.pitch, f: v.fillers }));
export const mockVerdict =(s: number) => (s >= 75 ? T('You are ready: clear, structured answers. Keep practicing out loud so it sounds natural on the day.')
  : s >= 50 ? T('Almost there: the base is good, but some answers are missing parts. Work on the points below and repeat the mock interview.')
  : T('Keep practicing: use the normal practice with hints and the step-by-step builder for the weakest questions, then try the mock interview again.'));

export function mockReportHtml(res: MockResult) {
  const s = mockStats(res);
  return `<h3>${esc(T('📋 Mock interview report'))}</h3>
    <div class="fb-top">${ringHtml(res.overall, T('overall'))}<div class="fb-sum"><h4>${esc(T('Summary'))}</h4>
      <p>${esc(T('You answered {a} of {n} questions.', { a: s.answered, n: res.turns.length }))} ${esc(mockVerdict(res.overall))}</p></div></div>
    <h4 class="ask">${esc(T('Question by question'))}</h4>
    ${barsHtml(res.turns.map((t, i) => ({ label: `${i + 1}. ${t.q.text.length > 38 ? t.q.text.slice(0, 38) + '…' : t.q.text}`, v: t.fb?.score ?? 0, max: 100 })))}
    ${s.voice ? `<div class="box"><h4>${esc(T('🎙️ Your voice in the interview'))}</h4><p>${esc(voiceLine(s.voice))}</p></div>`
      : `<p class="muted small">${esc(T('Next time, answer by voice to also get feedback on your tone.'))}</p>`}
    ${s.bad.length ? `<div class="box"><h4>${esc(T('🔧 What to improve first'))}</h4>${s.bad.map((b) => { const h = checkHelp(b.id); return `<div class="improve"><b>${esc(checkTitle(b.id))} · ${esc(missingIn(b.n))}</b>${h ? `<p><span class="lbl">${esc(T('How to do it:'))}</span> ${esc(h.how)}</p><p class="ex">«${esc(h.ex)}»</p>` : ''}</div>`; }).join('')}</div>` : ''}
    ${s.good.length ? `<div class="box good"><h4>${esc(T('✅ What you already do well'))}</h4>${bullets(s.good.map((g) => `${checkTitle(g.id)} (${inAnswers(g.n)})`))}</div>` : ''}
    <details class="tip"><summary>${esc(T('See your answers'))}</summary>${res.turns.map((t, i) => `<div class="item-card"><h3>${i + 1}. ${esc(t.q.text)}</h3>
      <p>${t.answer ? (t.voice ? '🎙️ ' : '') + esc(t.answer) : `<i>${esc(T('No answer (time is up).'))}</i>`}</p>
      ${t.fb ? `<p class="muted small">${esc(T('Score {s}/100 · {t}', { s: t.fb.score, t: mmss(t.secs) }))}${t.fb.checks.filter((k) => !k.ok).length ? ' · ' + esc(t.fb.checks.filter((k) => !k.ok).map((k) => checkTitle(k.id)).join(', ')) : ''}</p>` : ''}</div>`).join('')}</details>
    <div class="row">${btn('pdf', T('📄 Save the report as PDF'), true)}${btn('again', T('🎤 New mock interview'))}</div>`;
}

/** El informe como documento aparte (claro, para imprimir o guardar en PDF). */
export function mockPdfHtml(res: MockResult) {
  const s = mockStats(res);
  const row = (t: MockTurn, i: number) => `<tr><td>${i + 1}</td><td>${esc(t.q.text)}</td><td class="n">${t.fb?.score ?? 0}</td><td class="n">${mmss(t.secs)}${t.voice ? ' 🎙️' : ''}</td></tr>`;
  return `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><title>${esc(T('Mock interview report'))}</title><style>
    body{font:12.5px/1.55 "Segoe UI",system-ui,sans-serif;color:#1d2230;margin:0}h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px;color:#2f5fd0}
    .muted{color:#6b7280}.score{display:inline-block;font-size:34px;font-weight:700;color:${res.overall >= 75 ? '#1f9d6b' : res.overall >= 50 ? '#b7860b' : '#c2424b'}}
    table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #e3e6ec;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f3f5f9}.n{text-align:right;white-space:nowrap}
    .box{border:1px solid #e3e6ec;border-radius:8px;padding:8px 12px;margin:8px 0}.ex{color:#2f5fd0;font-style:italic}.q{page-break-inside:avoid;margin:10px 0}</style></head><body>
    <h1>${esc(T('Mock interview report'))}</h1><p class="muted">${esc(new Date(res.at).toLocaleString(getLang()))} · ${esc(T('{n} questions · {m} minutes each', { n: res.turns.length, m: res.limit / 60 }))}</p>
    <p><span class="score">${res.overall}</span> / 100 — ${esc(mockVerdict(res.overall))}</p>
    <h2>${esc(T('Question by question'))}</h2><table><tr><th>#</th><th>${esc(T('Question'))}</th><th class="n">${esc(T('Score'))}</th><th class="n">${esc(T('Time'))}</th></tr>${res.turns.map(row).join('')}</table>
    ${s.voice ? `<h2>${esc(T('🎙️ Your voice in the interview'))}</h2><p>${esc(voiceLine(s.voice))}</p>` : ''}
    ${s.bad.length ? `<h2>${esc(T('🔧 What to improve first'))}</h2>${s.bad.map((b) => { const h = checkHelp(b.id); return `<div class="box"><b>${esc(checkTitle(b.id))}</b> · ${esc(missingIn(b.n))}${h ? `<br>${esc(h.why)}<br>${esc(h.how)}<div class="ex">«${esc(h.ex)}»</div>` : ''}</div>`; }).join('')}` : ''}
    ${s.good.length ? `<h2>${esc(T('✅ What you already do well'))}</h2><ul>${s.good.map((g) => `<li>${esc(checkTitle(g.id))} (${esc(inAnswers(g.n))})</li>`).join('')}</ul>` : ''}
    <h2>${esc(T('Your answers'))}</h2>${res.turns.map((t, i) => `<div class="q"><b>${i + 1}. ${esc(t.q.text)}</b><br>${t.answer ? esc(t.answer) : `<i>${esc(T('No answer (time is up).'))}</i>`}<br><span class="muted">${esc(T('Structure of a strong answer'))}: ${esc(t.q.outline)}</span></div>`).join('')}
    <p class="muted">${esc(T('Made with Subtitle Copilot. The score checks the form of your answers (structure, figures, key ideas, wording), not whether their content is true.'))}</p>
    </body></html>`;
}
