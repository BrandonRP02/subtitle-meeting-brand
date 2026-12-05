import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Segmenter, type SegmentOut } from '../src/renderer/segmenter';

const frame = (amp: number) => Float32Array.from({ length: 1600 }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / 16000));

test('una frase entre silencios produce un segmento final', () => {
  const out: SegmentOut[] = [];
  const seg = new Segmenter((s) => out.push(s), { silenceEndMs: 600, interimMs: 0 });
  for (let i = 0; i < 10; i++) seg.push(frame(0.0005));  // silencio: aprende el ruido
  for (let i = 0; i < 15; i++) seg.push(frame(0.2));     // 1.5 s de voz
  for (let i = 0; i < 8; i++) seg.push(frame(0.0005));   // pausa que cierra la frase
  assert.equal(out.length, 1);
  assert.equal(out[0].final, true);
  assert.ok(out[0].pcm.length >= 15 * 1600);
});

test('un clic aislado no es voz', () => {
  const out: SegmentOut[] = [];
  const seg = new Segmenter((s) => out.push(s), { silenceEndMs: 600, interimMs: 0 });
  for (let i = 0; i < 10; i++) seg.push(frame(0.0005));
  seg.push(frame(0.3));
  for (let i = 0; i < 10; i++) seg.push(frame(0.0005));
  assert.equal(out.length, 0);
});

test('emite parciales mientras se habla', () => {
  const out: SegmentOut[] = [];
  const seg = new Segmenter((s) => out.push(s), { silenceEndMs: 600, interimMs: 1000 });
  for (let i = 0; i < 5; i++) seg.push(frame(0.0005));
  for (let i = 0; i < 25; i++) seg.push(frame(0.2));
  assert.ok(out.some((s) => !s.final));
});
