// Progreso de práctica: historial de intentos, racha de días y recuentos de lo pendiente. Puro y sin Electron.
import type { Attempt, Card, InterviewStats, Question, StudyStats } from '../shared';
import { isDue, type Review } from './srs';

export const MAX_HISTORY = 600;

export const recordAttempt = (history: Attempt[], a: Attempt): Attempt[] => [...history, a].slice(-MAX_HISTORY);

const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

/** Días seguidos con al menos un intento. Si hoy aún no has practicado, la racha de ayer sigue viva. */
export function streakOf(times: number[], now = Date.now()): number {
  const days = new Set(times.map(dayKey));
  let n = 0;
  const d = new Date(now);
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

const avgBy = (items: Attempt[], key: (a: Attempt) => string) => {
  const m: Record<string, { n: number; avg: number }> = {};
  for (const a of items) { const k = key(a); const e = m[k] ?? (m[k] = { n: 0, avg: 0 }); e.avg = (e.avg * e.n + a.score) / (e.n + 1); e.n++; }
  for (const e of Object.values(m)) e.avg = Math.round(e.avg);
  return m;
};

export function interviewStats(history: Attempt[], srs: Record<string, Review>, pool: Question[], now = Date.now()): InterviewStats {
  const scored = history.filter((a) => a.score >= 0);
  const recent = scored.slice(-100);
  return {
    due: pool.filter((q) => isDue(srs[q.id], now)).length,
    fresh: pool.filter((q) => !srs[q.id]).length,
    total: pool.length,
    answered: history.length,
    streak: streakOf(history.map((a) => a.t), now),
    byLevel: avgBy(recent, (a) => String(a.level)),
    byCat: avgBy(recent, (a) => a.cat),
    recent: scored.slice(-20).map((a) => a.score),
  };
}

export function studyStats(cards: Card[], srs: Record<string, Review>, now = Date.now()): StudyStats {
  return {
    due: cards.filter((c) => isDue(srs[c.id], now)).length,
    fresh: cards.filter((c) => !srs[c.id]).length,
    total: cards.length,
    subjects: [...new Set(cards.map((c) => c.subject).filter(Boolean))].sort(),
  };
}
