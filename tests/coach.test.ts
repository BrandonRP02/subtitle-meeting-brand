// Entrenador de reuniones: hábitos medidos en tus transcripciones, consejos con reglas y agenda con tiempos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agendaMarkdown, buildAgenda, coachOverview, coachTips, meetingStats } from '../src/main/coach';
import { BANK } from '../src/main/questions';
import { setLang } from '../src/i18n';
import type { Meeting, Segment } from '../src/shared';

let n = 0;
/** Segmentos con tiempos: cada uno dura lo que tarda en decirse (≈ 2,5 palabras por segundo). */
function talk(lines: [('me' | 'other'), string][], gap = 800): Segment[] {
  let t = 0;
  return lines.map(([source, text]) => {
    const dur = Math.max(1500, (text.split(/\s+/).length / 2.5) * 1000);
    const s: Segment = { id: `s${n++}`, t: t, source, text, start: t, end: t + dur };
    t += dur + gap;
    return s;
  });
}
const meeting = (segments: Segment[], over: Partial<Meeting> = {}): Meeting => ({ id: `m${n++}`, title: 'Weekly sync', startedAt: 1_700_000_000_000 + n * 1000, segments, ...over });

const FILLY = 'Um, so basically I think maybe we could, you know, just look at the numbers again. Sorry, I mean, uh, it is kind of hard to say, I guess. Um, I think we should probably check it.';
const CLEAN = 'The launch moves to the fifteenth because the vendor needs two more weeks. I will send the revised plan to everyone by Friday, and Ana owns the budget review. Please tell me if anything is unclear.';

test('estadísticas: tu tiempo de palabra, ritmo, turnos y preguntas; las otras personas no cuentan en tus palabras', () => {
  const segs = talk([
    ['me', CLEAN], ['other', 'Understood, thanks for the update. That helps us a lot to plan the rest of the quarter.'],
    ['me', 'Does that date work for you? What would you need from my side?'], ['other', 'Yes, it works for me and for the whole team, we only need the plan in writing.'],
  ]);
  const s = meetingStats(meeting(segs))!;
  assert.ok(s, 'hay muestra');
  assert.equal(s.words, CLEAN.split(/\s+/).length + 'Does that date work for you? What would you need from my side?'.split(/\s+/).length);
  assert.equal(s.turns, 2);
  assert.ok(s.talkShare > 30 && s.talkShare < 60, `reparto ${s.talkShare}`);
  assert.ok(s.wpm >= 100 && s.wpm < 180, `ritmo ${s.wpm}`);
  assert.equal(s.questions, 2);
  assert.equal(s.others, true);
  assert.ok(s.longest >= 5 && s.longest < 20);
});

test('muy poco de tu voz: no hay muestra que medir', () => {
  assert.equal(meetingStats(meeting(talk([['me', 'Sounds good to me.'], ['other', 'Great, let us continue then with the next topic on the list for today.']]))), null);
  assert.equal(meetingStats(meeting([])), null);
});

test('muletillas y palabras que suavizan se cuentan por cada 100 palabras, en inglés y en español', () => {
  const en = meetingStats(meeting(talk([['me', FILLY], ['other', 'Okay, noted. Please go on with the numbers when you are ready.']])))!;
  assert.ok(en.fillers >= 8, `fillers ${en.fillers}`);
  assert.ok(en.hedges >= 8, `hedges ${en.hedges}`);
  assert.ok(en.fillerList.includes('um'));
  const es = meetingStats(meeting(talk([['me', 'Eh, o sea, creo que quizás deberíamos, digamos, revisar los números otra vez. Perdón, es que, como que, no sé si es lo mejor. Eh, supongo que sí, a lo mejor mañana.'], ['other', 'Vale, apuntado. Sigue con los números cuando quieras.']])))!;
  assert.ok(es.fillers >= 8, `es fillers ${es.fillers}`);
  assert.ok(es.hedges >= 8, `es hedges ${es.hedges}`);
  const clean = meetingStats(meeting(talk([['me', CLEAN], ['other', 'Understood, thanks for the update on the plan.']])))!;
  assert.ok(clean.fillers < 2 && clean.hedges < 2, `${clean.fillers} / ${clean.hedges}`);
});

test('compromisos: «I will…» con fecha o sin ella, y el cierre con resumen solo cuenta al final', () => {
  const segs = talk([
    ['me', 'I will send the revised plan to everyone by Friday. Also I can take the vendor call, I will do it next week, and let me check the budget too.'],
    ['other', 'Perfect, thank you, that would really help us to close the quarter on time.'],
    ['other', 'Anything else before we finish for today? We have a few minutes left.'],
    ['me', 'To summarize: the launch moves to the fifteenth, Ana owns the budget and I send the plan by Friday. Those are the next steps.'],
  ]);
  const s = meetingStats(meeting(segs))!;
  assert.ok(s.commitments >= 2, `compromisos ${s.commitments}`);
  assert.ok(s.dated >= 1 && s.dated < s.commitments + 1);
  assert.equal(s.closing, true);
  const noClose = meetingStats(meeting(talk([['me', 'To summarize: we agreed on everything and these are the next steps for all of you, so let us go ahead now.'], ['other', 'Fine, thanks. Then the rest of the topics can go on after we review the budget and risks.'], ['other', 'One more thing about the budget for the next quarter, which needs the signature of the director.'], ['me', 'Okay, let me think about the budget and the signature of the director then.'], ['other', 'Thanks everyone, see you later and have a nice rest of the day.']])))!;
  assert.equal(noClose.closing, false);
});

test('interrupciones: empezar antes de que la otra persona termine (tiempos solapados)', () => {
  const a: Segment = { id: 'a', t: 0, source: 'other', text: 'I think the problem is the vendor delay and the budget we still have to confirm with finance.', start: 0, end: 8000 };
  const b: Segment = { id: 'b', t: 1, source: 'me', text: 'Sorry to jump in, but the vendor already confirmed the delivery date for the middle of next month, so that is fine. I will update the plan this afternoon and share it with the whole team.', start: 6500, end: 14000 };
  const c: Segment = { id: 'c', t: 2, source: 'other', text: 'Good, then only the budget is open and we can talk about it in the next meeting.', start: 14500, end: 20000 };
  assert.equal(meetingStats(meeting([a, b, c]))!.interrupted, 1);
  assert.equal(meetingStats(meeting([a, { ...b, start: 8500, end: 16000 }, { ...c, start: 16500, end: 22000 }]))!.interrupted, 0);
});

test('consejos: hablas demasiado, muletillas y sin fecha; y lo que haces bien sale aparte', () => {
  const bad = coachTips([{ minutes: 30, words: 900, talkShare: 80, wpm: 190, turns: 5, longest: 130, questions: 0, fillers: 7, fillerList: ['um', 'you know'], hedges: 6, interrupted: 4, commitments: 3, dated: 0, closing: false, others: true }]);
  assert.equal(bad.work.length, 9);
  assert.match(bad.work[0], /80%/);
  assert.ok(bad.work.some((w) => /um, you know/.test(w)));
  assert.deepEqual(bad.good, []);
  const good = coachTips([{ minutes: 30, words: 600, talkShare: 45, wpm: 140, turns: 12, longest: 40, questions: 6, fillers: 1, fillerList: [], hedges: 1, interrupted: 0, commitments: 3, dated: 3, closing: true, others: true }]);
  assert.deepEqual(good.work, []);
  assert.ok(good.good.length >= 6);
  assert.deepEqual(coachTips([]), { good: [], work: [] });
  setLang('es');
  try { assert.match(coachTips([{ minutes: 30, words: 900, talkShare: 80, wpm: 140, turns: 5, longest: 30, questions: 3, fillers: 1, fillerList: [], hedges: 1, interrupted: 0, commitments: 0, dated: 0, closing: true, others: true }]).work[0], /^Hablaste el 80%/); } finally { setLang('en'); }
});

test('resumen: más recientes primero, las reuniones sin tu voz se cuentan aparte y hay un máximo', () => {
  const ms = [
    meeting(talk([['me', CLEAN], ['other', 'Understood, thanks for the update on the plan.']]), { id: 'old', startedAt: 1000, topic: 'Plan' }),
    meeting(talk([['me', 'Okay.'], ['other', 'Fine.']]), { id: 'mute', startedAt: 2000 }),
    meeting(talk([['me', FILLY], ['other', 'Okay, noted, please go on with the numbers.']]), { id: 'new', startedAt: 3000 }),
  ];
  const o = coachOverview(ms);
  assert.deepEqual(o.meetings.map((r) => r.id), ['new', 'old']);
  assert.equal(o.meetings[1].title, 'Plan');
  assert.equal(o.skipped, 1);
  assert.ok(o.meetings[0].tips.work.length > o.meetings[1].tips.work.length);
  assert.equal(coachOverview(ms, 1).meetings.length, 1);
});

test('agenda: los minutos suman la duración, abre y cierra, y se adapta al tipo e idioma', () => {
  for (const minutes of [15, 30, 45, 60, 90]) {
    const a = buildAgenda({ goal: 'Decide the launch date', topics: ['Budget', 'Risks', 'Next steps'], minutes, kind: 'decision', lang: 'en' });
    assert.equal(a.items.reduce((s, it) => s + it.minutes, 0), minutes, `${minutes} min`);
    assert.ok(a.items.every((it) => it.minutes >= 1));
    assert.equal(a.items.length, 5);
    assert.equal(a.items[0].title, 'Opening: goal, agenda and how long it will take');
    assert.match(a.items[4].title, /^Wrap-up/);
  }
  const es = buildAgenda({ goal: 'Decidir la fecha', topics: [' Presupuesto ', '', 'Riesgos'], minutes: 30, kind: 'brainstorm', lang: 'es' });
  assert.deepEqual(es.items.slice(1, 3).map((i) => i.title), ['Presupuesto', 'Riesgos']);
  assert.match(es.opening[0], /^Gracias por venir\. El objetivo de esta reunión es: Decidir la fecha\. Tenemos 30 minutos\./);
  assert.match(es.items[1].note, /^Escribir ideas/);
  assert.equal(buildAgenda({ goal: '', topics: [], minutes: 5, kind: 'status', lang: 'en' }).minutes, 10);   // mínimo razonable
  const md = agendaMarkdown(buildAgenda({ goal: 'Plan Q3', topics: ['Hiring'], minutes: 30, kind: 'decision', lang: 'en' }), 'en');
  assert.match(md, /^# Plan Q3/);
  assert.match(md, /- \*\*00–\d\d min\*\* · Opening/);
  assert.match(md, /- \[ \] Read back every decision out loud/);
});

test('el banco trae las doce situaciones de reuniones de trabajo, de básico a avanzado', () => {
  const m = BANK.filter((r) => r.cat === 'meeting');
  assert.equal(m.length, 12);
  for (const lv of [1, 2, 3]) assert.equal(m.filter((r) => r.level === lv).length, 4, `nivel ${lv}`);
  assert.ok(m.every((r) => !r.star));
});
