import type { Source } from '../shared';
import { Segmenter } from './segmenter';
import { T } from '../i18n';

export type SendSeg = (source: Source, id: string, final: boolean, t0: number, t1: number, pcm: Float32Array) => void;

export interface CaptureOpts {
  withMic: boolean;
  /** Subtítulos provisionales mientras se habla (cuestan más GPU; el modo ahorro los apaga). */
  interim: boolean;
  /** Nivel de audio (0..1) de cada bloque de 100 ms, para el ecualizador. */
  onLevel?: (level: number) => void;
}

/** Captura audio del sistema (lo que suena en tus altavoces) y, opcionalmente, tu micrófono. */
export class Capture {
  private ctx?: AudioContext;
  private streams: MediaStream[] = [];
  /** Instante hasta el que se considera que el audio del sistema (la otra persona) está sonando. */
  private systemActiveUntil = 0;
  private level = 0;

  /** Devuelve un aviso si el micrófono no pudo activarse (la captura del sistema sigue funcionando). */
  async start(o: CaptureOpts, send: SendSeg): Promise<string | null> {
    this.ctx = new AudioContext({ sampleRate: 16000 });
    await this.ctx.audioWorklet.addModule('audio-worklet.js');

    // Audio del sistema: el handler del proceso principal responde con loopback de WASAPI.
    let sys: MediaStream;
    try {
      sys = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    } catch (e) {
      throw new Error(T('Could not capture system audio ({name}: {msg}).', { name: (e as Error).name, msg: (e as Error).message }));
    }
    sys.getVideoTracks().forEach((t) => t.stop());
    if (!sys.getAudioTracks().length) throw new Error(T('Could not capture system audio'));
    this.attach(sys, 'other', send, o);

    if (!o.withMic) return null;
    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        // Supresión de ruido del navegador activada (quita ventiladores y ruido constante); sin ganancia automática, que
        // también subía el ruido de la sala. La voz baja se normaliza después, antes de transcribir.
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
      });
      this.attach(mic, 'me', send, o);
      return null;
    } catch (e) {
      const denied = (e as Error).name === 'NotAllowedError';
      return denied
        ? T('Windows is blocking the microphone for this app: turn it on in Settings › Privacy & security › Microphone (allow desktop apps). Until then, only system audio is transcribed.')
        : T('Could not use the microphone ({msg}). Only system audio is transcribed.', { msg: (e as Error).message });
    }
  }

  private attach(stream: MediaStream, source: Source, send: SendSeg, o: CaptureOpts) {
    this.streams.push(stream);
    const ctx = this.ctx!;
    const node = new AudioWorkletNode(ctx, 'capture', { channelCount: 1, channelCountMode: 'explicit', numberOfOutputs: 0 });
    const isOther = source === 'other';
    const systemActive = () => Date.now() < this.systemActiveUntil;
    const seg = new Segmenter(
      (s) => send(source, s.id, s.final, s.t0, s.t1, s.pcm),
      {
        // La otra persona: pausas algo más largas (menos frases cortadas = más contexto). Tú: respuesta más ágil.
        silenceEndMs: isOther ? 600 : 550,
        interimMs: o.interim ? 2000 : 0,
        // Eco: mientras suena el sistema, el micrófono recoge a la otra persona por los altavoces. Se le exige más volumen
        // (tu voz, cerca del micrófono, suele ser más fuerte que el eco) y no se muestran parciales.
        minStart: isOther ? undefined : 0.005, // el micrófono acepta voz algo más baja que el sistema
        threshScale: isOther ? undefined : () => (systemActive() ? 1.8 : 1),
        suppressInterim: isOther ? undefined : systemActive,
        onLevel: (rms) => {
          // Solo cuenta como "suena la otra persona" un nivel de voz real (no un fondo de música o ruido suave)
          if (isOther && rms > 0.02) this.systemActiveUntil = Date.now() + 500;
          // nivel combinado de ambas fuentes para el ecualizador (se publica una vez por bloque)
          this.level = Math.max(this.level * 0.5, Math.min(1, rms * 14));
          if (isOther || !o.withMic) o.onLevel?.(this.level);
        },
      },
    );
    node.port.onmessage = (e) => seg.push(e.data as Float32Array);
    ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node);
  }

  async stop() {
    this.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    this.streams = [];
    this.systemActiveUntil = 0;
    await this.ctx?.close();
    this.ctx = undefined;
  }
}
