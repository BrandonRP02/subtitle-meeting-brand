// Sustituto mínimo de «electron» para las pruebas (scripts/test.mjs lo pone en lugar del paquete real):
// solo lo que usan los módulos que se prueban sin abrir la aplicación.
type Handler = (...a: any[]) => unknown;
export const handlers = new Map<string, Handler>();
export const ipcMain = { handle: (channel: string, fn: Handler) => { handlers.set(channel, fn); } };
export const dialog = {
  files: [] as string[],
  showOpenDialog: async () => ({ canceled: !dialog.files.length, filePaths: dialog.files }),
  saveTo: '' as string,                                  // ruta que «elige» el usuario al guardar (vacía: cancela)
  showSaveDialog: async () => ({ canceled: !dialog.saveTo, filePath: dialog.saveTo || undefined }),
};
export const app = { dir: '', getPath: () => app.dir, isPackaged: false, getAppPath: () => process.cwd() };
export const safeStorage = { isEncryptionAvailable: () => false };
// net.fetch de Chromium → el fetch de Node (las pruebas lo sustituyen por un servidor simulado)
export const net = { fetch: (url: string, init?: RequestInit) => globalThis.fetch(url, init) };
