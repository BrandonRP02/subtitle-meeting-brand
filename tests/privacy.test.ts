import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Redactor } from '../src/main/privacy';

test('oculta correos, teléfonos y números largos, pero no fechas ni cifras cortas', () => {
  const r = new Redactor({ pii: true, terms: [] });
  const out = r.redact('Escríbeme a ana.perez@empresa.com o llama al +57 300 123 4567. La cuenta es 0012-3456-7890-1234. Reunión el 12/05/2026 a las 15:30, presupuesto 25000.');
  assert.ok(!out.includes('ana.perez@empresa.com'));
  assert.ok(!out.includes('300 123 4567'));
  assert.ok(!out.includes('0012-3456-7890-1234'));
  assert.ok(out.includes('12/05/2026') && out.includes('15:30') && out.includes('25000'));
  assert.match(out, /\[EMAIL_1\]/);
  assert.equal(r.restore(out), 'Escríbeme a ana.perez@empresa.com o llama al +57 300 123 4567. La cuenta es 0012-3456-7890-1234. Reunión el 12/05/2026 a las 15:30, presupuesto 25000.');
});

test('el mismo dato recibe siempre el mismo marcador y las palabras elegidas se ocultan', () => {
  const r = new Redactor({ pii: false, terms: ['Proyecto Fénix', 'Acme'] });
  assert.equal(r.redact('Acme pidió el Proyecto Fénix. acme confirmó.'), '[DATO_2] pidió el [DATO_1]. [DATO_2] confirmó.'); // los términos largos van primero
  assert.equal(r.redact('Hola ana@x.com'), 'Hola ana@x.com'); // pii desactivado
});

test('restaura marcadores que llegan partidos en el streaming', () => {
  const r = new Redactor({ pii: true, terms: [] });
  r.redact('correo: juan@acme.io');
  const s = r.streamRestorer();
  const out = ['Le escribo a [EMA', 'IL_1] hoy', ' mismo'].map((c) => s.push(c)).join('') + s.flush();
  assert.equal(out, 'Le escribo a juan@acme.io hoy mismo');
});
