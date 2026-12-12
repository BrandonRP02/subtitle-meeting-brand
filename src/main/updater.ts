// Actualizaciones automáticas desde GitHub Releases (electron-updater).
// - App instalada: descarga la nueva versión en segundo plano y ofrece reiniciar para instalarla.
// - Copia portátil (win-unpacked, sin instalador): no se toca; solo avisa de que hay una versión nueva con su enlace.
// - Cada aviso lleva las novedades de la versión (las notas publicadas en GitHub), y tras instalarla se vuelven a mostrar una vez.
import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { autoUpdater } from 'electron-updater';
import { compareVersions, parseReleaseNotes, type ReleaseNotes } from './release-notes';

export interface UpdateInfo { version: string; state: 'available' | 'downloading' | 'ready' | 'portable'; url: string; notes: ReleaseNotes }

const RELEASES = 'https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest';

/** ¿Se instaló con el instalador? (tiene desinstalador junto al ejecutable) */
const installed = () => existsSync(join(dirname(process.execPath), 'Uninstall Subtitle Copilot.exe'));

// Novedades de la versión descargada: se guardan para enseñarlas cuando la app arranque ya actualizada.
const pendingFile = () => join(app.getPath('userData'), 'data', 'whatsnew.json');
function rememberNotes(version: string, notes: ReleaseNotes) {
  try {
    mkdirSync(dirname(pendingFile()), { recursive: true });
    writeFileSync(pendingFile(), JSON.stringify({ version, notes }));
  } catch { /* sin disco no hay novedades tras reiniciar; el aviso de antes ya se mostró */ }
}

/** Si la app acaba de actualizarse a la versión que dejó apuntada, sus novedades (una sola vez: se borran con dismissWhatsNew). */
export function justUpdated(current = app.getVersion()): { version: string; notes: ReleaseNotes } | null {
  try {
    const p = JSON.parse(readFileSync(pendingFile(), 'utf8')) as { version?: unknown; notes?: ReleaseNotes };
    if (typeof p.version !== 'string' || !p.notes) { dismissWhatsNew(); return null; }
    const c = compareVersions(p.version, current);
    if (c === 0) return { version: p.version, notes: p.notes };
    if (c < 0) dismissWhatsNew();                 // ya hay una versión posterior instalada: esas novedades quedaron atrás
  } catch { /* nada pendiente */ }
  return null;
}
export const dismissWhatsNew = () => rmSync(pendingFile(), { force: true });

export function startUpdater(onInfo: (u: UpdateInfo) => void) {
  if (!app.isPackaged) return;
  const portable = !installed();
  autoUpdater.autoDownload = !portable;
  autoUpdater.autoInstallOnAppQuit = !portable;
  autoUpdater.logger = null;
  autoUpdater.on('update-available', (i) => onInfo({ version: i.version, state: portable ? 'portable' : 'downloading', url: RELEASES, notes: parseReleaseNotes(i.releaseNotes) }));
  autoUpdater.on('update-downloaded', (i) => {
    const notes = parseReleaseNotes(i.releaseNotes);
    rememberNotes(i.version, notes);
    onInfo({ version: i.version, state: 'ready', url: RELEASES, notes });
  });
  autoUpdater.on('error', () => { /* sin internet o sin versiones publicadas: se reintenta más tarde */ });
  const check = () => void autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 15000);              // tras el arranque, sin competir con él
  setInterval(check, 6 * 3600000);       // y cada 6 horas
}

/** Cierra la app e instala la actualización descargada. */
export const installUpdate = () => autoUpdater.quitAndInstall(false, true);
