// Almacenamiento local de la preparación: biblioteca de documentos (CV, oferta, apuntes…) y progreso de repaso.
// Todo queda en %APPDATA%\Subtitle Copilot\data: nada sale del equipo (aquí no se usa ninguna IA ni ningún servicio).
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Attempt, DocKind, DocMeta, PrepDoc } from '../shared';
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

export function addDoc(d: { title?: string; subject?: string; kind: string; text: string }): DocMeta {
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
export interface PrepState { srs: Record<string, Review>; history: Attempt[] }
const stateFile = () => join(dataDir(), 'prep.json');

export function loadPrep(): PrepState {
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8'));
    return { srs: s && typeof s.srs === 'object' && s.srs ? s.srs : {}, history: Array.isArray(s?.history) ? s.history : [] };
  } catch { return { srs: {}, history: [] }; }
}
export const savePrep = (s: PrepState) => writeFileSync(stateFile(), JSON.stringify(s));
