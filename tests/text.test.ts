import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyGlossary, currentTurn, detectLang, partialStrings, speakerName, suggestionRead } from '../src/main/text';
import { setLang } from '../src/i18n';

test('una sugerencia solo cuenta como leída al llegar a su última palabra', () => {
  const sug = 'Sí, te la envío antes del viernes sin problema.';
  assert.equal(suggestionRead(sug, 'sí te la envío'), false);
  assert.equal(suggestionRead(sug, 'sí te la envío antes del viernes sin problema'), true);
  // tolera errores de transcripción en palabras largas (misma raíz)
  assert.equal(suggestionRead(sug, 'si te la envio antes del viernes sin problemas'), true);
});

test('el glosario corrige las variantes de un término', () => {
  assert.equal(applyGlossary('usamos anti-gravity y anti gravity', ['Antigravity']), 'usamos Antigravity y Antigravity');
  assert.equal(applyGlossary('la gravedad', ['Antigravity']), 'la gravedad');
  assert.equal(applyGlossary('el API', ['API']), 'el API'); // términos cortos no se tocan
});

test('detecta español e inglés', () => {
  assert.equal(detectLang('¿Puedes enviarme el informe mañana?'), 'es');
  assert.equal(detectLang('Can you send me the report tomorrow?'), 'en');
});

test('lee cadenas de un JSON a medio llegar (streaming)', () => {
  assert.deepEqual(partialStrings('{"replies":["Hola, cla'), ['Hola, cla']);
  assert.deepEqual(partialStrings('{"replies":["Uno.","Dos \\"b\\"."]}'), ['Uno.', 'Dos "b".']);
  assert.deepEqual(partialStrings('{"t":["a","b","c"]}', 3), ['a', 'b', 'c']);
});

test('el turno actual se corta con una pausa larga, con tu respuesta o si habla otra persona', () => {
  const seg = (source: string, text: string, start: number, end: number, speaker?: number) => ({ source, text, start, end, speaker });
  const tr = [
    seg('other', '¿Cómo vamos con el proyecto?', 0, 2000, 1),
    seg('me', 'Bien, ya casi terminamos la primera parte', 2500, 5000),
    seg('other', 'Perfecto.', 5500, 6000, 1),
    seg('other', 'Y yo quería saber', 6200, 7500, 2),
    seg('other', 'cuándo hacemos la demo', 7700, 9000, 2),
  ];
  const t = currentTurn(tr);
  assert.deepEqual(t.texts, ['Y yo quería saber', 'cuándo hacemos la demo']);
  assert.equal(t.speaker, 2);
  // pausa de más de 2.5 s: lo anterior ya es contexto
  const t2 = currentTurn([seg('other', 'Primera idea.', 0, 1000), seg('other', 'Otra pregunta distinta', 5000, 6500)]);
  assert.deepEqual(t2.texts, ['Otra pregunta distinta']);
});

test('nombres de los participantes (inglés por defecto, español si se elige)', () => {
  assert.equal(speakerName({ source: 'me' }, {}), 'Me');
  assert.equal(speakerName({ source: 'other' }, {}), 'Other person');
  assert.equal(speakerName({ source: 'other', speaker: 2 }, {}), 'Person 2');
  assert.equal(speakerName({ source: 'other', speaker: 2 }, { 2: 'María' }), 'María');
  setLang('es');
  try {
    assert.equal(speakerName({ source: 'me' }, {}), 'Yo');
    assert.equal(speakerName({ source: 'other' }, {}), 'Otra persona');
    assert.equal(speakerName({ source: 'other', speaker: 2 }, {}), 'Persona 2');
  } finally { setLang('en'); }
});
