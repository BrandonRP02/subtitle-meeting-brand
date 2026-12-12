// Sustituto mínimo de «electron» para las pruebas (scripts/test.mjs lo pone en lugar del paquete real):
// solo lo que usan los módulos que se prueban sin abrir la aplicación.
type Handler = (...a: any[]) => unknown;
export const handlers = new Map<string, Handler>();
export const ipcMain = { handle: (channel: string, fn: Handler) => { handlers.set(channel, fn); } };
export const dialog = {
  files: [] as string[],
  showOpenDialog: async () => ({ canceled: !dialog.files.length, filePaths: dialog.files }),
};
export const app = { dir: '', getPath: () => app.dir, isPackaged: false, getAppPath: () => process.cwd() };
export const safeStorage = { isEncryptionAvailable: () => false };
