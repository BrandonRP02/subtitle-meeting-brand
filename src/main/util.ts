// Utilidades pequeñas y puras para la preparación (entrevistas y estudio).

/** Hash corto y estable (FNV-1a): sirve de id para preguntas y tarjetas que se vuelven a generar a partir del mismo texto. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

/** Copia mezclada (Fisher-Yates). `rng` permite pruebas deterministas. */
export function shuffle<T>(a: readonly T[], rng: () => number = Math.random): T[] {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

/** Recorta en el límite de una palabra y añade "…". */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).trim() + '…';
}
