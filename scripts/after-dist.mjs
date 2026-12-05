// Tras empaquetar: mueve el instalador a la carpeta visible "Instalador" (con latest.yml, que necesitan las
// actualizaciones automáticas si lo subes a mano a GitHub Releases) y deja la copia portátil (win-unpacked) lista para
// usar sin conexión: con el motor de voz y los modelos que ya tienes descargados y con tu .env.
import { readdirSync, mkdirSync, renameSync, rmSync, existsSync, copyFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rel = join(root, 'release'), out = join(root, 'Instalador');
mkdirSync(out, { recursive: true });
const isSetup = (f) => /Setup.*\.exe(\.blockmap)?$/i.test(f);
const fresh = readdirSync(rel).filter((f) => isSetup(f) || f === 'latest.yml');
// primero se quita la versión anterior (si hay una nueva que la sustituya), luego se mueve la nueva
if (fresh.length) for (const old of readdirSync(out)) if (isSetup(old) || old === 'latest.yml') rmSync(join(out, old));
for (const f of readdirSync(rel)) {
  const p = join(rel, f);
  if (fresh.includes(f)) {
    renameSync(p, join(out, f));
    console.log('✓', join(out, f));
  } else if (/\.(yml|yaml)$/i.test(f) || f === '__uninstaller-nsis-subtitle-copilot.exe') rmSync(p, { force: true });
}
const unpacked = join(rel, 'win-unpacked');
if (existsSync(unpacked)) {
  // El instalador ya no incluye el motor de voz (se descarga la primera vez). La copia portátil sí lo lleva, copiado
  // de resources/ del proyecto, para que siga funcionando sin descargar nada.
  for (const d of ['whisper', 'models']) {
    const src = join(root, 'resources', d);
    if (existsSync(src)) cpSync(src, join(unpacked, 'resources', 'resources', d), { recursive: true, filter: (s) => !/\.part$/.test(s) });
  }
  // La clave no va dentro del instalador: solo en tu copia local
  if (existsSync(join(root, '.env'))) { copyFileSync(join(root, '.env'), join(unpacked, '.env')); console.log('✓ .env copiado a win-unpacked'); }
  console.log('✓ app lista para usar sin instalar en', unpacked);
}
