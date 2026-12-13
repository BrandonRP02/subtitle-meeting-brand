// Traduce el HTML estático (escrito en inglés) al idioma de la interfaz. Se recogen UNA vez, al cargar, los textos y
// atributos del HTML original; así cambiar de idioma no toca el contenido que la app pinta después (subtítulos,
// reuniones…), aunque alguna frase coincidiera con un texto de la interfaz.
import { getLang, setLang, T } from '../i18n';

const ATTRS = ['placeholder', 'title'] as const;
const texts: [Text, string, string, string][] = []; // nodo, texto original (normalizado), espacio delante, espacio detrás
const attrs: [Element, string, string][] = [];
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function collect(root: ParentNode) {
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script, style, [translate="no"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.nodeValue ?? '';
    const key = norm(raw);
    if (!key || !/\p{L}/u.test(key)) continue;
    texts.push([n as Text, key, /^\s/.test(raw) ? ' ' : '', /\s$/.test(raw) ? ' ' : '']);
  }
  root.querySelectorAll('*').forEach((el) => {
    if (el.closest('[translate="no"]')) return;
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v && /\p{L}/u.test(v)) attrs.push([el, a, v]); }
  });
}

let collected = false;
/** Aplica el idioma al HTML estático. La primera llamada recoge los textos originales. */
export function localizeStatic(lang?: string) {
  if (lang) setLang(lang);
  if (!collected) { collect(document.body); collected = true; }
  document.documentElement.lang = getLang();
  for (const [node, key, pre, post] of texts) node.nodeValue = pre + T(key) + post;
  for (const [el, a, v] of attrs) el.setAttribute(a, T(v));
}

// Lo que la app pinta después (las conversaciones de Entrevista, Estudio, Enseñar y Coach) no se traduce aquí: cada mensaje
// se vuelve a pintar entero en el idioma nuevo (ver chat.ts).

/** Idioma guardado la última vez: se aplica al instante, antes de que lleguen los ajustes (evita un parpadeo en inglés). */
export function cachedLang(): string | undefined {
  try { return localStorage.getItem('uiLang') ?? undefined; } catch { return undefined; }
}
export function cacheLang(lang: string) {
  try { localStorage.setItem('uiLang', lang); } catch { /* sin almacenamiento */ }
}
