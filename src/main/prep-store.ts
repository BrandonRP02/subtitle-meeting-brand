// Almacenamiento local de la preparación: biblioteca de documentos (CV, oferta, apuntes…) y progreso de repaso.
// Todo queda en %APPDATA%\Subtitle Copilot\data: nada sale del equipo (aquí no se usa ninguna IA ni ningún servicio).
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Attempt, DocKind, DocMeta, PrepDoc, PrepTab } from '../shared';
import type { Review } from './srs';
import { dataDir } from './store';
import { cleanText, wordCount } from './docs';
import { MAX_CHARS } from './extract';
import { T } from '../i18n';

const KINDS: DocKind[] = ['notes', 'qa', 'assignment', 'cv', 'job', 'iq'];
const MAX_DOCS = 300;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const libDir = () => { const d = join(dataDir(), 'library'); mkdirSync(d, { recursive: true }); return d; };
const indexFile = () => join(libDir(), 'index.json');
const textFile = (id: string) => {
  if (!ID.test(id)) throw new Error(T('Invalid document ID'));
  return join(libDir(), `${id}.txt`);
};

function readIndex(): DocMeta[] {
  try { const a = JSON.parse(readFileSync(indexFile(), 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; }
}
const writeIndex = (a: DocMeta[]) => writeFileSync(indexFile(), JSON.stringify(a));

const texts = new Map<string, string>();
const textOf = (id: string): string => {
  let t = texts.get(id);
  if (t === undefined) { try { t = readFileSync(textFile(id), 'utf8'); } catch { t = ''; } texts.set(id, t); }
  return t;
};

export const listDocs = (): DocMeta[] => readIndex().sort((a, b) => b.addedAt - a.addedAt);

/** Documentos completos (con su texto), opcionalmente solo de unos tipos y de una asignatura. */
export function getDocs(kinds?: DocKind[], subject?: string): PrepDoc[] {
  return readIndex()
    .filter((m) => (!kinds || kinds.includes(m.kind)) && (!subject || m.subject === subject))
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((m) => ({ ...m, text: textOf(m.id) }));
}
export const getDoc = (id: string): PrepDoc | null => {
  const m = readIndex().find((x) => x.id === id);
  return m ? { ...m, text: textOf(id) } : null;
};

export function addDoc(d: { title?: string; subject?: string; kind: string; text: string; tab?: PrepTab; session?: string }): DocMeta {
  const kind = KINDS.find((k) => k === d.kind);
  if (!kind) throw new Error(T('Unknown document type'));
  const text = cleanText(String(d.text ?? '')).slice(0, MAX_CHARS);
  if (!text) throw new Error(T('The document is empty.'));
  const index = readIndex();
  if (index.length >= MAX_DOCS) throw new Error(T('The library is full (300 documents). Delete some first.'));
  const firstLine = text.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').trim() ?? '';
  const meta: DocMeta = {
    id: randomUUID(), kind,
    title: (String(d.title ?? '').trim() || firstLine || T('Untitled')).slice(0, 120),
    subject: String(d.subject ?? '').trim().slice(0, 60),
    addedAt: Date.now(), words: wordCount(text),
    ...(d.tab && d.session ? { tab: d.tab, session: d.session } : {}),
  };
  writeFileSync(textFile(meta.id), text);
  texts.set(meta.id, text);
  writeIndex([...index, meta]);
  return meta;
}

export function deleteDoc(id: string): void {
  const f = textFile(id);
  if (existsSync(f)) unlinkSync(f);
  texts.delete(id);
  writeIndex(readIndex().filter((m) => m.id !== id));
}

// ---------- Progreso ----------
/** La sesión actual de una pestaña. `legacy`: es la primera, y también usa los documentos de antes de existir las sesiones. */
export interface PrepSession { id: string; startedAt: number; legacy: boolean; exam?: string /* Estudio: fecha del examen AAAA-MM-DD */ }
export interface PrepState {
  srs: Record<string, Review>; history: Attempt[]; sessions?: Partial<Record<PrepTab, PrepSession>>;
  xp?: number;               // puntos de experiencia (antes vivían en el almacenamiento de la ventana)
  lastReminder?: string;     // día (AAAA-MM-DD) del último aviso de repaso
}
const stateFile = () => join(dataDir(), 'prep.json');

export function loadPrep(): PrepState {
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8'));
    return {
      srs: s && typeof s.srs === 'object' && s.srs ? s.srs : {}, history: Array.isArray(s?.history) ? s.history : [],
      sessions: s && typeof s.sessions === 'object' && s.sessions ? s.sessions : {},
      xp: Number.isFinite(s?.xp) ? Math.max(0, Math.floor(s.xp)) : 0,
      ...(typeof s?.lastReminder === 'string' ? { lastReminder: s.lastReminder } : {}),
    };
  } catch { return { srs: {}, history: [], sessions: {} }; }
}

// ---------- Sesiones: qué documentos ve cada pestaña ----------
/** Tipos de documento que usa cada pestaña. */
export const TAB_KINDS: Record<PrepTab, DocKind[]> = { interview: ['cv', 'job', 'iq'], study: ['notes', 'qa', 'assignment'], teach: ['notes', 'qa'], coach: [] };

/** ¿Vale este documento en la sesión actual de esa pestaña? */
export const inSession = (m: DocMeta, tab: PrepTab, s: PrepSession) =>
  TAB_KINDS[tab].includes(m.kind) && (m.session ? m.session === s.id : s.legacy);

/** Documentos de la sesión actual de una pestaña (opcionalmente solo unos tipos y una asignatura), con su texto. */
export function sessionDocs(tab: PrepTab, s: PrepSession, kinds?: DocKind[], subject?: string): PrepDoc[] {
  return readIndex()
    .filter((m) => inSession(m, tab, s) && (!kinds || kinds.includes(m.kind)) && (!subject || m.subject === subject))
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((m) => ({ ...m, text: textOf(m.id) }));
}

// ---------- Papelera: «Nueva sesión» se puede deshacer durante 7 días ----------
interface TrashEntry { tab: PrepTab; at: number; old: PrepSession; next: PrepSession; docs: DocMeta[] }
export const TRASH_DAYS = 7;
const trashDir = () => { const d = join(libDir(), 'trash'); mkdirSync(d, { recursive: true }); return d; };
const trashFile = (id: string) => { if (!ID.test(id)) throw new Error(T('Invalid document ID')); return join(trashDir(), `${id}.txt`); };
const trashIndexFile = () => join(trashDir(), 'index.json');
function readTrash(): TrashEntry[] { try { const a = JSON.parse(readFileSync(trashIndexFile(), 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } }
const writeTrash = (a: TrashEntry[]) => writeFileSync(trashIndexFile(), JSON.stringify(a));
/** Borra de verdad lo que hay en la papelera de esas entradas. */
function dropTrash(entries: TrashEntry[]) {
  for (const e of entries) for (const m of e.docs) { try { unlinkSync(trashFile(m.id)); } catch { /* ya no está */ } }
}

/**
 * Sesión nueva desde cero: los documentos de la sesión que termina (y los de antes de las sesiones que ya no use ninguna
 * pestaña) salen de la biblioteca y van a la papelera, de donde se pueden recuperar con «Deshacer» durante 7 días.
 * Solo se guarda el último cambio de cada pestaña. Devuelve cuántos documentos salieron.
 */
export function endSession(tab: PrepTab, old: PrepSession, all: Partial<Record<PrepTab, PrepSession>>, next?: PrepSession): number {
  const legacyTabs = (Object.keys(all) as PrepTab[]).filter((t) => all[t]?.legacy);
  const index = readIndex();
  const gone = index.filter((m) => {
    if (m.session) return m.session === old.id;
    return !legacyTabs.some((t) => TAB_KINDS[t].includes(m.kind));          // de antes: sale cuando ninguna pestaña lo usa ya
  });
  const trash = readTrash();
  dropTrash(trash.filter((e) => e.tab === tab));                            // el «deshacer» anterior de esta pestaña ya no vale
  for (const m of gone) {
    const f = textFile(m.id);
    try { if (existsSync(f)) renameSync(f, trashFile(m.id)); } catch { /* si no se puede mover, se pierde como antes */ }
    texts.delete(m.id);
  }
  const ids = new Set(gone.map((m) => m.id));
  writeIndex(index.filter((m) => !ids.has(m.id)));
  writeTrash([...trash.filter((e) => e.tab !== tab), ...(gone.length && next ? [{ tab, at: Date.now(), old, next, docs: gone }] : [])]);
  return gone.length;
}

/**
 * Deshace la última «Nueva sesión» de la pestaña: vuelven sus documentos y la sesión anterior. Lo que hayas añadido en la
 * sesión nueva no se pierde: pasa a la sesión recuperada. Devuelve la sesión anterior, o null si no hay nada que deshacer.
 */
export function undoSession(tab: PrepTab, current: PrepSession): { session: PrepSession; restored: number } | null {
  const trash = readTrash();
  const e = trash.find((x) => x.tab === tab && x.next.id === current.id && Date.now() - x.at < TRASH_DAYS * 86400000);
  if (!e) return null;
  const index = readIndex().map((m) => (m.session === current.id ? { ...m, session: e.old.id } : m));
  let restored = 0;
  for (const m of e.docs) {
    try { renameSync(trashFile(m.id), textFile(m.id)); index.push(m); restored++; } catch { /* el archivo ya no está */ }
  }
  writeIndex(index);
  writeTrash(trash.filter((x) => x !== e));
  return { session: e.old, restored };
}

/** ¿Hay una «Nueva sesión» que deshacer en esta pestaña? (cuántos documentos volverían) */
export const undoable = (tab: PrepTab, current: PrepSession) =>
  readTrash().find((x) => x.tab === tab && x.next.id === current.id && Date.now() - x.at < TRASH_DAYS * 86400000)?.docs.length ?? 0;

/** Vacía lo que lleva más de 7 días en la papelera. */
export function purgeTrash(now = Date.now()) {
  const trash = readTrash();
  const old = trash.filter((e) => now - e.at >= TRASH_DAYS * 86400000);
  if (!old.length) return;
  dropTrash(old);
  writeTrash(trash.filter((e) => !old.includes(e)));
}
export const savePrep = (s: PrepState) => writeFileSync(stateFile(), JSON.stringify(s));
