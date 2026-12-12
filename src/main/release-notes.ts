// Novedades de una versión, tal como se publican en GitHub (son las de CHANGELOG.md). electron-updater las entrega como
// HTML ya renderizado; aquí se pasan a una lista corta de «título + frase» que la interfaz puede pintar sin HTML.
// Si la sección de la versión trae un apartado «Español» (### Español), la app en español muestra ese; si no, el inglés.

export interface Change { title: string; text: string }
export interface ReleaseNotes { items: Change[]; es?: Change[] }

const MAX_ITEMS = 12, MAX_TITLE = 110, MAX_TEXT = 300;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** HTML → líneas tipo Markdown: «# título», «- viñeta», «**negrita**». Lo demás se descarta. */
function flatten(html: string): string {
  return decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, t: string) => `\n# ${t.replace(/<[^>]+>/g, '')}\n`)
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<\/(li|p|ul|ol|div|tr)>|<br\s*\/?>/gi, '\n')
      .replace(/<\/?(strong|b)(\s[^>]*)?>/gi, '**')
      .replace(/<[^>]+>/g, ''),
  );
}

const clean = (s: string) =>
  s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\s+/g, ' ').trim();
function cut(s: string, max: number) {
  if (s.length <= max) return s;
  const head = s.slice(0, max), sp = head.lastIndexOf(' ');
  return head.slice(0, sp > max * 0.6 ? sp : max).replace(/[\s,;:.]+$/, '') + '…';
}

function toChange(line: string): Change | null {
  const m = /^\*\*(.+?)\*\*\s*([:.\-–—]?)\s*(.*)$/.exec(line);
  let title = '', text = line;
  if (m) { title = clean(m[1]).replace(/[:.]+$/, ''); text = m[3]; }
  text = clean(text.replace(/\*\*/g, ''));
  title = cut(title, MAX_TITLE);
  if (!title && !text) return null;
  return { title, text: cut(text, MAX_TEXT) };
}

/** Las notas de una versión en bruto (HTML o Markdown, una cadena o la lista de electron-updater) → novedades por idioma. */
export function parseReleaseNotes(raw: unknown): ReleaseNotes {
  const empty: ReleaseNotes = { items: [] };
  let src = '';
  if (typeof raw === 'string') src = raw;
  else if (Array.isArray(raw)) src = String((raw.find((x) => x && typeof x.note === 'string' && x.note.trim()) as { note?: string } | undefined)?.note ?? '');
  if (!src.trim()) return empty;
  const lines = flatten(src).split('\n');
  const en: Change[] = [], es: Change[] = [], plain: Change[] = [];
  let spanish = false, last: { list: Change[]; raw: string; at: number } | null = null;
  const put = (list: Change[], raw: string) => {
    const c = toChange(raw);
    if (!c) return null;
    list.push(c);
    return { list, raw, at: list.length - 1 };
  };
  for (const ln of lines) {
    const t = ln.trim();
    if (!t) { last = null; continue; }
    const h = /^#+\s*(.*)$/.exec(t);
    if (h) { spanish = /^(espa[ñn]ol|spanish)$/i.test(clean(h[1]).replace(/[:：]$/, '')); last = null; continue; }
    const b = /^[-*•]\s+(.*)$/.exec(t);
    if (b) { last = put(spanish ? es : en, b[1]); continue; }
    if (/^(full changelog|\*\*full changelog)/i.test(t)) continue;
    if (last) {                                              // línea que continúa la viñeta anterior (Markdown con saltos)
      last.raw += ' ' + t;
      const c = toChange(last.raw);
      if (c) last.list[last.at] = c;
    } else { const c = toChange(t); if (c) plain.push(c); }
  }
  const items = en.length ? en : es.length ? [] : plain;   // sin viñetas: los párrafos hacen de lista
  return { items: items.slice(0, MAX_ITEMS), ...(es.length ? { es: es.slice(0, MAX_ITEMS) } : {}) };
}

/** La lista que toca mostrar: la española si la interfaz está en español y la versión la trae; si no, la inglesa. */
export function notesFor(n: ReleaseNotes | null | undefined, lang: string): Change[] {
  if (!n) return [];
  return lang === 'es' && n.es?.length ? n.es : n.items.length ? n.items : (n.es ?? []);
}

/** Compara versiones tipo 1.2.3 (ignora lo que venga tras un guion): <0 si a es anterior, 0 si iguales, >0 si a es posterior. */
export function compareVersions(a: string, b: string): number {
  const p = (v: string) => v.replace(/^v/i, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
