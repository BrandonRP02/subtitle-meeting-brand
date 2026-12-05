import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Meeting } from '../src/shared';
import { meetingHtml, meetingMarkdown, notionBlocks, notionPageId, participants } from '../src/main/report';

const m: Meeting = {
  id: 'x', title: 'Demo', topic: 'Demo <cliente>', startedAt: Date.UTC(2026, 11, 1, 15), endedAt: Date.UTC(2026, 11, 1, 15, 32),
  segments: [
    { id: '1', t: 0, source: 'other', text: '¿Llegamos al viernes?', speaker: 1, tr: 'Can we make it by Friday?' },
    { id: '2', t: 4000, source: 'me', text: 'Sí, el jueves está listo.' },
  ],
  speakers: { 1: 'Laura' },
  attendees: [{ name: 'Laura', email: 'laura@x.io' }, { name: 'Pedro' }],
  summary: '## Resumen\nTodo en plazo.\n## Tareas pendientes\n- Enviar la demo **el jueves**',
  followup: { pending: ['Enviar demo'], nextCall: ['Mostrar métricas'], lessons: ['Dar fechas concretas'], keywords: [] },
};

test('Markdown con participantes, resumen, memoria y transcripción', () => {
  const md = meetingMarkdown(m);
  assert.deepEqual(participants(m), ['Yo', 'Laura', 'Pedro']);
  assert.match(md, /^# Demo <cliente>/);
  assert.match(md, /32 min/);
  assert.match(md, /\*\*\[00:00\] Laura:\*\* ¿Llegamos al viernes\?/);
  assert.match(md, /_Can we make it by Friday\?_/);
  assert.match(md, /## Memoria para la próxima llamada/);
  assert.ok(!meetingMarkdown(m, false).includes('## Transcripción'));
});

test('el HTML del PDF escapa el contenido', () => {
  const html = meetingHtml(m);
  assert.ok(html.includes('Demo &lt;cliente&gt;'));
  assert.ok(!html.includes('<cliente>'));
  assert.match(html, /<b>el jueves<\/b>/);
});

test('bloques de Notion e id de página', () => {
  const blocks = notionBlocks(m);
  assert.equal(blocks[0].type, 'bulleted_list_item');
  assert.ok(blocks.some((b) => b.type === 'heading_3'));
  assert.equal(notionPageId('https://www.notion.so/equipo/Reuniones-0123456789abcdef0123456789abcdef?pvs=4'), '01234567-89ab-cdef-0123-456789abcdef');
  assert.equal(notionPageId('sin id'), null);
});
