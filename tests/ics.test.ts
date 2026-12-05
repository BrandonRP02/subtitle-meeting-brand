import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIcs } from '../src/main/ics';

const cal = (events: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events}END:VCALENDAR\r\n`;
const DAY = 86400000;

test('evento en UTC con asistentes y líneas plegadas', () => {
  const ics = cal('BEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Daily de Antigravity con el equipo de\r\n  plataforma\r\nDTSTART:20261207T150000Z\r\nDTEND:20261207T153000Z\r\n' +
    'ATTENDEE;CN="Pérez, Juan";ROLE=REQ-PARTICIPANT:mailto:juan@acme.io\r\nORGANIZER;CN=María:mailto:maria@acme.io\r\nEND:VEVENT\r\n');
  const [e] = parseIcs(ics, Date.UTC(2026, 11, 7), Date.UTC(2026, 11, 8));
  assert.equal(e.title, 'Daily de Antigravity con el equipo de plataforma');
  assert.equal(e.start, Date.UTC(2026, 11, 7, 15));
  assert.equal(e.end - e.start, 30 * 60000);
  assert.deepEqual(e.attendees.map((a) => a.name), ['Pérez, Juan', 'María']);
  assert.equal(e.attendees[0].email, 'juan@acme.io');
});

test('zona horaria (TZID) e ignorar eventos de día completo y cancelados', () => {
  const ics = cal('BEGIN:VEVENT\r\nUID:2\r\nSUMMARY:Bogotá\r\nDTSTART;TZID=America/Bogota:20261207T100000\r\nDTEND;TZID=America/Bogota:20261207T110000\r\nEND:VEVENT\r\n' +
    'BEGIN:VEVENT\r\nUID:3\r\nSUMMARY:Festivo\r\nDTSTART;VALUE=DATE:20261207\r\nEND:VEVENT\r\n' +
    'BEGIN:VEVENT\r\nUID:4\r\nSUMMARY:Cancelada\r\nSTATUS:CANCELLED\r\nDTSTART:20261207T180000Z\r\nEND:VEVENT\r\n');
  const evs = parseIcs(ics, Date.UTC(2026, 11, 6), Date.UTC(2026, 11, 9));
  assert.equal(evs.length, 1);
  assert.equal(evs[0].start, Date.UTC(2026, 11, 7, 15)); // 10:00 en Bogotá = 15:00 UTC
});

test('repeticiones semanales con BYDAY, EXDATE y cambio de una instancia', () => {
  // Lunes 7 dic 2026 09:00 UTC, se repite lunes y miércoles; el miércoles 9 se cancela; el lunes 14 se mueve a las 11
  const ics = cal('BEGIN:VEVENT\r\nUID:w\r\nSUMMARY:Sync\r\nDTSTART:20261207T090000Z\r\nDTEND:20261207T093000Z\r\n' +
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6\r\nEXDATE:20261209T090000Z\r\nEND:VEVENT\r\n' +
    'BEGIN:VEVENT\r\nUID:w\r\nRECURRENCE-ID:20261214T090000Z\r\nSUMMARY:Sync (movida)\r\nDTSTART:20261214T110000Z\r\nDTEND:20261214T113000Z\r\nEND:VEVENT\r\n');
  const evs = parseIcs(ics, Date.UTC(2026, 11, 6), Date.UTC(2026, 11, 6) + 14 * DAY);
  assert.deepEqual(evs.map((e) => [new Date(e.start).toISOString().slice(5, 16), e.title]), [
    ['12-07T09:00', 'Sync'], ['12-14T11:00', 'Sync (movida)'], ['12-16T09:00', 'Sync'],
  ]);
});

test('repetición diaria con UNTIL', () => {
  const ics = cal('BEGIN:VEVENT\r\nUID:d\r\nSUMMARY:Standup\r\nDTSTART:20261201T140000Z\r\nDURATION:PT15M\r\nRRULE:FREQ=DAILY;UNTIL=20261203T235959Z\r\nEND:VEVENT\r\n');
  const evs = parseIcs(ics, Date.UTC(2026, 10, 30), Date.UTC(2026, 11, 10));
  assert.equal(evs.length, 3);
  assert.equal(evs[0].end - evs[0].start, 15 * 60000);
});
