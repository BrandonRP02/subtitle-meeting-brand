import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, keyLabels, kindOf, levelOf, sayIt, template } from '../src/renderer/guide';
import { setLang } from '../src/i18n';
import { examplesRequest, explainRequest, parseExamples } from '../src/main/tutor';
import type { Question } from '../src/shared';

test('constructor paso a paso: une las frases con conectores, mayúsculas y puntos', () => {
  const leads = builderSteps('star').map((s) => s.lead.en);
  const out = assemble(['at my last job two systems did not talk', 'I had to automate the hand-off', 'I built a webhook with retries', 'we saved 6 hours a week'], leads);
  assert.equal(out, 'At my last job two systems did not talk. My goal was clear: I had to automate the hand-off. So I built a webhook with retries. As a result, we saved 6 hours a week.');
  // en español; una parte vacía no deja huecos; si ya trae el conector no se repite
  const es = assemble(['En Acme había errores', '', 'así que creé una alerta', 'Como resultado, bajaron un 40%!'], builderSteps('star').map((s) => s.lead.es));
  assert.equal(es, 'En Acme había errores. Así que creé una alerta. Como resultado, bajaron un 40%!');
});

test('plantillas con [huecos] en el idioma de la práctica y tipo según la pregunta', () => {
  assert.equal(kindOf({ star: true, cat: 'behavioral' }), 'star');
  assert.equal(kindOf({ star: false, cat: 'thinking' }), 'situational');
  assert.equal(kindOf({ star: false, cat: 'docs' }), 'generic');
  for (const k of ['star', 'intro', 'situational', 'closing', 'meeting', 'generic'] as const) {
    assert.ok(blanks(template(k, 'en')) >= 2, k);
    assert.ok(blanks(template(k, 'es')) >= 2, k);
    assert.ok(builderSteps(k).length >= 3, k);
  }
  assert.match(template('star', 'es'), /^En \[empresa/);
  assert.deepEqual(keyLabels(['result|resultado|logro', 'team|equipo'], 'es'), ['resultado', 'equipo']);
});

test('pistas de tarjetas, comodín 50/50, niveles y puntos', () => {
  assert.equal(cardHint('The powerhouse of the cell', 1), '5 words · starts with «Th…»');           // la mitad de la primera palabra (máx. 3 letras)
  assert.equal(cardHint('mitochondria make most of the ATP', 2), 'mitochondria make most __ ___ ___');   // un hueco por palabra, tan largo como ella (2 a 6)
  const gone = fiftyFifty(4, 2, () => 0.5);
  assert.equal(gone.length, 2);
  assert.ok(!gone.includes(2));
  assert.equal(fiftyFifty(3, 0).length, 1);                       // con tres opciones solo se tacha una
  assert.deepEqual(levelOf(0), { level: 1, from: 0, to: 100 });
  assert.deepEqual(levelOf(100), { level: 2, from: 100, to: 300 });
  assert.deepEqual(levelOf(299), { level: 2, from: 100, to: 300 });
  assert.equal(levelOf(300).level, 3);
  assert.equal(answerXp(82), 13);
  assert.equal(answerXp(40), 4);
  assert.deepEqual(contentWords('Mitochondria are the organelles where most of the ATP is made', 3), ['mitochondria', 'organelles']);
});

test('frases para la clase en el idioma de la interfaz', () => {
  assert.equal(sayIt('Warm-up').length, 2);
  setLang('es');
  try {
    assert.match(sayIt('Calentamiento')[0], /^«Antes de empezar/);
    assert.match(builderSteps('intro')[0].ask, /^Presente/);
  } finally { setLang('en'); }
  assert.deepEqual(sayIt('Something else'), []);
});

const Q: Question = { id: 'b07', level: 2, cat: 'behavioral', src: 'bank', text: 'Tell me about a conflict at work.', tip: 'They look for maturity.', outline: 'Situation → task → action → result.', keys: [], star: true };

test('ejemplos con IA: el CV solo viaja si se pide, y la respuesta se lee aunque traiga texto alrededor', () => {
  const plain = examplesRequest(Q, 'en');
  assert.equal(plain.kind, 'tutor');
  assert.doesNotMatch(plain.messages[0].content, /CV/);
  assert.match(plain.messages[0].content, /Tell me about a conflict/);
  const withCv = examplesRequest(Q, 'es', { cv: 'Ana, 5 años en Acme', job: 'Buscamos analista' });
  assert.match(withCv.messages[0].content, /Ana, 5 años en Acme/);
  assert.match(withCv.system, /Responde siempre en español/);
  const raw = 'Sure!\n```json\n{"answers":[{"label":"Short","text":"I once disagreed with a colleague…"},{"label":"Complete","text":"At [company]…"},{"label":"Little experience","text":"In a class project…"}]}\n```';
  const ex = parseExamples(raw);
  assert.equal(ex.length, 3);
  assert.equal(ex[1].text, 'At [company]…');
  assert.deepEqual(parseExamples('not json'), []);
  const ask = explainRequest('What makes ATP?', ['Notes › Cells: mitochondria make ATP'], 'en');
  assert.match(ask.messages[0].content, /\[1\] Notes › Cells/);
});

import { improveAnswer as improve } from '../src/renderer/guide';
import { keyLabel } from '../src/key-labels';
import { analyzeVoice, SR } from '../src/renderer/voice';

test('etiquetas de las ideas clave bien escritas (con tildes y palabras completas)', () => {
  assert.equal(keyLabel('communicate|comunicar|comunicacion', 'es'), 'comunicar');
  assert.equal(keyLabel('feedback|retroalimentacion|comentario', 'es'), 'retroalimentación');
  assert.equal(keyLabel('noticed|note|detecte', 'es'), 'lo que detectaste');
  assert.equal(keyLabel('proposed|propuse|propuesta', 'es'), 'tu propuesta');
  assert.equal(keyLabel('responsib|responsabilidad', 'en'), 'responsibility');
  assert.equal(keyLabel('kubernetes', 'es'), 'kubernetes');                // habilidad del CV: tal cual
});

test('versión más fuerte: tu respuesta + lo que falta, con [huecos], en el idioma de la práctica', () => {
  const es = improve('Hice un sistema para el equipo', ['s', 'r', 'numbers'], [], 'es');
  assert.match(es, /^Pasó en \[empresa o centro\]/);                    // la situación va delante
  assert.match(es, /Hice un sistema para el equipo\. Como resultado, \[/);
  assert.match(es, /En cifras: \[/);
  const en = improve('I fixed it.', ['keys', 'length'], ['monitoring', 'impact'], 'en');
  assert.match(en, /^I fixed it\. I would also mention \[monitoring, impact\]\. What I learned/);
  assert.equal(improve('Done.', [], [], 'en'), 'Done.');
});

// Voz sintética: tramos con tono (y entonación que sube y baja) separados por silencios
function synth(parts: { s: number; f0: number; vib: number }[], gap: number): Float32Array {
  const out: number[] = [];
  for (const p of parts) {
    let ph = 0;
    for (let i = 0; i < p.s * SR; i++) {
      const f = p.f0 * Math.pow(2, (p.vib * Math.sin((2 * Math.PI * i) / (SR * 0.8))) / 12);   // ±vib semitonos
      ph += (2 * Math.PI * f) / SR;
      out.push(0.2 * (Math.sin(ph) + 0.5 * Math.sin(2 * ph)));
    }
    for (let i = 0; i < gap * SR; i++) out.push(0.0005 * Math.sin(i));
  }
  return Float32Array.from(out);
}

test('análisis de la voz: ritmo, pausas, entonación y muletillas', () => {
  const words = Array(36).fill('palabra').join(' ');
  const lively = analyzeVoice(synth([{ s: 4, f0: 150, vib: 4 }, { s: 4, f0: 150, vib: 4 }, { s: 4, f0: 150, vib: 4 }], 0.8), words);
  assert.ok(Math.abs(lively.pitchHz - 150) < 25, `tono ${lively.pitchHz}`);
  assert.ok(lively.pitchVar > 1.5, `variación ${lively.pitchVar}`);
  assert.ok(lively.pauses >= 2);
  assert.ok(lively.wpm > 120 && lively.wpm < 200, `ritmo ${lively.wpm}`);
  const flat = analyzeVoice(synth([{ s: 6, f0: 150, vib: 0 }], 0.2), words);
  assert.ok(flat.pitchVar < 1, `monótona ${flat.pitchVar}`);
  assert.ok(flat.parts.intonation < lively.parts.intonation);
  const um = analyzeVoice(synth([{ s: 4, f0: 150, vib: 3 }], 0.2), 'eh bueno este yo eh trabajé um en eso o sea');
  assert.ok(um.fillers > 3 && um.fillerList.includes('eh'));
  const silence = analyzeVoice(new Float32Array(SR * 2), '');
  assert.equal(silence.score, 0);
});

test('ritmo de voz según el idioma: lo cómodo en español es algo más rápido', async () => {
  const { guessLang, PACE } = await import('../src/renderer/voice');
  assert.equal(guessLang('Pues en mi último trabajo lideré el equipo y la migración de datos'), 'es');
  assert.equal(guessLang('At my last job I led the team and the data migration'), 'en');
  assert.ok(PACE.es[1] > PACE.en[1]);
  const pcm = synth([{ s: 10, f0: 150, vib: 3 }], 0.2);
  const text = Array(30).fill('palabra').join(' ');                                            // ≈ 175 palabras por minuto
  const es = analyzeVoice(pcm, text, 'es'), en = analyzeVoice(pcm, text, 'en');
  assert.equal(es.lang, 'es'); assert.equal(es.paceHi, PACE.es[1]);
  assert.ok(es.parts.pace > en.parts.pace, `es ${es.parts.pace} · en ${en.parts.pace}`);
});
