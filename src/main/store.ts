import { app, safeStorage } from 'electron';
import { dirname, join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, type Meeting, type Settings } from '../shared';

export const resPath = (...p: string[]) =>
  app.isPackaged ? join(process.resourcesPath, 'resources', ...p) : join(app.getAppPath(), 'resources', ...p);

const dataDir = () => {
  const d = join(app.getPath('userData'), 'data');
  mkdirSync(join(d, 'meetings'), { recursive: true });
  return d;
};

const SCHEMA = 6; // v6: Gemini 3.5 Flash-Lite · v5: IA por API (Gemini) · v4: LLM llama3.2:3b · v3: Whisper large-v3-turbo

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(readFileSync(join(dataDir(), 'settings.json'), 'utf8'));
    const merged: Settings = { ...DEFAULT_SETTINGS, ...saved };
    if (saved.schema !== SCHEMA) {
      merged.whisperModel = DEFAULT_SETTINGS.whisperModel;
      merged.whisperThreads = DEFAULT_SETTINGS.whisperThreads;
      merged.llmModel = DEFAULT_SETTINGS.llmModel;
      merged.geminiModel = DEFAULT_SETTINGS.geminiModel;
    }
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export function saveSettings(s: Settings) {
  writeFileSync(join(dataDir(), 'settings.json'), JSON.stringify({ ...s, schema: SCHEMA }, null, 2));
}

// ---------- Clave de API de Gemini ----------
// Orígenes, por prioridad: 1) la guardada desde Ajustes (cifrada con DPAPI de Windows), 2) GEMINI_API_KEY en un archivo
// .env junto al ejecutable (app empaquetada) o en la carpeta del proyecto (npm start).
const secretFile = () => join(dataDir(), 'gemini.key');
let keyCache: string | null = null;
let envCache: string | null = null;

/** Lee GEMINI_API_KEY de un .env (formato CLAVE=valor; admite comillas y comentarios con #). */
function envKey(): string {
  if (envCache !== null) return envCache;
  envCache = '';
  const dirs = app.isPackaged ? [dirname(process.execPath)] : [app.getAppPath()];
  for (const d of dirs) {
    try {
      for (const line of readFileSync(join(d, '.env'), 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*GEMINI_API_KEY\s*=\s*(.*?)\s*$/);
        if (m) { envCache = m[1].replace(/^(['"])(.*)\1$/, '$2').replace(/\s+#.*$/, '').trim(); return envCache; }
      }
    } catch { /* sin .env en esta carpeta */ }
  }
  return envCache;
}

function storedKey(): string {
  if (keyCache !== null) return keyCache;
  try {
    const raw = readFileSync(secretFile());
    keyCache = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
  } catch { keyCache = ''; }
  return keyCache;
}

export const getGeminiKey = (): string => storedKey() || envKey();
/** De dónde sale la clave en uso (para mostrarlo en Ajustes). */
export const geminiKeySource = (): 'ajustes' | 'env' | '' => (storedKey() ? 'ajustes' : envKey() ? 'env' : '');
export function setGeminiKey(key: string) {
  keyCache = key.trim();
  if (!keyCache) { if (existsSync(secretFile())) unlinkSync(secretFile()); return; }
  writeFileSync(secretFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(keyCache) : Buffer.from(keyCache, 'utf8'));
}

// Los ids son UUID: cualquier otra cosa se rechaza (evita que un id con "..\\" lea o borre archivos fuera de la carpeta)
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mfile = (id: string) => {
  if (!ID.test(id)) throw new Error('Identificador de reunión no válido');
  return join(dataDir(), 'meetings', `${id}.json`);
};
export const saveMeeting = (m: Meeting) => writeFileSync(mfile(m.id), JSON.stringify(m));
export const getMeeting = (id: string): Meeting | null =>
  existsSync(mfile(id)) ? JSON.parse(readFileSync(mfile(id), 'utf8')) : null;
export const deleteMeeting = (id: string) => existsSync(mfile(id)) && unlinkSync(mfile(id));
export function listMeetings(): Omit<Meeting, 'segments'>[] {
  return readdirSync(join(dataDir(), 'meetings'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const { segments, ...rest } = JSON.parse(readFileSync(join(dataDir(), 'meetings', f), 'utf8')) as Meeting;
      return rest;
    })
    .sort((a, b) => b.startedAt - a.startedAt);
}
