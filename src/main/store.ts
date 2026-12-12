import { app, safeStorage } from 'electron';
import { dirname, join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { migrateSettings, providerInfo, type KeySource, type Meeting, type ProviderId, type Settings } from '../shared';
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

const SCHEMA = 7; // v7: sin IA local, varios proveedores de API · v6: Gemini 3.5 Flash-Lite · v5: IA por API (Gemini) · v3: Whisper large-v3-turbo

export function loadSettings(): Settings {
  try {
    return migrateSettings(JSON.parse(readFileSync(join(dataDir(), 'settings.json'), 'utf8')));
  } catch {
    return migrateSettings({ schema: SCHEMA });
  }
}
export function saveSettings(s: Settings) {
  writeFileSync(join(dataDir(), 'settings.json'), JSON.stringify({ ...s, schema: SCHEMA }, null, 2));
}

// ---------- Secretos: claves de API, enlace privado del calendario y token de Notion ----------
// Se guardan cifrados con DPAPI de Windows (solo tu usuario de Windows puede descifrarlos) y NUNCA vuelven a la interfaz:
// Ajustes solo sabe si hay una guardada. Orígenes de una clave de API, por prioridad: 1) la guardada desde Ajustes,
// 2) la variable del proveedor (p. ej. GEMINI_API_KEY) en un archivo .env junto al ejecutable (app empaquetada) o en la
// carpeta del proyecto (npm start). Ese .env está en .gitignore.
export type SecretName = 'calendar' | 'notion' | `key-${ProviderId}`;
const secretFile = (n: SecretName) => join(dataDir(), n === 'key-gemini' ? 'gemini.key' : n.startsWith('key-') ? `${n.slice(4)}.key` : `${n}.key`);
const secretCache: Partial<Record<SecretName, string>> = {};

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

/** Lee una variable (CLAVE=valor; admite comillas y comentarios con #) de un .env. */
const envCache = new Map<string, string>();
function envKey(name: string): string {
  const hit = envCache.get(name);
  if (hit !== undefined) return hit;
  envCache.set(name, '');
  const dirs = app.isPackaged ? [dirname(process.execPath)] : [app.getAppPath()];
  for (const d of dirs) {
    try {
      for (const line of readFileSync(join(d, '.env'), 'utf8').split(/\r?\n/)) {
        const m = line.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`));
        if (m) {
          const q = m[1].match(/^(['"])(.*?)\1(?:\s+#.*)?$/);   // "valor" # comentario
          const v = (q ? q[2] : m[1].replace(/\s+#.*$/, '')).trim();
          envCache.set(name, v);
          return v;
        }
      }
    } catch { /* sin .env en esta carpeta */ }
  }
  return '';
}

const storedKey = (p: ProviderId) => getSecret(`key-${p}`);
export const getApiKey = (p: ProviderId): string => storedKey(p) || envKey(providerInfo(p).env);
/** De dónde sale la clave en uso (para mostrarlo en Ajustes). */
export const apiKeySource = (p: ProviderId): KeySource => (storedKey(p) ? 'ajustes' : envKey(providerInfo(p).env) ? 'env' : '');
export const setApiKey = (p: ProviderId, key: string) => setSecret(`key-${p}`, key);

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
