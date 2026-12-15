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
