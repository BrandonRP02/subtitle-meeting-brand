// Genera las imágenes del instalador (NSIS): build/installerSidebar.bmp (164×314, páginas de bienvenida y final) y
// build/installerHeader.bmp (150×57, cabecera de las demás páginas), a partir de assets/logo.svg.
// Uso: node scripts/make-installer-art.mjs [carpeta-para-copias-PNG]
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const logo = readFileSync(join(root, 'assets', 'logo.svg'));
const logoPng = (size) => sharp(logo, { density: 384 }).resize(size, size).png().toBuffer();
mkdirSync(join(root, 'build'), { recursive: true });

/** BMP de 24 bits (lo que pide NSIS): filas de abajo arriba, en orden BGR y con cada fila rellenada a múltiplo de 4 bytes. */
function bmp24(rgb, w, h) {
  const rowSize = Math.ceil((w * 3) / 4) * 4;
  const out = Buffer.alloc(54 + rowSize * h);
  out.write('BM', 0);
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18);
  out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(rowSize * h, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 3;
    let o = 54 + y * rowSize;
    for (let x = 0; x < w; x++) { out[o++] = rgb[src + x * 3 + 2]; out[o++] = rgb[src + x * 3 + 1]; out[o++] = rgb[src + x * 3]; }
  }
  return out;
}

async function render(name, svg, overlays) {
  const base = sharp(Buffer.from(svg)).composite(overlays);
  const png = await base.clone().png().toBuffer();
  const { data, info } = await base.flatten({ background: '#ffffff' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  writeFileSync(join(root, 'build', `${name}.bmp`), bmp24(data, info.width, info.height));
  if (process.argv[2]) { mkdirSync(process.argv[2], { recursive: true }); writeFileSync(join(process.argv[2], `${name}.png`), png); }
  console.log(`✓ build/${name}.bmp (${info.width}×${info.height})`);
}

// ── Lateral: el azul oscuro de la app, con luces cian y azul, el logo y unas «líneas de subtítulo» y un ecualizador
const bars = [26, 54, 38, 78, 50, 92, 60, 40, 72, 34, 22]
  .map((h, i) => `<rect x="${14 + i * 13}" y="${300 - h}" width="8" height="${h}" rx="4" fill="url(#eq)" opacity="${0.55 + (i % 3) * 0.15}"/>`).join('');
await render('installerSidebar', `
<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314" viewBox="0 0 164 314">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#08122a"/><stop offset="0.55" stop-color="#0d2a56"/><stop offset="1" stop-color="#0a5d80"/></linearGradient>
    <radialGradient id="g1" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#22d3ee" stop-opacity="0.55"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></radialGradient>
    <radialGradient id="g2" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#3b82f6" stop-opacity="0.5"/><stop offset="1" stop-color="#3b82f6" stop-opacity="0"/></radialGradient>
    <linearGradient id="eq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a5f3fc"/><stop offset="1" stop-color="#38bdf8"/></linearGradient>
  </defs>
  <rect width="164" height="314" fill="url(#bg)"/>
  <circle cx="30" cy="40" r="120" fill="url(#g1)"/>
  <circle cx="150" cy="270" r="130" fill="url(#g2)"/>
  <rect x="26" y="178" width="112" height="9" rx="4.5" fill="#fff" opacity="0.9"/>
  <rect x="40" y="196" width="84" height="9" rx="4.5" fill="#fff" opacity="0.6"/>
  <rect x="32" y="214" width="100" height="9" rx="4.5" fill="#fff" opacity="0.35"/>
  ${bars}
  <rect x="0" y="0" width="164" height="314" fill="none" stroke="#ffffff" stroke-opacity="0.06"/>
</svg>`, [{ input: await logoPng(92), left: 36, top: 48 }]);

// ── Cabecera (sobre blanco, como las páginas del asistente): el logo y unas barritas de voz
await render('installerHeader', `
<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57" viewBox="0 0 150 57">
  <defs><linearGradient id="eq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>
  <rect width="150" height="57" fill="#ffffff"/>
  <rect x="22" y="30" width="6" height="12" rx="3" fill="url(#eq)" opacity="0.45"/>
  <rect x="32" y="21" width="6" height="30" rx="3" fill="url(#eq)" opacity="0.7"/>
  <rect x="42" y="12" width="6" height="42" rx="3" fill="url(#eq)"/>
  <rect x="52" y="23" width="6" height="26" rx="3" fill="url(#eq)" opacity="0.7"/>
  <rect x="62" y="31" width="6" height="10" rx="3" fill="url(#eq)" opacity="0.45"/>
</svg>`, [{ input: await logoPng(46), left: 92, top: 5 }]);
