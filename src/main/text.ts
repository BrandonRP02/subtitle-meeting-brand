// Utilidades de texto sin dependencias de Electron (se prueban en CI con node --test).
import { T } from '../i18n';

/** Palabras normalizadas: minúsculas, sin tildes ni signos. */
export const words = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

/** Palabras iguales o casi iguales (misma raíz): la transcripción no sale idéntica al texto leído. */
export const near = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 4) === b.slice(0, 4));

/** ¿Lo que has dicho cubre esta sugerencia hasta su última palabra? Compara en orden y con tolerancia. */
export function suggestionRead(sug: string, spoken: string): boolean {
  const sw = words(sug), uw = words(spoken);
  if (sw.length < 2 || !uw.length) return false;
  const matched: boolean[] = [];
  let j = 0;
  for (const w of sw) {
    let hit = false;
    for (let k = j; k < uw.length; k++) if (near(w, uw[k])) { hit = true; j = k + 1; break; }
    matched.push(hit);
  }
  const ratio = matched.filter(Boolean).length / sw.length;
  const lastOk = matched[sw.length - 1] || (sw.length >= 5 && matched[sw.length - 2]); // tolera que Whisper pierda la última palabra
  return ratio >= 0.75 && lastOk;
}

/** Corrige en el texto transcrito las variantes de los términos conocidos ("anti-gravity", "anti gravity" →
 *  "Antigravity"). Solo términos de 5+ letras, para no tocar palabras comunes. */
export function applyGlossary(text: string, terms: string[]): string {
  let out = text;
  for (const term of terms) {
    const letters = term.replace(/[^\p{L}\p{N}]/gu, '');
    if (letters.length < 5) continue;
    const pattern = [...letters].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\-]?');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'giu'), term);
  }
  return out;
}

const ES_WORDS = /\b(el|la|los|las|de|que|y|en|un|una|por|para|con|es|está|qué|cómo|cuándo|pero|como|si|muy|ya|me|te|se|lo|al|del|esto|eso|puedes|podrías|quería|gracias|hola)\b|[¿¡ñáéíóú]/gi;
const EN_WORDS = /\b(the|and|to|of|is|that|you|for|with|are|this|it|we|what|how|when|your|can|could|would|about|have|do|i|my|thanks|hi|hello|please)\b/gi;
/** Idioma (es/en) de un texto, por frecuencia de palabras comunes. */
export const detectLang = (t: string): 'es' | 'en' =>
  (t.match(ES_WORDS) ?? []).length >= (t.match(EN_WORDS) ?? []).length ? 'es' : 'en';

/** Extrae las cadenas de un array JSON aún incompleto (streaming), incluida la que se está escribiendo. */
export function partialStrings(text: string, max = 2): string[] {
  const out: string[] = [];
  let k = text.indexOf('[');
  if (k < 0) return out;
  k++;
  while (k < text.length) {
    const q = text.indexOf('"', k);
    if (q < 0) break;
    let j = q + 1, str = '', closed = false;
    while (j < text.length) {
      const c = text[j];
      if (c === '\\') {
        const n = text[j + 1];
        if (n === undefined) break;
        if (n === 'u') { str += String.fromCharCode(parseInt(text.slice(j + 2, j + 6), 16) || 63); j += 6; continue; }
        str += n === 'n' || n === 't' ? ' ' : n; j += 2; continue;
      }
      if (c === '"') { closed = true; break; }
      str += c; j++;
    }
    out.push(str.trim());
    if (!closed) break;
    k = j + 1;
  }
  return out.filter(Boolean).slice(0, max);
}

/** Pausa que separa dos intervenciones de la otra parte: tras ella, lo anterior es contexto y no "lo que acaba de decir". */
export const TURN_GAP_MS = 2500;

export interface TurnSeg { source: string; text: string; start?: number; end?: number; speaker?: number }

/** Turno actual de la otra parte: los fragmentos seguidos (sin pausas largas) de la ÚLTIMA persona que habló, desde
 *  tu última intervención con contenido (4+ palabras). Un "sí" o un ruido transcrito no cortan el turno; una pausa de
 *  más de 2.5 s o que hable otra persona, sí. Devuelve también dónde empieza y quién habla. */
export function currentTurn(transcript: TurnSeg[]): { texts: string[]; start: number; speaker?: number } {
  const texts: string[] = [];
  let nextStart: number | undefined;
  let speaker: number | undefined;
  let i = transcript.length - 1;
  for (; i >= 0; i--) {
    const x = transcript[i];
    if (x.source === 'me') { if (x.text.trim().split(/\s+/).length >= 4) break; continue; }
    if (texts.length && nextStart !== undefined && x.end !== undefined && nextStart - x.end > TURN_GAP_MS) break;
    if (texts.length && speaker && x.speaker && x.speaker !== speaker) break;
    texts.unshift(x.text);
    nextStart = x.start;
    speaker ||= x.speaker;
  }
  return { texts, start: i + 1, speaker };
}

/** Nombre visible de quien habla: "Me", el nombre que le diste o "Person N" (en el idioma de la interfaz). */
export function speakerName(seg: { source: string; speaker?: number }, names: Record<string, string> | undefined, me = T('Me'), other = T('Other person')): string {
  if (seg.source === 'me') return me;
  if (!seg.speaker) return other;
  return names?.[seg.speaker]?.trim() || T('Person {n}', { n: seg.speaker });
}
