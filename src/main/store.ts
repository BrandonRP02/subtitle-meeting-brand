import { app, safeStorage } from 'electron';
import { dirname, join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, type Meeting, type Settings } from '../shared';
import { downloadDir } from './setup';
import { T } from '../i18n';

/** Recursos incluidos con la app (en desarrollo, la carpeta resources del proyecto). */
const bundledRes = () => (app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources'));
/** Ruta de un recurso (motor o modelo de Whisper): el incluido con la app si existe; si no, el descargado en el primer
 *  arranque (carpeta de datos del usuario). En la app instalada, lo que falta se descarga ahí. */
export const resPath = (...p: string[]) => {
  for (const base of [bundledRes(), downloadDir()]) if (existsSync(join(base, ...p))) return join(base, ...p);
  return join(app.isPackaged ? downloadDir() : bundledRes(), ...p);
};

export const dataDir = () => {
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
let envCache: string | null = null;

// ---------- Secretos (clave de Gemini, enlace privado del calendario, token de Notion) ----------
// Se guardan cifrados con DPAPI de Windows (solo tu usuario de Windows puede descifrarlos) y nunca vuelven a la interfaz.
const SECRET_FILES = { gemini: 'gemini.key', calendar: 'calendar.key', notion: 'notion.key' } as const;
export type SecretName = keyof typeof SECRET_FILES;
const secretCache: Partial<Record<SecretName, string>> = {};
const secretFile = (n: SecretName) => join(dataDir(), SECRET_FILES[n]);

export function getSecret(n: SecretName): string {
  if (secretCache[n] !== undefined) return secretCache[n]!;
  try {
    const raw = readFileSync(secretFile(n));
    secretCache[n] = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
  } catch { secretCache[n] = ''; }
  return secretCache[n]!;
}
export function setSecret(n: SecretName, value: string) {
  const v = value.trim();
  secretCache[n] = v;
  if (!v) { if (existsSync(secretFile(n))) unlinkSync(secretFile(n)); return; }
  writeFileSync(secretFile(n), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(v) : Buffer.from(v, 'utf8'));
}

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

const storedKey = () => getSecret('gemini');

export const getGeminiKey = (): string => storedKey() || envKey();
/** De dónde sale la clave en uso (para mostrarlo en Ajustes). */
export const geminiKeySource = (): 'ajustes' | 'env' | '' => (storedKey() ? 'ajustes' : envKey() ? 'env' : '');
export const setGeminiKey = (key: string) => setSecret('gemini', key);

// Los ids son UUID: cualquier otra cosa se rechaza (evita que un id con "..\\" lea o borre archivos fuera de la carpeta)
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mfile = (id: string) => {
  if (!ID.test(id)) throw new Error(T('Invalid meeting ID'));
  return join(dataDir(), 'meetings', `${id}.json`);
};
export const saveMeeting = (m: Meeting) => writeFileSync(mfile(m.id), JSON.stringify(m));
export const getMeeting = (id: string): Meeting | null =>
  existsSync(mfile(id)) ? JSON.parse(readFileSync(mfile(id), 'utf8')) : null;
export const deleteMeeting = (id: string) => existsSync(mfile(id)) && unlinkSync(mfile(id));
/** Todas las reuniones completas (con transcripción), para buscar y preguntar. */
export function allMeetings(): Meeting[] {
  return readdirSync(join(dataDir(), 'meetings'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => { try { return JSON.parse(readFileSync(join(dataDir(), 'meetings', f), 'utf8')) as Meeting; } catch { return null; } })
    .filter((m): m is Meeting => !!m)
    .sort((a, b) => b.startedAt - a.startedAt);
}
export function listMeetings(): Omit<Meeting, 'segments'>[] {
  return readdirSync(join(dataDir(), 'meetings'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const { segments, ...rest } = JSON.parse(readFileSync(join(dataDir(), 'meetings', f), 'utf8')) as Meeting;
      return rest;
    })
    .sort((a, b) => b.startedAt - a.startedAt);
}
