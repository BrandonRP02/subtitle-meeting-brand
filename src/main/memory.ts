// Memoria entre sesiones: relaciona cada reunión con las anteriores del mismo tema para dar continuidad
// (pendientes que siguen abiertos, qué preparar para la próxima llamada, qué mejorar).
import type { Meeting } from '../shared';
import { locale, T } from '../i18n';

type MeetingInfo = Omit<Meeting, 'segments'>;

const STOP = new Set(
  ('para como pero esta este esto estos estas sobre entre desde hasta donde cuando porque tiene tienen hacer puede pueden ' +
    'reunion reuniones tema temas cosa cosas otra otro otros mismo misma todo todos nada algo bien solo también tambien ' +
    'with that this from have about what when where which there their they would could should into your will been ' +
    'meeting meetings call calls').split(' '),
);

/** Palabras clave de un texto: 4+ letras, sin tildes ni palabras vacías. */
export function keywords(...texts: (string | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) {
    for (const w of (t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/)) {
      if (w.length >= 4 && !STOP.has(w)) out.add(w);
    }
  }
  return out;
}

/** Palabras clave que describen una reunión: tema escrito, la ficha (tema + glosario) y las que guardó su resumen. */
export const meetingKeywords = (m: MeetingInfo) =>
  keywords(m.topic, m.brief?.match(/(?:TEMA|TOPIC)\s*:\s*(.+)/i)?.[1], m.brief?.split(/(?:GLOSARIO|GLOSSARY)\s*:/i)[1], ...(m.followup?.keywords ?? []));

/**
 * Reuniones anteriores relacionadas con `current`: comparten palabras clave del tema/glosario. Se ordenan por afinidad
 * y por cercanía en el tiempo. Sin nada en común no se devuelve ninguna (mejor sin contexto que con uno equivocado).
 */
export function relatedMeetings(current: MeetingInfo, all: MeetingInfo[], max = 3): MeetingInfo[] {
  const mine = meetingKeywords(current);
  if (!mine.size) return [];
  return all
    .filter((m) => m.id !== current.id && m.startedAt < current.startedAt && (m.followup || m.summary))
    .map((m) => {
      const theirs = meetingKeywords(m);
      let common = 0;
      for (const k of theirs) if (mine.has(k)) common++;
      const days = (current.startedAt - m.startedAt) / 86400000;
      return { m, score: common / Math.sqrt(Math.max(1, theirs.size)) + (common ? 0.3 / (1 + days) : 0), common };
    })
    .filter((x) => x.common >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.m);
}

/** Texto compacto con lo que dejaron abiertas las reuniones anteriores (para la ficha en vivo y para el resumen). */
export function historyText(prev: MeetingInfo[]): string {
  return prev
    .map((m) => {
      const f = m.followup;
      const date = new Date(m.startedAt).toLocaleDateString(locale());
      const lines = [`[${date}] ${m.topic || m.title}`];
      if (f?.pending.length) lines.push(`- ${T('Open items')}: ${f.pending.join('; ')}`);
      if (f?.nextCall.length) lines.push(`- ${T('For the next call')}: ${f.nextCall.join('; ')}`);
      if (f?.lessons.length) lines.push(`- ${T('To improve')}: ${f.lessons.join('; ')}`);
      if (!f && m.summary) lines.push(m.summary.slice(0, 600));
      return lines.join('\n');
    })
    .join('\n\n')
    .slice(0, 3500);
}
