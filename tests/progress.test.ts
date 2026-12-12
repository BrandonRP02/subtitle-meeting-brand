import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_HISTORY, interviewStats, recordAttempt, streakOf, studyStats } from '../src/main/progress';
import { schedule } from '../src/main/srs';
import { BANK, fromBank } from '../src/main/questions';
import type { Attempt, Card } from '../src/shared';

const DAY = 86_400_000;
const noon = (daysAgo: number) => { const d = new Date(2026, 5, 15, 12); d.setDate(d.getDate() - daysAgo); return d.getTime(); };
const NOW = noon(0);
const at = (t: number, score: number, level: 1 | 2 | 3 = 1, cat = 'intro'): Attempt => ({ t, qid: 'b01', level, cat: cat as Attempt['cat'], score, grade: 2 });

test('racha: días seguidos; si hoy aún no practicaste, la de ayer sigue viva; un hueco la corta', () => {
  assert.equal(streakOf([], NOW), 0);
  assert.equal(streakOf([noon(0), noon(0) + 1000, noon(1), noon(2)], NOW), 3);
  assert.equal(streakOf([noon(1), noon(2)], NOW), 2);          // hoy todavía no, pero ayer sí
  assert.equal(streakOf([noon(2), noon(3)], NOW), 0);          // ayer no: se rompió
  assert.equal(streakOf([noon(0), noon(2)], NOW), 1);          // hueco de un día
});

test('el historial se recorta a los últimos intentos', () => {
  let h: Attempt[] = [];
  for (let i = 0; i < MAX_HISTORY + 25; i++) h = recordAttempt(h, at(NOW + i, i % 100));
  assert.equal(h.length, MAX_HISTORY);
  assert.equal(h[h.length - 1].t, NOW + MAX_HISTORY + 24);
});

test('estadísticas de entrevista: pendientes, nuevas, medias por nivel y tipo; lo sin puntuar no cuenta en medias', () => {
  const pool = fromBank('en', 'en').slice(0, 6);
  let srs = {} as Record<string, ReturnType<typeof schedule>>;
  srs[pool[0].id] = schedule(undefined, 0, NOW - 3 * DAY);   // vence enseguida → pendiente
  srs[pool[1].id] = schedule(srs[pool[1].id], 3, NOW);       // fácil → vuelve dentro de días
  const history = [at(NOW - DAY, 60, 1, 'intro'), at(NOW, 80, 1, 'intro'), at(NOW, 50, 2, 'behavioral'), at(NOW, -1, 3, 'closing')];
  const s = interviewStats(history, srs, pool, NOW);
  assert.equal(s.total, 6);
  assert.equal(s.due, 1);
  assert.equal(s.fresh, 4);
  assert.equal(s.answered, 4);
  assert.equal(s.streak, 2);
  assert.deepEqual(s.byLevel, { 1: { n: 2, avg: 70 }, 2: { n: 1, avg: 50 } });
  assert.deepEqual(s.byCat.closing, undefined);
  assert.deepEqual(s.recent, [60, 80, 50]);
  assert.ok(BANK.length >= 30);
});

test('estadísticas de estudio: tarjetas pendientes, nuevas y materias', () => {
  const card = (id: string, subject: string): Card => ({ id, type: 'def', front: 'f', back: 'b', docId: 'd', doc: 'D', subject, section: '' });
  const cards = [card('k1', 'Biology'), card('k2', 'Biology'), card('k3', 'Math'), card('k4', '')];
  const srs = { k1: schedule(undefined, 0, NOW - DAY), k2: schedule(undefined, 3, NOW) };
  const s = studyStats(cards, srs, NOW);
  assert.deepEqual({ due: s.due, fresh: s.fresh, total: s.total }, { due: 1, fresh: 2, total: 4 });
  assert.deepEqual(s.subjects, ['Biology', 'Math']);
});
