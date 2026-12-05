import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SpeakerTracker, voiceprint } from '../src/main/speakers';

/** Voz sintética: armónicos de un tono fundamental con una envolvente de formantes (vocales) que va cambiando. */
function voice(f0: number, formants: [number, number][], seconds: number, seed: number): Float32Array {
  const sr = 16000, n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const [f1, f2] = formants[Math.floor(t * 4) % formants.length]; // una "vocal" cada 250 ms
    const vib = f0 * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * t));
    let v = 0;
    for (let h = 1; h * vib < 7000; h++) {
      const fh = h * vib;
      const env = Math.exp(-(((fh - f1) / 180) ** 2)) + 0.6 * Math.exp(-(((fh - f2) / 250) ** 2)) + 0.05;
      v += (env / h) * Math.sin(2 * Math.PI * fh * t);
    }
    const syll = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3 * t); // sílabas
    out[i] = 0.15 * v * syll + (rand() - 0.5) * 0.002;
  }
  return out;
}

const A: [number, number][] = [[650, 1100], [400, 2000], [550, 900], [300, 2300]];
const B: [number, number][] = [[850, 1500], [450, 2600], [700, 1300], [350, 2800]];

test('la huella de voz necesita audio con voz', () => {
  assert.equal(voiceprint(new Float32Array(16000)), null);
  assert.ok(voiceprint(voice(120, A, 2, 1)));
});

test('agrupa dos voces distintas sin inventar personas', () => {
  const tr = new SpeakerTracker();
  const order = [['a', 1], ['b', 2], ['a', 3], ['a', 4], ['b', 5], ['a', 6], ['b', 7], ['b', 8]] as const;
  const ids = order.map(([who, seed]) => tr.assign(voiceprint(who === 'a' ? voice(115, A, 2.5, seed) : voice(215, B, 2.5, seed))));
  assert.equal(tr.count, 2);
  const a = ids[0], b = ids[1];
  assert.notEqual(a, b);
  assert.deepEqual(ids, [a, b, a, a, b, a, b, b]);
});

test('una frase muy corta no crea un participante nuevo', () => {
  const tr = new SpeakerTracker();
  tr.assign(voiceprint(voice(115, A, 2.5, 1)));
  tr.assign(voiceprint(voice(260, B, 0.9, 2)));
  assert.equal(tr.count, 1);
});
