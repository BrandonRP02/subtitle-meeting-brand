import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

// --prod: código minificado y sin mapas de depuración (lo que va en el instalador)
const prod = process.argv.includes('--prod');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });
const common = { bundle: true, sourcemap: !prod, minify: prod, logLevel: 'info', legalComments: 'none' };

await build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', platform: 'node', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js', platform: 'node', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: { app: 'src/renderer/app.ts', overlay: 'src/renderer/overlay.ts' }, outdir: 'dist/renderer', platform: 'browser', format: 'iife' });
cpSync('src/renderer/static', 'dist/renderer', { recursive: true });
cpSync('assets/logo.svg', 'dist/renderer/logo.svg'); // única copia del logo: assets/logo.svg
