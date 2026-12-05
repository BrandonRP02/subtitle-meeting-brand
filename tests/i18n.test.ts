import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hasSpanish, setLang, T } from '../src/i18n';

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
