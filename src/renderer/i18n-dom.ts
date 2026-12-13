// Traduce el HTML estático (escrito en inglés) al idioma de la interfaz. Se recogen UNA vez, al cargar, los textos y
// atributos del HTML original; así cambiar de idioma no toca el contenido que la app pinta después (subtítulos,
// reuniones…), aunque alguna frase coincidiera con un texto de la interfaz.
import { getLang, setLang, T, translateRendered } from '../i18n';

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

// Contenido que es del usuario o sale de sus documentos: nunca se traduce aunque coincida con una frase de la interfaz.
const OWN = '.qtext, .fc-front, .fc-back, .t, textarea, .passage, script, style, [translate="no"]';

/**
 * Pone en el idioma actual lo que la interfaz ya había pintado (tarjetas, chips, botones, mensajes…): cada texto que es una
 * frase del diccionario, también con huecos como «{n} palabras», se cambia por su traducción. Se llama tras repintar lo que
 * se puede repintar; esto recoge lo que quede. Los textos de los documentos del usuario no se tocan.
 */
export function retranslate(root: ParentNode) {
  const to = getLang();
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(OWN) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  for (const n of nodes) {
    const raw = n.nodeValue ?? '';
    const r = translateRendered(raw, to);
    if (r !== null) n.nodeValue = (/^\s/.test(raw) ? ' ' : '') + r + (/\s$/.test(raw) ? ' ' : '');
  }
  root.querySelectorAll('[placeholder], [title]').forEach((el) => {
    if (el.closest('[translate="no"], .qtext, .fc-front, .fc-back, .t, .passage')) return;
    for (const a of ATTRS) { const v = el.getAttribute(a); const r = v ? translateRendered(v, to) : null; if (r !== null) el.setAttribute(a, r); }
  });
}

/** Idioma guardado la última vez: se aplica al instante, antes de que lleguen los ajustes (evita un parpadeo en inglés). */
export function cachedLang(): string | undefined {
  try { return localStorage.getItem('uiLang') ?? undefined; } catch { return undefined; }
}
export function cacheLang(lang: string) {
  try { localStorage.setItem('uiLang', lang); } catch { /* sin almacenamiento */ }
}
