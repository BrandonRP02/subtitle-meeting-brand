// Primer arranque: descarga el motor de voz (whisper.cpp) y sus modelos en la carpeta de datos del usuario.
// Así el instalador pesa ~100 MB en vez de ~900 MB, y cada PC baja solo lo que necesita: con GPU NVIDIA, el binario con
// CUDA y el modelo grande (large-v3-turbo); sin ella, el binario para CPU y un modelo más pequeño que va fluido.
import { app } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebStream } from 'node:stream/web';
import type { SetupProgress } from '../shared';
import { T } from '../i18n';

export const GPU_MODEL = 'ggml-large-v3-turbo-q5_0.bin';
export const CPU_MODEL = 'ggml-small-q5_1.bin';
export const VAD_MODEL = 'ggml-silero-v5.1.2.bin';

/** Carpeta donde se descargan los recursos (escribible sin permisos de administrador). */
export const downloadDir = () => join(app.getPath('userData'), 'resources');

const UA = { 'User-Agent': 'subtitle-copilot' };

/** ¿Hay una GPU NVIDIA utilizable? (nvidia-smi viene con el controlador). */
export const hasNvidia = () => new Promise<boolean>((res) =>
  execFile('nvidia-smi', ['-L'], { windowsHide: true, timeout: 5000 }, (err, out) => res(!err && /GPU \d/.test(String(out)))));

/** Descarga con reanudación (Range) y reintentos. Informa el progreso. */
async function download(url: string, dest: string, onProgress: (got: number, total: number) => void, signal?: AbortSignal) {
  const part = dest + '.part';
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const have = existsSync(part) ? statSync(part).size : 0;
      const r = await fetch(url, { redirect: 'follow', signal, headers: { ...UA, ...(have ? { Range: `bytes=${have}-` } : {}) } });
      if (r.status === 416) break; // ya estaba completo
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const resumed = r.status === 206;
      const total = Number(r.headers.get('content-length') || 0) + (resumed ? have : 0);
      let got = resumed ? have : 0, last = 0;
      const src = Readable.fromWeb(r.body as unknown as WebStream<Uint8Array>);
      src.on('data', (c: Buffer) => { got += c.length; if (Date.now() - last > 250) { last = Date.now(); onProgress(got, total); } });
      await pipeline(src, createWriteStream(part, { flags: resumed ? 'a' : 'w' }));
      onProgress(got, total);
      break;
    } catch (e) {
      if (signal?.aborted || attempt === 6) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  renameSync(part, dest);
}

/** Descomprime un .zip con el tar de Windows (incluido desde Windows 10 1803); si falla, con PowerShell. */
function unzip(zip: string, to: string) {
  return new Promise<void>((res, rej) => {
    const ps = () => {
      const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${to.replace(/'/g, "''")}' -Force`], { windowsHide: true });
      p.on('error', () => rej(new Error(T('Could not unzip the speech engine'))));
      p.on('exit', (c) => (c === 0 ? res() : rej(new Error(T('Could not unzip the speech engine')))));
    };
    const t = spawn('tar', ['-xf', zip, '-C', to], { windowsHide: true });
    t.on('error', ps);
    t.on('exit', (c) => (c === 0 ? res() : ps()));
  });
}

function find(dir: string, name: string): string | undefined {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { const r = find(p, name); if (r) return r; } else if (f.toLowerCase() === name) return p;
  }
}

export interface SetupPlan { gpu: boolean; needBinary: boolean; needModel: string | null; needVad: boolean }

/**
 * Descarga lo que falte. `plan` lo calcula main.ts según lo que ya existe (en el instalador, en win-unpacked o en una
 * descarga anterior). Devuelve el modelo de Whisper que quedó instalado.
 */
export async function runSetup(plan: SetupPlan, progress: (p: SetupProgress) => void, signal?: AbortSignal): Promise<void> {
  const base = downloadDir();
  const bin = join(base, 'whisper'), models = join(base, 'models');
  mkdirSync(bin, { recursive: true }); mkdirSync(models, { recursive: true });
  const mb = (n: number) => Math.round(n / 1e6);

  if (plan.needBinary) {
    progress({ step: 'binary', label: T('Looking for the latest speech engine…') });
    const rels = (await (await fetch('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10', { headers: UA, signal })).json()) as { assets?: { name: string; browser_download_url: string }[] }[];
    const assets = rels.flatMap((r) => r.assets ?? []);
    const asset = plan.gpu
      ? assets.find((a) => /^whisper-bin-win-cuda-12.*x64\.zip$/i.test(a.name)) ?? assets.find((a) => /^whisper-bin-x64\.zip$/i.test(a.name))
      : assets.find((a) => /^whisper-bin-x64\.zip$/i.test(a.name));
    if (!asset) throw new Error(T('Speech engine for Windows not found on GitHub (whisper.cpp). Try again later.'));
    const tmp = join(base, '_tmp');
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const zip = join(tmp, 'whisper.zip');
    await download(asset.browser_download_url, zip, (got, total) =>
      progress({ step: 'binary', label: T('Downloading the speech engine{gpu}… {got} / {total} MB', { gpu: plan.gpu ? ' (GPU)' : '', got: mb(got), total: mb(total) }), got, total }), signal);
    progress({ step: 'binary', label: T('Unzipping the speech engine…') });
    await unzip(zip, tmp);
    const exe = find(tmp, 'whisper-server.exe');
    if (!exe) throw new Error(T('The downloaded package does not contain whisper-server.exe.'));
    // solo lo necesario (sin los ejemplos ni librerías que no se usan)
    const need = /^(whisper-server\.exe|whisper\.dll|ggml.*\.dll|cublas.*\.dll|cublasLt.*\.dll|cudart.*\.dll)$/i;
    rmSync(bin, { recursive: true, force: true });
    mkdirSync(bin, { recursive: true });
    for (const f of readdirSync(dirname(exe))) if (need.test(f)) copyFileSync(join(dirname(exe), f), join(bin, f));
    rmSync(tmp, { recursive: true, force: true });
  }
  if (plan.needVad) {
    await download(`https://huggingface.co/ggml-org/whisper-vad/resolve/main/${VAD_MODEL}`, join(models, VAD_MODEL), (got, total) =>
      progress({ step: 'vad', label: T('Downloading the voice detector… {got} / {total} MB', { got: mb(got), total: mb(total) }), got, total }), signal);
  }
  if (plan.needModel) {
    await download(`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${plan.needModel}`, join(models, plan.needModel), (got, total) =>
      progress({ step: 'model', label: T('Downloading the speech model… {got} / {total} MB', { got: mb(got), total: mb(total) }), got, total }), signal);
  }
  progress({ step: 'done', label: T('Done: speech engine installed.'), done: true });
}
