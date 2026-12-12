// Repaso espaciado (variante de SM-2): decide cuándo vuelve a salir cada pregunta o tarjeta según lo bien que la supiste.
// Puro y sin Electron: se prueba en CI con node --test.

/** 0 otra vez · 1 difícil · 2 bien · 3 fácil */
export type Grade = 0 | 1 | 2 | 3;

export interface Review {
  due: number;       // cuándo toca repasar (ms desde 1970)
  interval: number;  // días hasta el siguiente repaso (0 = se repite en la misma sesión)
  ease: number;      // factor de facilidad: cuánto crece el intervalo en cada acierto
  reps: number;      // aciertos seguidos
  lapses: number;    // veces que se olvidó
  last: number;
}

const DAY = 86_400_000;
export const AGAIN_MS = 10 * 60_000;

export function schedule(prev: Review | undefined, grade: Grade, now = Date.now()): Review {
  let { interval = 0, ease = 2.5, reps = 0, lapses = 0 } = prev ?? {};
  if (grade === 0) {
    reps = 0; lapses++; interval = 0;
    ease = Math.max(1.3, ease - 0.2);
    return { due: now + AGAIN_MS, interval, ease, reps, lapses, last: now };
  }
  if (grade === 1) { interval = reps === 0 ? 1 : Math.max(1, Math.round(interval * 1.2)); ease = Math.max(1.3, ease - 0.15); }
  else if (grade === 2) interval = reps === 0 ? 1 : reps === 1 ? 3 : Math.round(interval * ease);
  else { interval = reps === 0 ? 3 : reps === 1 ? 5 : Math.round(interval * ease * 1.3); ease = Math.min(3, ease + 0.15); }
  interval = Math.min(365, Math.max(1, interval));
  return { due: now + interval * DAY, interval, ease, reps: reps + 1, lapses, last: now };
}

/** Lo ya visto que toca repasar ahora. */
export const isDue = (r: Review | undefined, now = Date.now()) => !!r && r.due <= now;

/** Nota sugerida a partir de una puntuación 0-100 (el usuario puede cambiarla). */
export const suggestedGrade = (score: number): Grade => (score >= 85 ? 3 : score >= 65 ? 2 : score >= 40 ? 1 : 0);
