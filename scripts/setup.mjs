// Descarga whisper.cpp (whisper-server.exe con CUDA), el modelo de Whisper, el detector de voz (VAD) y el LLM de Ollama.
// Uso:  npm run setup                        (Whisper en GPU NVIDIA con modelo large-v3-turbo; cae a CPU si no hay GPU)
//       npm run setup -- --cpu               (binario solo CPU, mucho más ligero)
//       npm run setup -- --force             (reinstala los binarios de Whisper)
//       npm run setup -- --model large-v3-turbo-q5_0 --llm llama3.2:3b
import { createWriteStream, existsSync, mkdirSync, readdirSync, copyFileSync, statSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const cpuOnly = args.includes('--cpu');
const force = args.includes('--force');
const model = opt('--model', 'large-v3-turbo-q5_0');
const llm = opt('--llm', 'llama3.2:3b');

const binDir = join(root, 'resources', 'whisper');
const modelDir = join(root, 'resources', 'models');
mkdirSync(modelDir, { recursive: true });

/** Descarga con reintentos y reanudación (Range) para conexiones inestables. */
async function download(url, dest, tries = 8) {
  console.log(`↓ ${url}`);
  let have = 0;
  for (let i = 1; i <= tries; i++) {
    try {
      have = existsSync(dest) ? statSync(dest).size : 0;
      const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'subtitle-copilot-setup', ...(have ? { Range: `bytes=${have}-` } : {}) } });
      if (r.status === 416) return; // ya estaba completo
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const resumed = r.status === 206;
      const total = Number(r.headers.get('content-length') || 0) + (resumed ? have : 0);
      let got = resumed ? have : 0, last = 0;
      const src = Readable.fromWeb(r.body);
      src.on('data', (c) => {
        got += c.length;
        if (total && Date.now() - last > 1000) { last = Date.now(); process.stdout.write(`\r  ${(got / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB   `); }
      });
      await pipeline(src, createWriteStream(dest, { flags: resumed ? 'a' : 'w' }));
      process.stdout.write('\n');
      return;
    } catch (e) {
      console.log(`\n  reintento ${i}/${tries} (${e.message})`);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error(`No se pudo descargar ${url}`);
}

function find(dir, name) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { const r = find(p, name); if (r) return r; }
    else if (f.toLowerCase() === name) return p;
  }
}

// 1) whisper.cpp (las builds nightly "bNNNN" son las que llevan los binarios de Windows)
if (force || !existsSync(join(binDir, 'whisper-server.exe'))) {
  const rels = await (await fetch('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10', { headers: { 'User-Agent': 'subtitle-copilot-setup' } })).json();
  const assets = rels.flatMap((r) => r.assets ?? []);
  const asset = cpuOnly
    ? assets.find((a) => /^whisper-bin-x64\.zip$/i.test(a.name))
    : assets.find((a) => /^whisper-bin-win-cuda-12.*x64\.zip$/i.test(a.name));
  if (!asset) throw new Error('No encontré el binario de Windows en las releases de whisper.cpp. Descárgalo en https://github.com/ggml-org/whisper.cpp/releases y copia whisper-server.exe y sus .dll a resources/whisper');
  const tmp = join(root, 'resources', '_tmp_whisper');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const zip = join(tmp, 'w.zip');
  await download(asset.browser_download_url, zip);
  spawnSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath "${zip}" -DestinationPath "${tmp}" -Force`], { stdio: 'inherit' });
  const exe = find(tmp, 'whisper-server.exe');
  if (!exe) throw new Error('El zip no contiene whisper-server.exe.');
  rmSync(binDir, { recursive: true, force: true });
  mkdirSync(binDir, { recursive: true });
  // Solo lo necesario (omite nvrtc, nvblas, llama, SDL2, etc. y los otros .exe de ejemplo)
  const need = /^(whisper-server\.exe|whisper\.dll|ggml.*\.dll|cublas.*\.dll|cublasLt.*\.dll|cudart.*\.dll)$/i;
  for (const f of readdirSync(dirname(exe))) if (need.test(f)) copyFileSync(join(dirname(exe), f), join(binDir, f));
  rmSync(tmp, { recursive: true, force: true });
  console.log(`✓ whisper-server instalado (${cpuOnly ? 'CPU' : 'CUDA + respaldo CPU'})`);
} else console.log('✓ whisper-server ya existe');

// 2) Modelo de Whisper (multilingüe: español + inglés)
const mfile = join(modelDir, `ggml-${model}.bin`);
if (!existsSync(mfile)) await download(`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${model}.bin`, mfile);
console.log(`✓ modelo Whisper ${model}`);

// 3) Detector de voz (Silero VAD, <1 MB): evita alucinaciones con silencio y ruido
const vfile = join(modelDir, 'ggml-silero-v5.1.2.bin');
if (!existsSync(vfile)) await download('https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin', vfile);
console.log('✓ detector de voz (VAD)');

// 4) LLM en Ollama
const v = spawnSync('ollama', ['--version'], { shell: true });
if (v.status !== 0) {
  console.log('\n⚠ Ollama no está en el PATH. Si ya lo instalaste, abre una terminal nueva. Si no: https://ollama.com/download y luego  ollama pull ' + llm);
} else {
  console.log(`Descargando modelo ${llm} con Ollama…`);
  spawnSync('ollama', ['pull', llm], { stdio: 'inherit', shell: true });
  console.log('✓ listo');
}
