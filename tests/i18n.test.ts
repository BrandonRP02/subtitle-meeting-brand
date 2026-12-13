import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ES, hasSpanish, setLang, T, translateRendered } from '../src/i18n';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });

test('inglés por defecto, español al elegirlo, con variables', () => {
  assert.equal(T('Start meeting'), 'Start meeting');
  setLang('es');
  try {
    assert.equal(T('Start meeting'), 'Iniciar reunión');
    assert.equal(T('In {n} min: {title}', { n: 5, title: 'Demo' }), 'En 5 min: Demo');
    assert.equal(T('Texto sin traducir'), 'Texto sin traducir'); // sin entrada: queda el original
  } finally { setLang('en'); }
  assert.equal(T('Person {n}', { n: 3 }), 'Person 3');
});

test('cada T("…") del código tiene traducción al español', () => {
  const missing: string[] = [];
  for (const f of files('src').filter((f) => /\.ts$/.test(f) && !f.endsWith('i18n.ts'))) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/\bT\(\s*`/.test(src), `${f}: T() con plantilla \`…\` (usa variables {x})`);
    for (const m of src.matchAll(/\bT\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) {
      const key = m[2].replace(/\\(.)/g, '$1');
      if (!hasSpanish(key)) missing.push(`${f}: ${key}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('cada texto del HTML tiene traducción al español', () => {
  const ALLOW = new Set(['Ctrl+Alt+1 · 2']);
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const missing: string[] = [];
  for (const f of ['src/renderer/static/index.html', 'src/renderer/static/overlay.html']) {
    const html = readFileSync(f, 'utf8')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<head>[\s\S]*?<\/head>/, '')
      .replace(/<(\w+)[^>]*translate="no"[^>]*>[\s\S]*?<\/\1>/g, '<x>') // separa los textos de alrededor, como en el DOM
      .replace(/<input[^>]*translate="no"[^>]*>/g, '<x>');
    const attrs = [...html.matchAll(/\s(?:placeholder|title)="([^"]*)"/g)].map((m) => m[1]);
    const texts = html.replace(/<[^>]+>/g, '\u0000').split('\u0000').map(norm);
    for (const t of [...attrs, ...texts]) {
      if (!t || !/\p{L}/u.test(t) || ALLOW.has(t)) continue;
      if (!hasSpanish(t.replace(/&#39;/g, "'"))) missing.push(`${f}: ${t}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('lo ya pintado se traduce en los dos sentidos: frases, frases con huecos y nada del contenido del usuario', () => {
  assert.equal(translateRendered('Start meeting', 'es'), 'Iniciar reunión');
  assert.equal(translateRendered('Iniciar reunión', 'en'), 'Start meeting');
  assert.equal(translateRendered('  Start   meeting ', 'es'), 'Iniciar reunión');            // espacios y saltos de línea no importan
  assert.equal(translateRendered('In 5 min: Demo', 'es'), 'En 5 min: Demo');                   // con huecos: el valor se conserva
  assert.equal(translateRendered('En 5 min: Demo', 'en'), 'In 5 min: Demo');
  assert.equal(translateRendered('40 words', 'es'), '40 palabras');
  assert.equal(translateRendered('40 palabras', 'en'), '40 words');
  // Contenido que no es de la interfaz: se deja tal cual
  for (const s of ['Quarterly report', 'Informe trimestral', '42', '', '—', 'constructor', '__proto__']) assert.equal(translateRendered(s, 'es'), null);
  assert.equal(translateRendered('Quarterly report', 'en'), null);
  assert.equal(translateRendered('Start meeting', 'en'), null);                                // ya está en el idioma pedido
});

test('traducir lo pintado nunca cambia un texto que ya está en el idioma pedido ni se equivoca de frase', () => {
  const bad: string[] = [];
  const sq = (s: string) => s.replace(/\s+/g, ' ').trim();
  for (const [k, v] of Object.entries(ES)) {
    if (/[<{]/.test(k) || /[<{]/.test(v) || !/\p{L}/u.test(k)) continue;
    const fwd = translateRendered(k, 'es');
    if (fwd !== null && fwd !== sq(v)) bad.push(`en→es «${k}» dio «${fwd}», esperaba «${v}»`);
    if (fwd === null && sq(k) !== sq(v)) bad.push(`en→es «${k}» no se tradujo`);
    const back = translateRendered(v, 'en');
    if (back !== null && back !== sq(k)) bad.push(`es→en «${v}» dio «${back}», esperaba «${k}»`);
    const again = translateRendered(v, 'es');                                                    // un texto ya en español no debe volver a cambiar
    if (again !== null && again !== sq(v)) bad.push(`el español «${v}» se volvió «${again}»`);
  }
  assert.deepEqual(bad, []);
});
