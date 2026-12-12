import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, notesFor, parseReleaseNotes } from '../src/main/release-notes';

// Lo que entrega electron-updater: el HTML que GitHub genera a partir de las notas de la versión
const HTML = `<ul>
<li><strong>Fix: the whole window could end up shifted upwards</strong> after pressing a step of the guide. The glows are now fixed &amp; the jumps scroll only the panel.</li>
<li><strong>Smoother interface:</strong> the question bank is only recomputed when your documents change.</li>
<li>Plain item without a bold lead</li>
</ul>
<h3>Español</h3>
<ul>
<li><strong>Arreglo:</strong> la ventana ya no se desplaza hacia arriba.</li>
<li><strong>Más fluida:</strong> el banco de preguntas solo se recalcula si cambian tus documentos.</li>
</ul>
<p><a href="https://github.com/x/y/compare/v1...v2">Full Changelog</a></p>`;

test('notas en HTML: título en negrita + frase, entidades, y el apartado «Español» aparte', () => {
  const n = parseReleaseNotes(HTML);
  assert.equal(n.items.length, 3);
  assert.equal(n.items[0].title, 'Fix: the whole window could end up shifted upwards');
  assert.match(n.items[0].text, /^after pressing a step of the guide\. The glows are now fixed & the jumps/);
  assert.deepEqual(n.items[1], { title: 'Smoother interface', text: 'the question bank is only recomputed when your documents change.' });
  assert.deepEqual(n.items[2], { title: '', text: 'Plain item without a bold lead' });
  assert.equal(n.es?.length, 2);
  assert.equal(n.es?.[0].title, 'Arreglo');
});

test('qué lista se muestra: la española si la interfaz está en español y existe; si no, la inglesa', () => {
  const n = parseReleaseNotes(HTML);
  assert.equal(notesFor(n, 'es')[0].title, 'Arreglo');
  assert.equal(notesFor(n, 'en')[0].title, 'Fix: the whole window could end up shifted upwards');
  const soloIngles = parseReleaseNotes('<ul><li><strong>One.</strong> Thing</li></ul>');
  assert.equal(notesFor(soloIngles, 'es')[0].title, 'One');
  const soloEspanol = parseReleaseNotes('<h3>Español</h3><ul><li>Algo nuevo</li></ul>');
  assert.equal(notesFor(soloEspanol, 'en')[0].text, 'Algo nuevo');
  assert.deepEqual(notesFor(null, 'es'), []);
});

test('notas en Markdown: viñetas con negrita, enlaces y código; las líneas partidas continúan la viñeta', () => {
  const n = parseReleaseNotes('## v0.4.3\n\n- **Update card.** Shows what is new, see [the docs](https://x.y) and `Ctrl+K`.\n  It also installs on close.\n- Second\n\nFull Changelog: https://x.y/compare\n\n### Español\n- **Tarjeta.** Novedades al actualizar.');
  assert.equal(n.items.length, 2);
  assert.deepEqual(n.items[0], { title: 'Update card', text: 'Shows what is new, see the docs and Ctrl+K. It also installs on close.' });
  assert.equal(n.items[1].text, 'Second');
  assert.equal(n.es?.[0].text, 'Novedades al actualizar.');
});

test('lista de electron-updater (varias versiones): se usa la primera con texto; sin viñetas, los párrafos', () => {
  const n = parseReleaseNotes([{ version: '0.4.3', note: null }, { version: '0.4.2', note: '<p>Bug fixes.</p><p>Faster start.</p>' }]);
  assert.deepEqual(n.items.map((i) => i.text), ['Bug fixes.', 'Faster start.']);
});

test('vacío, nulo o raro: lista vacía, nunca una excepción; y hay un máximo y un largo máximo', () => {
  for (const v of [null, undefined, '', '   ', 42, {}, [], [{ note: '' }]]) assert.deepEqual(parseReleaseNotes(v), { items: [] });
  const many = parseReleaseNotes('<ul>' + Array.from({ length: 30 }, (_, i) => `<li><strong>T${i}</strong> ${'palabra '.repeat(80)}</li>`).join('') + '</ul>');
  assert.equal(many.items.length, 12);
  assert.ok(many.items[0].text.length <= 301 && many.items[0].text.endsWith('…'));
  assert.equal(parseReleaseNotes('<ul><li>a &#233; &#x41; &unknown; &lt;b&gt;</li></ul>').items[0].text, 'a é A &unknown; <b>');
  assert.deepEqual(parseReleaseNotes('<script>alert(1)</script><ul><li>ok</li></ul>').items.map((i) => i.text), ['ok']);
});

test('versiones: compara por números, no por texto', () => {
  assert.ok(compareVersions('0.4.10', '0.4.9') > 0);
  assert.ok(compareVersions('0.4.2', '0.4.3') < 0);
  assert.equal(compareVersions('v1.0', '1.0.0'), 0);
  assert.ok(compareVersions('1.2.3-beta.1', '1.2.2') > 0);
});
