import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Meeting } from '../src/shared';
import { askContext, chunkMeetings, recentChunks, search } from '../src/main/search';
import { relatedMeetings } from '../src/main/memory';

const mk = (id: string, day: number, topic: string, lines: [string, string, number?][], extra: Partial<Meeting> = {}): Meeting => ({
  id, title: topic, topic, startedAt: Date.UTC(2026, 10, day), segments: lines.map(([source, text, speaker], i) => ({ id: id + i, t: i * 5000, source: source as 'me' | 'other', text, speaker })), ...extra,
});

const meetings = [
  mk('a', 3, 'Presupuesto Q1 con Juan', [['other', '¿Cuándo tendremos el presupuesto revisado?', 1], ['me', 'Te envío los presupuestos el viernes sin falta.'], ['other', 'Perfecto, gracias.', 1]], { speakers: { 1: 'Juan' } }),
  mk('b', 10, 'Migración a la nube', [['other', 'La migración de la base de datos va al 80 %.'], ['me', 'Bien, revisemos los costes de almacenamiento.']],
    { followup: { pending: ['Cerrar el contrato de almacenamiento'], nextCall: ['Revisar costes de la nube'], lessons: [], keywords: ['migración', 'nube'] } }),
];

test('busca por raíz de palabra y con el nombre del participante', () => {
  const hits = search(chunkMeetings(meetings), 'qué le prometí a Juan sobre el presupuesto');
  assert.equal(hits[0].meetingId, 'a');
  assert.match(hits[0].snippet, /presupuesto/i);
  assert.match(hits[0].snippet, /Juan:/);
});

test('encuentra la memoria para la próxima llamada', () => {
  const hits = search(chunkMeetings(meetings), 'contrato almacenamiento');
  assert.equal(hits[0].meetingId, 'b');
  assert.equal(hits[0].kind, 'memory');
});

test('el contexto para la IA numera las fuentes y respeta el límite', () => {
  const hits = search(chunkMeetings(meetings), 'presupuesto migración');
  const { text, used } = askContext(hits, 400);
  assert.ok(text.startsWith('[1] '));
  assert.ok(text.length <= 400);
  assert.ok(used.length >= 1);
});

test('relaciona reuniones del mismo tema y no las de otro', () => {
  const cur = { id: 'c', title: 'x', topic: 'Costes de la migración a la nube', startedAt: Date.UTC(2026, 10, 20) };
  const rel = relatedMeetings(cur, meetings);
  assert.deepEqual(rel.map((m) => m.id), ['b']);
});

test('sin coincidencias, la IA recibe lo más destilado de las reuniones recientes', () => {
  const rc = recentChunks(chunkMeetings(meetings));
  assert.equal(rc[0].meetingId, 'b');           // la más reciente primero
  assert.ok(rc.every((h) => h.meetingId !== 'b' || h.kind === 'memory')); // de "b" solo su memoria (ya destilada)
  assert.ok(rc.some((h) => h.meetingId === 'a' && h.kind === 'transcript')); // "a" no tiene resumen: su transcripción
});

test('las traducciones también se pueden buscar', () => {
  const m = mk('t', 12, 'Sync', [['other', 'Send me the timeline before Friday']]);
  m.segments[0].tr = 'Envíame el cronograma antes del viernes';
  assert.equal(search(chunkMeetings([m]), 'cronograma viernes')[0]?.meetingId, 't');
});
