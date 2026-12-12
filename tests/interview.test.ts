import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule, isDue, suggestedGrade, AGAIN_MS } from '../src/main/srs';
import { BANK, fromBank, pickQuestions } from '../src/main/questions';
import { analyze, coverageOf } from '../src/main/answer';
import { setLang } from '../src/i18n';
import type { Question } from '../src/shared';

const DAY = 86_400_000;
const bank = fromBank('en', 'en');
const q = (id: string) => bank.find((x) => x.id === id)!;

test('repaso espaciado: otra vez vuelve en minutos; bien alarga 1, 3 y luego por el factor', () => {
  const t0 = 1_000_000;
  const again = schedule(undefined, 0, t0);
  assert.equal(again.due, t0 + AGAIN_MS);
  assert.equal(again.lapses, 1);

  const a = schedule(undefined, 2, t0);
  assert.equal(a.interval, 1);
  const b = schedule(a, 2, t0 + DAY);
  assert.equal(b.interval, 3);
  const c = schedule(b, 2, t0 + 4 * DAY);
  assert.equal(c.interval, Math.round(3 * 2.5));
  assert.equal(c.due, t0 + 4 * DAY + c.interval * DAY);
});

test('repaso espaciado: fallar baja la facilidad (con suelo), fácil la sube (con techo) y lo ya visto solo toca al vencer', () => {
  let r = schedule(undefined, 2, 0);
  for (let i = 0; i < 20; i++) r = schedule(r, 0, 0);
  assert.equal(r.ease, 1.3);
  assert.equal(r.reps, 0);
  let e = schedule(undefined, 3, 0);
  for (let i = 0; i < 20; i++) e = schedule(e, 3, 0);
  assert.equal(e.ease, 3);
  assert.ok(e.interval <= 365);
  const ok = schedule(undefined, 2, 1000);
  assert.equal(isDue(ok, 1000 + DAY - 1), false);
  assert.equal(isDue(ok, 1000 + DAY), true);
  assert.equal(isDue(undefined, 1000), false); // lo nuevo no es "repaso"
  assert.deepEqual([90, 70, 50, 10].map(suggestedGrade), [3, 2, 1, 0]);
});

test('el banco: ids únicos, tres niveles, dos idiomas y las ideas clave definidas', () => {
  assert.equal(new Set(BANK.map((r) => r.id)).size, BANK.length);
  for (const lv of [1, 2, 3]) assert.ok(BANK.filter((r) => r.level === lv).length >= 10, `nivel ${lv}`);
  for (const r of BANK) {
    assert.ok(r.q[0] && r.q[1] && r.q[0] !== r.q[1], r.id);
    assert.ok(r.tip[0] && r.tip[1] && r.out[0] && r.out[1], r.id);
    assert.ok(r.keys.length >= 4, `${r.id}: ideas clave`);
    for (const k of r.keys) assert.ok(k.split('|').length >= 2, `${r.id}: "${k}" necesita forma en inglés y en español`);
    if (r.star) assert.equal(r.cat, 'behavioral', r.id);
  }
  const es = fromBank('es', 'en');
  assert.equal(es[0].text, 'Háblame de ti.');
  assert.match(es[0].tip, /^They want/); // la pregunta en el idioma de práctica; los consejos, en el de la interfaz
});

test('elige primero lo que toca repasar, luego lo nuevo; respeta nivel, categoría y cantidad', () => {
  const now = 10 * DAY;
  const srs = {
    b01: { due: now - DAY, interval: 1, ease: 2.5, reps: 1, lapses: 0, last: 0 },     // toca repasar
    b02: { due: now + 5 * DAY, interval: 6, ease: 2.5, reps: 2, lapses: 0, last: 0 }, // aún no
  };
  const r = pickQuestions(bank, srs, { level: 'all', cat: 'all', count: 5, now, rng: () => 0.3 });
  assert.equal(r.length, 5);
  assert.equal(r[0].id, 'b01');
  assert.ok(!r.some((x) => x.id === 'b02'));

  const lv3 = pickQuestions(bank, {}, { level: 3, cat: 'all', count: 50, now });
  assert.ok(lv3.length >= 10 && lv3.every((x) => x.level === 3));
  const beh = pickQuestions(bank, {}, { level: 'all', cat: 'behavioral', count: 50, now });
  assert.ok(beh.every((x) => x.cat === 'behavioral'));
  // si ya está todo visto y no toca, se sigue ofreciendo lo más próximo a vencer
  const seen = Object.fromEntries(bank.map((x) => [x.id, { due: now + DAY, interval: 1, ease: 2.5, reps: 1, lapses: 0, last: 0 }]));
  assert.equal(pickQuestions(bank, seen, { level: 'all', cat: 'all', count: 4, now }).length, 4);
});

test('entrevista completa: reparte los niveles y va de básico a avanzado', () => {
  const r = pickQuestions(bank, {}, { level: 'mix', cat: 'all', count: 9, rng: () => 0.5 });
  assert.equal(r.length, 9);
  assert.deepEqual(r.map((x) => x.level), [1, 1, 1, 2, 2, 2, 3, 3, 3]);
  const ten = pickQuestions(bank, {}, { level: 'mix', cat: 'all', count: 10 });
  assert.equal(ten.length, 10);
  assert.ok(ten.every((x, i) => i === 0 || ten[i - 1].level <= x.level));
});

const GOOD_STAR = `Last year at my previous company our team was running late on a payments project. My goal was to ship the new checkout before the holiday sale.
I decided to split the work into three parts, I built the payment integration myself and I organized short daily check-ins with the team.
As a result we launched two days early and reduced failed payments by 35%. I learned to communicate risks earlier, and now I always share a weekly status with the whole team so nobody is surprised.`;

test('respuesta STAR en inglés: detecta situación, tarea, acción y resultado, y puntúa alto', () => {
  const f = analyze(GOOD_STAR, q('m03'), 'en');
  assert.deepEqual(f.star, { s: true, t: true, a: true, r: true });
  assert.ok(f.numbers >= 1);
  assert.ok(f.score >= 75, `puntuación ${f.score}`);
  assert.ok(f.checks.every((c) => c.points <= c.max));
  assert.equal(f.checks.reduce((a, c) => a + c.max, 0), 100);
});

test('respuesta STAR en español', () => {
  const es = `El año pasado en mi empresa anterior teníamos un proyecto de pagos atrasado. Mi objetivo era entregar el nuevo sistema antes de la campaña de fin de año.
Decidí dividir el trabajo en tres partes, implementé la integración yo mismo y organicé reuniones diarias de cinco minutos con el equipo.
Como resultado lanzamos dos días antes y reducimos los pagos fallidos un 35%. Aprendí a comunicar los riesgos antes, y ahora comparto cada semana el estado con todo el equipo para que nadie se lleve sorpresas.`;
  const f = analyze(es, fromBank('es', 'es').find((x) => x.id === 'm03')!, 'es');
  assert.deepEqual(f.star, { s: true, t: true, a: true, r: true });
  assert.ok(f.score >= 70, `puntuación ${f.score}`);
  assert.ok(f.hits.length >= 4);
});

test('una respuesta vaga y con muletillas puntúa mucho menos y dice por qué', () => {
  const weak = 'I think maybe I am kind of a good team player, you know, basically I just work hard.';
  const f = analyze(weak, q('m03'), 'en');
  assert.ok(f.score < 40, `puntuación ${f.score}`);
  assert.ok(f.hedges.includes('maybe') && f.hedges.includes('you know'));
  const good = analyze(GOOD_STAR, q('m03'), 'en').score;
  assert.ok(good - f.score >= 40);
  assert.ok(f.checks.some((c) => !c.ok && /Cut hedges/.test(c.msg)));
  assert.ok(f.checks.some((c) => c.id === 'length' && !c.ok));
});

test('pregunta sin STAR: estructura, ejemplo e ideas clave; "nosotros" sin "yo" no cuenta como tuyo', () => {
  const strong = `First, I list every task and rank them by urgency and impact, so the real priority is always visible. Then I plan my week in a calendar and block time for the hard items.
For example, last month I had three deadlines on the same Friday, so I talked to my manager, agreed what could move, and communicated the change to the client. Finally I review the plan every morning and adjust it.`;
  const f = analyze(strong, q('b10'), 'en');
  assert.ok(f.score >= 80, `puntuación ${f.score}`);
  assert.ok(f.hits.length >= 4 && !f.star);
  const we = analyze('We always do everything together as a team and we decide it between all of us and we keep working until it is done and we never stop for anything at all in the week.', q('b10'), 'en');
  assert.equal(we.checks.find((c) => c.id === 'owner')!.ok, false);
});

test('vacío o casi vacío: 0 puntos y se pide escribir', () => {
  const f = analyze('  ', q('b01'), 'en');
  assert.equal(f.score, 0);
  assert.match(f.checks[0].msg, /Write your answer/);
});

test('las ideas clave se reconocen en ambos idiomas, por raíz, y con un texto sin raíz (c#)', () => {
  const keys = ['team|equipo', 'result|resultado|logro', 'c#'];
  assert.deepEqual(coverageOf('Trabajé con mi equipo y los resultados fueron buenos, usando C# a diario', keys, 'en'), { hits: ['team', 'result', 'c#'], misses: [] });
  const none = coverageOf('Nothing relevant here', keys, 'es');
  assert.deepEqual(none.misses, ['equipo', 'resultado', 'c#']);
});

test('los mensajes salen en el idioma de la interfaz', () => {
  setLang('es');
  try {
    const f = analyze('Trabajo bien en equipo.', q('b01') as Question, 'es');
    assert.ok(f.checks.some((c) => /Demasiado corta/.test(c.msg)), f.checks.map((c) => c.msg).join(' | '));
  } finally { setLang('en'); }
});
