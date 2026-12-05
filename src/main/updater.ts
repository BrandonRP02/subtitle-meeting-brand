// Actualizaciones automáticas desde GitHub Releases (electron-updater).
// - App instalada: descarga la nueva versión en segundo plano y ofrece reiniciar para instalarla.
// - Copia portátil (win-unpacked, sin instalador): no se toca; solo avisa de que hay una versión nueva con su enlace.
import { app } from 'electron';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { autoUpdater } from 'electron-updater';

export interface UpdateInfo { version: string; state: 'available' | 'downloading' | 'ready' | 'portable'; url: string }

const RELEASES = 'https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest';

/** ¿Se instaló con el instalador? (tiene desinstalador junto al ejecutable) */
const installed = () => existsSync(join(dirname(process.execPath), 'Uninstall Subtitle Copilot.exe'));

export function startUpdater(onInfo: (u: UpdateInfo) => void) {
  if (!app.isPackaged) return;
  const portable = !installed();
  autoUpdater.autoDownload = !portable;
  autoUpdater.autoInstallOnAppQuit = !portable;
  autoUpdater.logger = null;
  autoUpdater.on('update-available', (i) => onInfo({ version: i.version, state: portable ? 'portable' : 'downloading', url: RELEASES }));
  autoUpdater.on('update-downloaded', (i) => onInfo({ version: i.version, state: 'ready', url: RELEASES }));
  autoUpdater.on('error', () => { /* sin internet o sin versiones publicadas: se reintenta más tarde */ });
  const check = () => void autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 15000);              // tras el arranque, sin competir con él
  setInterval(check, 6 * 3600000);       // y cada 6 horas
}

/** Cierra la app e instala la actualización descargada. */
export const installUpdate = () => autoUpdater.quitAndInstall(false, true);
