// Pruebas: compila cada tests/*.test.ts con esbuild (sin Electron) y las ejecuta con el corredor de Node (node --test).
import { build } from 'esbuild';
import { readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const out = '.test-dist';
rmSync(out, { recursive: true, force: true });
const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts')).map((f) => `tests/${f}`);
await build({
  entryPoints: files, outdir: out, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'warning',
  alias: { electron: './tests/stubs/electron.ts' }, // las pruebas no abren Electron
});
const r = spawnSync(process.execPath, ['--test', ...files.map((f) => `${out}/${f.slice(6).replace(/\.ts$/, '.mjs')}`)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
