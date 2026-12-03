// Mueve el instalador a la carpeta visible "Instalador" y borra archivos auxiliares del empaquetador.
import { readdirSync, mkdirSync, renameSync, rmSync, existsSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rel = join(root, 'release'), out = join(root, 'Instalador');
mkdirSync(out, { recursive: true });
for (const f of readdirSync(rel)) {
  const p = join(rel, f);
  if (/Setup.*\.exe$/i.test(f)) {
    for (const old of readdirSync(out)) if (/Setup.*\.exe$/i.test(old)) rmSync(join(out, old)); // deja solo la versión nueva
    renameSync(p, join(out, f));
    console.log('✓ instalador en', join(out, f));
  } else if (/\.(blockmap|yml|yaml)$/i.test(f) || f === '__uninstaller-nsis-subtitle-copilot.exe') rmSync(p, { force: true });
}
if (existsSync(join(rel, 'win-unpacked'))) {
  // El empaquetado regenera win-unpacked: se vuelve a poner el .env (clave de Gemini) junto al ejecutable.
  // El instalador NO lo incluye: la clave no viaja dentro del .exe.
  if (existsSync(join(root, '.env'))) { copyFileSync(join(root, '.env'), join(rel, 'win-unpacked', '.env')); console.log('✓ .env copiado a win-unpacked'); }
  console.log('✓ app lista para usar sin instalar en', join(rel, 'win-unpacked'));
}
