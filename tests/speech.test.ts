// Motor de voz: qué modelo usa cada PC, qué audio no se envía, y que el texto inventado por Whisper (créditos de vídeos, bucles, otros
// alfabetos, eco del contexto, muletillas) se descarte sin tocar lo que sí se dijo. Los textos de ejemplo son los que Whisper escribe
// de verdad con ruido o silencio. El motor se prueba con un servidor simulado: aquí nunca se arranca whisper-server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './stubs/electron';
import {
  BASE_MODEL, SMALL_MODEL, TINY_MODEL, TURBO_MODEL, audioLevel, chooseSpeech, cleanTranscript, cpuThreads, fold, hasSpeechEnergy,
  lighterModel, modelLabel, modelRank, parseNvidiaSmi, segmentLooksReal, shouldLighten,
} from '../src/main/speech-core';
import { Whisper } from '../src/main/whisper';

const pc = (o: Partial<{ gpu: boolean; vramMB: number; cores: number; ramMB: number }>) => ({ gpu: false, vramMB: 0, cores: 8, ramMB: 16000, ...o });

test('modelo según el PC: GPU capaz → grande; sin GPU → el que aguanta el procesador (nunca el grande)', () => {
  assert.deepEqual(chooseSpeech(pc({ gpu: true, vramMB: 4096 })), { model: TURBO_MODEL, threads: 2, gpu: true });   // RTX 3050 portátil
  assert.equal(chooseSpeech(pc({ gpu: true, vramMB: 0 })).model, TURBO_MODEL);                                   // memoria desconocida: se asume bien
  const small = chooseSpeech(pc({ gpu: true, vramMB: 2048 }));
  assert.deepEqual([small.model, small.gpu], [SMALL_MODEL, true]);                                               // poca memoria: el mediano, en GPU
  assert.deepEqual(chooseSpeech(pc({ gpu: true, vramMB: 1024, cores: 4, ramMB: 8000 })), { model: BASE_MODEL, threads: 2, gpu: false }); // no cabe: CPU
  assert.equal(chooseSpeech(pc({ cores: 12, ramMB: 16000 })).model, SMALL_MODEL);                                // 6 núcleos / 12 hilos y 16 GB
  assert.equal(chooseSpeech(pc({ cores: 8, ramMB: 16000 })).model, BASE_MODEL);                                  // portátil de 4 núcleos
  assert.equal(chooseSpeech(pc({ cores: 16, ramMB: 6000 })).model, BASE_MODEL);                                  // mucha CPU pero poca RAM
  assert.deepEqual(chooseSpeech(pc({ cores: 2, ramMB: 4000 })), { model: BASE_MODEL, threads: 2, gpu: false });  // PC modesto
  for (const hw of [pc({}), pc({ cores: 2 }), pc({ cores: 32, ramMB: 64000 }), pc({ gpu: true, vramMB: 500 })]) assert.ok(!chooseSpeech(hw).gpu || hw.vramMB >= 1800 || hw.vramMB === 0);
});

test('hilos de la CPU: la mitad de los procesadores lógicos, entre 2 y 8 y nunca más que los que hay', () => {
  assert.deepEqual([1, 2, 4, 8, 12, 16, 32].map(cpuThreads), [1, 2, 2, 4, 6, 8, 8]);
});

test('escalera de modelos: uno más ligero, nombre legible y los modelos puestos a mano no se tocan', () => {
  assert.equal(lighterModel(TURBO_MODEL), SMALL_MODEL);
  assert.equal(lighterModel(SMALL_MODEL), BASE_MODEL);
  assert.equal(lighterModel(BASE_MODEL), TINY_MODEL);
  assert.equal(lighterModel(TINY_MODEL), null);
  assert.equal(lighterModel('ggml-medium-q5_0.bin'), null);
  assert.equal(modelRank('ggml-medium-q5_0.bin'), -1);
  assert.ok(modelRank(TURBO_MODEL) > modelRank(SMALL_MODEL) && modelRank(SMALL_MODEL) > modelRank(BASE_MODEL) && modelRank(BASE_MODEL) > modelRank(TINY_MODEL));
  assert.deepEqual([TURBO_MODEL, SMALL_MODEL, BASE_MODEL, 'ggml-medium.bin', 'otro.bin'].map(modelLabel), ['large-v3-turbo', 'small', 'base', 'medium', 'otro.bin']);
});

test('nvidia-smi: la memoria de la GPU y si el motor la puede usar (arquitectura y controlador)', () => {
  assert.deepEqual(parseNvidiaSmi('4096, 8.6, 621.47\n'), { gpu: true, vramMB: 4096 });
  assert.deepEqual(parseNvidiaSmi('2048, 3.5, 470.0'), { gpu: false, vramMB: 0 });           // Kepler: el motor CUDA 12 no la soporta
  assert.deepEqual(parseNvidiaSmi('4096, 8.6, 470.82'), { gpu: false, vramMB: 0 });           // controlador anterior al 527
  assert.deepEqual(parseNvidiaSmi('2048, 6.1, 551.23\r\n8192, 8.9, 551.23\r\n'), { gpu: true, vramMB: 8192 }); // dos GPU: la mayor
  assert.deepEqual(parseNvidiaSmi('4096'), { gpu: true, vramMB: 4096 });                      // un dato que falta no la descarta
  assert.deepEqual(parseNvidiaSmi('4096, 551.23', ['memory.total', 'driver_version']), { gpu: true, vramMB: 4096 });
  assert.deepEqual(parseNvidiaSmi('4096, 470.1', ['memory.total', 'driver_version']), { gpu: false, vramMB: 0 });
  for (const junk of ['', 'No devices were found', 'NVIDIA-SMI has failed because it could not communicate with the NVIDIA driver']) assert.equal(parseNvidiaSmi(junk).gpu, false, junk);
});

test('si va lento: la mediana de retraso de las frases finales decide (y hacen falta suficientes muestras)', () => {
  assert.equal(shouldLighten([]), false);
  assert.equal(shouldLighten([9000, 9000, 9000, 9000, 9000]), false);                // solo 5 frases: aún no se sabe
  assert.equal(shouldLighten([4000, 4200, 3800, 5000, 6000, 4500]), true);
  assert.equal(shouldLighten([800, 900, 1100, 700, 1000, 900, 1200]), false);        // GPU: ~1 s
  assert.equal(shouldLighten([500, 600, 700, 800, 900, 10000, 12000]), false);       // dos picos aislados no cuentan
});

test('audio sin voz: silencio, ruido casi nulo o menos de 0,2 s no se envían', () => {
  const tone = (s: number, amp: number) => Float32Array.from({ length: Math.round(16000 * s) }, (_, i) => amp * Math.sin(i / 20));
  assert.equal(hasSpeechEnergy(new Float32Array(32000)), false);
  assert.equal(hasSpeechEnergy(tone(2, 0.002)), false);       // −54 dBFS: ruido de fondo
  assert.equal(hasSpeechEnergy(tone(0.1, 0.3)), false);       // demasiado corto
  assert.equal(hasSpeechEnergy(tone(1, 0.2)), true);
  assert.equal(hasSpeechEnergy(tone(1, 0.01)), true);         // voz baja pero real
  const l = audioLevel(tone(1, 0.2));
  assert.ok(Math.abs(l.peak - 0.2) < 0.001 && l.rms > 0.13 && l.rms < 0.15);
  assert.deepEqual(audioLevel(new Float32Array(0)), { peak: 0, rms: 0 });
});

test('tramos dudosos: la voz real pasa; sin habla probable y poca seguridad, o seguridad muy baja, no', () => {
  assert.equal(segmentLooksReal({ avg_logprob: -0.04, no_speech_prob: 0 }), true);       // lo que da una frase real
  assert.equal(segmentLooksReal({ avg_logprob: -0.6, no_speech_prob: 0.1 }), true);       // voz con ruido
  assert.equal(segmentLooksReal({ avg_logprob: -0.9, no_speech_prob: 0.9 }), false);
  assert.equal(segmentLooksReal({ avg_logprob: -0.3, no_speech_prob: 0.9 }), true);       // seguro de lo que oyó: no se descarta
  assert.equal(segmentLooksReal({ avg_logprob: -2 }), false);
  assert.equal(segmentLooksReal({}), true);                                                // sin datos (respuesta sin detalle)
});

test('comparar texto: sin acentos, mayúsculas ni signos', () => {
  assert.equal(fold('¿Qué tal, ÑANDÚ?!'), 'que tal nandu');
  assert.equal(fold('  Amara.org  '), 'amara org');
});

test('texto normal: se deja tal cual, en español y en inglés', () => {
  for (const ok of [
    'Hello everyone, today we will review the project plan for the next quarter, and then talk about the budget and the main risks.',
    '¿Podemos revisar el presupuesto del próximo trimestre antes del viernes?',
    'Los subtítulos de la reunión están activados.',   // «subtítulos» dicho de verdad
    'Hasta la próxima, nos vemos el lunes.', 'See you next time.', 'I will subscribe to the newsletter today.',
    'No no no, eso no es lo que acordamos.', 'Gracias por tu tiempo, Ana.', 'Visit the dashboard at the top of the page.',
  ]) assert.equal(cleanTranscript(ok, { conf: 0.95 }), ok, ok);
  assert.equal(cleanTranscript('  Hello \n there  '), 'Hello there');
  assert.equal(cleanTranscript(''), '');
  assert.equal(cleanTranscript('   '), '');
});

test('etiquetas de sonido y música: se quitan; si no queda nada, no hay subtítulo', () => {
  for (const g of ['[Música]', '[BLANK_AUDIO]', '(Aplausos)', '(speaking in foreign language)', '*suspira*', '♪ la la la ♪', '♪', '[Music] [Applause]']) assert.equal(cleanTranscript(g), '', g);
  assert.equal(cleanTranscript('Hello [Music] world'), 'Hello world');
  assert.equal(cleanTranscript('Vamos a empezar (risas) con el punto uno.'), 'Vamos a empezar con el punto uno.');
});

test('créditos y despedidas de canal: se descartan esa frase, no el resto', () => {
  for (const g of [
    'Subtítulos realizados por la comunidad de Amara.org', 'Subtitles by the Amara.org community', 'Thanks for watching!', 'Thank you for watching.',
    'Gracias por ver el video.', 'Gracias por vernos.', 'Más información en www.alimmenta.com', 'Please like and subscribe.', 'Suscríbete al canal.',
    'Please like, comment and subscribe.', 'Subtitulado por Juan', 'Transcribed by ESO, translated by —', 'Música', 'Aplausos.', 'www.mooji.org',
  ]) assert.equal(cleanTranscript(g, { conf: 0.99 }), '', g);
  assert.equal(cleanTranscript('We need to ship on Friday. Thanks for watching!'), 'We need to ship on Friday.');
  assert.equal(cleanTranscript('Suscríbete. Vamos con el siguiente punto.'), 'Vamos con el siguiente punto.');
});

test('otros alfabetos: idioma mal detectado o ruido (el motor solo transcribe español e inglés)', () => {
  for (const g of ['Продолжение следует...', '字幕由Amara.org社群提供', 'ご視聴ありがとうございました', 'شكرا للمشاهدة', '감사합니다']) assert.equal(cleanTranscript(g), '', g);
  assert.equal(cleanTranscript('Hello 你好 team, let us start'), 'Hello team, let us start');
  assert.equal(cleanTranscript('Café résumé naïve Ñandú señal über'), 'Café résumé naïve Ñandú señal über'); // acentos latinos: normales
});

test('bucles: la misma palabra o frase repetida se reduce a una vez; si todo era el bucle, nada', () => {
  assert.equal(cleanTranscript("I'm sorry. I'm sorry. I'm sorry. I'm sorry. I'm sorry."), '');
  assert.equal(cleanTranscript('Thank you. Thank you. Thank you. Thank you. Thank you. Thank you.'), '');
  assert.equal(cleanTranscript('We need to go go go go go to the market'), 'We need to go to the market');
  assert.equal(cleanTranscript('So we agreed that so we agreed that so we agreed that the plan works'), 'So we agreed that the plan works');
  assert.equal(cleanTranscript('Sí, sí, sí, sí, sí, sí, vamos a hacerlo hoy mismo'), 'Sí, vamos a hacerlo hoy mismo');
  assert.equal(cleanTranscript('no no no'), 'no no no');                       // tres «no» seguidos: énfasis real
  assert.equal(cleanTranscript('very very important'), 'very very important');
});

test('basura: sin letras ni números, nada', () => {
  for (const g of ['...', '- - -', '!!!', '...  ---  ...', '?']) assert.equal(cleanTranscript(g), '', g);
  assert.equal(cleanTranscript('Q3 2026'), 'Q3 2026');
});

test('eco del contexto: Whisper repite lo que se le dio como pista cuando solo oye ruido', () => {
  const prompt = 'Kubernetes, Terraform. We should migrate the pipeline to GitHub Actions';
  assert.equal(cleanTranscript('We should migrate the pipeline to GitHub Actions', { prompt }), '');                  // sin confianza medida: eco
  assert.equal(cleanTranscript('We should migrate the pipeline to GitHub Actions', { prompt, conf: 0.5 }), '');
  assert.equal(cleanTranscript('Kubernetes, Terraform', { prompt }), 'Kubernetes, Terraform');                         // dos palabras del glosario: puede ser real
  assert.equal(cleanTranscript('We should migrate the pipeline to GitHub Actions', { prompt, conf: 0.97 }), 'We should migrate the pipeline to GitHub Actions'); // seguro: sí lo dijo
  assert.equal(cleanTranscript('And then we deploy it to Kubernetes', { prompt }), 'And then we deploy it to Kubernetes');
  assert.equal(cleanTranscript('Kubernetes', { prompt }), 'Kubernetes');                                              // una palabra suelta del glosario: puede ser real
});

test('muletillas sueltas y «you»: no dicen nada; las frases sociales solo se descartan sin seguridad', () => {
  for (const g of ['Um.', 'uh', 'Hmm...', 'Mm-hmm.', 'You', 'you.', 'Ehm', 'Ah.']) assert.equal(cleanTranscript(g, { conf: 0.99 }), '', g);
  assert.equal(cleanTranscript('Thank you.', { conf: 0.5 }), '');
  assert.equal(cleanTranscript('Thank you.', { conf: 0.95 }), 'Thank you.');
  assert.equal(cleanTranscript('Gracias.', { conf: 0.4 }), '');
  assert.equal(cleanTranscript('Gracias.', { conf: 0.95 }), 'Gracias.');
  assert.equal(cleanTranscript('Thank you.', { quiet: true }), '');                       // sin medida y con audio muy bajo
  assert.equal(cleanTranscript('Thank you.', { quiet: false }), 'Thank you.');             // sin medida y audio normal: se respeta
  assert.equal(cleanTranscript('Bye.', { conf: 0.3 }), '');
  assert.equal(cleanTranscript('Okay.', { conf: 0.3 }), 'Okay.');                          // «okay» sí se dice y no se inventa
});

// ---------- El motor con un servidor simulado ----------
const tone = (s: number, amp: number) => Float32Array.from({ length: Math.round(16000 * s) }, (_, i) => amp * Math.sin(i / 20));
const word = (w: string, p: number) => ({ word: w, probability: p });

/** Sustituye fetch por un servidor simulado que responde `reply` y cuenta las peticiones. */
async function withServer<R>(reply: unknown, fn: (w: Whisper, calls: string[]) => Promise<R>): Promise<R> {
  const real = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: unknown) => { calls.push(String(url)); return new Response(JSON.stringify(reply), { status: 200 }); }) as typeof fetch;
  try {
    const w = new Whisper();
    (w as unknown as { stopped: boolean }).stopped = false; // como tras start(), sin arrancar ningún proceso
    return await fn(w, calls);
  } finally { globalThis.fetch = real; }
}

test('motor: el silencio ni se envía y no cuenta como retraso', async () => {
  await withServer({ text: 'Thanks for watching!' }, async (w, calls) => {
    assert.equal(await w.transcribe(new Float32Array(48000), 'en', { source: 'other', final: true }), '');
    assert.equal(await w.transcribe(tone(2, 0.0015), 'en', { source: 'me', final: true }), '');
    assert.equal(calls.length, 0);
    assert.deepEqual(w.takeLags(), []);
  });
});

test('motor: el texto inventado sale vacío, el real pasa, y solo las frases finales miden el retraso', async () => {
  await withServer({ text: ' Thanks for watching! ' }, async (w, calls) => {
    assert.equal(await w.transcribe(tone(2, 0.2), 'en', { source: 'other', final: true }), '');
    assert.equal(calls.length, 1);
    assert.equal(w.takeLags().length, 1);
    assert.equal(w.takeLags().length, 0);           // takeLags los borra
  });
  await withServer({ text: ' Let us start with the budget. ' }, async (w) => {
    assert.equal(await w.transcribe(tone(2, 0.2), 'en', { source: 'other', final: true }), 'Let us start with the budget.');
    assert.equal(await w.transcribe(tone(2, 0.2), 'en', { source: 'other', final: false }), 'Let us start with the budget.');
    assert.equal(w.takeLags().length, 1);            // el parcial no cuenta
  });
});

test('motor: cada tramo se juzga por separado y la confianza baja descarta el micrófono', async () => {
  const good = { id: 0, text: ' We agreed to move the launch. ', avg_logprob: -0.05, no_speech_prob: 0.01, words: [word('We', 0.98), word('agreed', 0.97), word('to', 0.99), word('move', 0.97)] };
  const ghost = { id: 1, text: ' Subtitles by the Amara.org community', avg_logprob: -2.1, no_speech_prob: 0.8, words: [word('Subtitles', 0.2), word('by', 0.1)] };
  await withServer({ language: 'english', segments: [good, ghost] }, async (w) => {
    assert.equal(await w.transcribe(tone(3, 0.2), 'en', { source: 'me', final: true }), 'We agreed to move the launch.');
  });
  const noisy = { id: 0, text: ' We agreed to move the launch. ', avg_logprob: -0.5, no_speech_prob: 0.2, words: [word('We', 0.2), word('agreed', 0.3), word('to', 0.2)] };
  await withServer({ language: 'english', segments: [noisy] }, async (w) => {
    assert.equal(await w.transcribe(tone(3, 0.2), 'en', { source: 'me', final: true }), '');   // probabilidad media 0,23 < 0,5
    assert.equal(await w.transcribe(tone(3, 0.2), 'en', { source: 'other', final: true }), ''); // el audio del sistema tiene un umbral más bajo (0,3), y 0,23 tampoco lo pasa
  });
});

test('motor: tras stop() no se envía nada más', async () => {
  await withServer({ text: 'Hello there' }, async (w, calls) => {
    w.stop();
    assert.equal(await w.transcribe(tone(2, 0.2), 'en', { source: 'other', final: true }), '');
    assert.equal(calls.length, 0);
  });
});
