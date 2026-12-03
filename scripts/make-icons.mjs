// Genera build/icon.png y build/icon.ico (multi-tamaño) a partir de assets/logo.svg
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'assets', 'logo.svg'));
mkdirSync(join(root, 'build'), { recursive: true });

const png = (size) => sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();

writeFileSync(join(root, 'build', 'icon.png'), await png(512));
const sizes = [16, 24, 32, 48, 64, 128, 256];
writeFileSync(join(root, 'build', 'icon.ico'), await pngToIco(await Promise.all(sizes.map(png))));
console.log('✓ build/icon.png y build/icon.ico');
