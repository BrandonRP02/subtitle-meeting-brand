// Integración de los canales de entrevista y estudio: biblioteca en disco, práctica, repaso y validaciones.
// «electron» es el sustituto de tests/stubs/electron.ts (scripts/test.mjs): no se abre ninguna ventana.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, dialog, handlers } from './stubs/electron';   // es el mismo módulo que recibe «electron» gracias al alias de esbuild
import { registerPrepIpc } from '../src/main/prep-ipc';

const dir = mkdtempSync(join(tmpdir(), 'prep-ipc-'));
app.dir = dir;
registerPrepIpc(() => null);
// Lo que cruza el IPC es JSON sin tipo: aquí se comprueba por su forma.
const call = async (ch: string, ...a: unknown[]): Promise<any> => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const f = handlers.get(ch);
  assert.ok(f, `canal ${ch}`);
  return f({}, ...a);
};

const JOB = `Backend Engineer
We are looking for a backend engineer with strong TypeScript and SQL experience.
You will design REST APIs, work with PostgreSQL and Docker, and deploy on Kubernetes.
Experience with Kubernetes and observability is a plus. You will mentor junior engineers.`;
const CV = `Jane Roe
Backend developer with 5 years of experience building TypeScript services and SQL databases.
Reduced API latency by 40% for 2 million users. Led a team of 4 engineers. Deployed with Docker.`;
const NOTES = `# Cell biology

Mitochondria are organelles that produce most of the chemical energy a cell needs, in the form of ATP. They have their own DNA.

## Osmosis
Osmosis is the movement of water across a membrane from a region of low solute concentration to a region of high solute concentration.

## Photosynthesis
Photosynthesis is the process by which plants convert light energy into chemical energy stored in glucose. It takes place in the chloroplasts.`;

test('biblioteca: añadir, listar, leer y borrar; tipos y vacíos se rechazan', async () => {
  const job = await call('prep:docs:add', { kind: 'job', title: '', text: JOB });
  assert.equal(job.title, 'Backend Engineer');                    // sin título: la primera línea
  await call('prep:docs:add', { kind: 'cv', title: 'Jane CV', text: CV });
  const notes = await call('prep:docs:add', { kind: 'notes', title: 'Cell biology', subject: 'Biology', text: NOTES });
  assert.equal((await call('prep:docs:list')).length, 3);
  assert.match((await call('prep:docs:get', notes.id)).text, /Osmosis is the movement/);
  await assert.rejects(call('prep:docs:add', { kind: 'virus', text: 'x' }), /Unknown document type/);
  await assert.rejects(call('prep:docs:add', { kind: 'notes', text: '   ' }), /empty/);
  assert.equal(await call('prep:docs:get', '../../etc/passwd'), null);
  await assert.rejects(call('prep:docs:delete', '../../etc/passwd'), /Invalid document ID/);
  const tmp = await call('prep:docs:add', { kind: 'notes', title: 'Borrar', text: 'Algo que se borrará pronto.' });
  await call('prep:docs:delete', tmp.id);
  assert.equal((await call('prep:docs:list')).length, 3);
  assert.ok(!readdirSync(join(dir, 'data', 'library')).includes(`${tmp.id}.txt`));
});

test('importar: lee archivos de texto, informa de los que no puede y respeta la materia', async () => {
  const ok = join(dir, 'unit3.md'), bad = join(dir, 'scan.pdf');
  writeFileSync(ok, '# Unit 3\n\nA vector is a quantity with magnitude and direction.');
  writeFileSync(bad, '%PDF-1.7 binario');
  dialog.files = [ok, bad];
  const r = await call('prep:docs:import', 'notes', 'Physics');
  dialog.files = [];
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0].subject, 'Physics');
  assert.equal(r.added[0].title, 'unit3');
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /^scan\.pdf: /);
  assert.deepEqual(await call('prep:docs:import', 'notes', ''), { added: [], errors: [] });   // cuadro cancelado
});

test('oferta frente a CV: habilidades que coinciden y las que faltan', async () => {
  const r = await call('prep:iv:gap');
  assert.equal(r.job, 'Backend Engineer');
  assert.equal(r.cv, 'Jane CV');
  const names = (a: { name: string }[]) => a.map((x) => x.name.toLowerCase());
  assert.ok(names(r.gap.matched).includes('typescript'));
  assert.ok(names(r.gap.missing).includes('kubernetes'));
});

test('práctica: empezar, evaluar, puntuar y guardar el progreso en disco', async () => {
  await assert.rejects(call('prep:iv:evaluate', { id: 'nope', answer: 'x' }), /Start a practice first/);
  const { questions, stats } = await call('prep:iv:start', { level: 'mix', cat: 'all', count: 6, lang: 'en' });
  assert.equal(questions.length, 6);
  assert.ok(stats.total >= 34);
  assert.deepEqual(questions.map((q: { level: number }) => q.level), [...questions.map((q: { level: number }) => q.level)].sort());
  const q = questions[0];
  const empty = await call('prep:iv:evaluate', { id: q.id, answer: '' });
  assert.equal(empty.feedback.score, 0);
  const answer = 'Last year our checkout API was slow and I was responsible for fixing it before the launch. I profiled the queries, added an index and cached the heavy calls. As a result latency dropped by 40% and we shipped on time.';
  const r = await call('prep:iv:evaluate', { id: q.id, answer });
  assert.ok(r.feedback.score > 0 && r.grade >= 0 && r.grade <= 3);
  const after = await call('prep:iv:grade', { id: q.id, grade: 2, score: r.feedback.score });
  assert.equal(after.answered, 1);
  assert.equal(after.streak, 1);
  const saved = JSON.parse(readFileSync(join(dir, 'data', 'prep.json'), 'utf8'));
  assert.equal(saved.history.length, 1);
  assert.ok(saved.srs[q.id].due > Date.now());                       // «bien»: vuelve a salir más adelante
  await assert.rejects(call('prep:iv:grade', { id: 'nope', grade: 1 }), /Start a practice first/);
});

test('práctica con tus documentos: salen preguntas generadas de la oferta y el CV', async () => {
  const { questions } = await call('prep:iv:start', { level: 'all', cat: 'docs', count: 10, lang: 'en' });
  assert.ok(questions.length > 0);
  assert.ok(questions.every((q: { cat: string; src: string }) => q.cat === 'docs' && q.src === 'docs'));
});

test('banco propio de preguntas: aparece en «My own question banks»', async () => {
  await call('prep:docs:add', { kind: 'iq', title: 'SQL pack', text: 'Q: [advanced] How does an index speed up a query?\nA: It keeps sorted pointers so the engine can search instead of scanning the table.' });
  const { questions } = await call('prep:iv:start', { level: 'all', cat: 'custom', count: 5, lang: 'en' });
  assert.equal(questions.length, 1);
  assert.equal(questions[0].level, 3);
  assert.equal(questions[0].from, 'SQL pack');
});

test('estudio: tarjetas de tus apuntes, repaso, cuestionario, búsqueda y desglose de una tarea', async () => {
  const st = await call('prep:st:stats', 'Biology');
  assert.ok(st.total >= 3 && st.fresh === st.total);
  const cards = await call('prep:st:cards', { subject: 'Biology', count: 10 });
  assert.ok(cards.length > 0 && cards.every((c: { status: string; subject: string }) => c.status === 'new' && c.subject === 'Biology'));
  await assert.rejects(call('prep:st:grade', { id: '../x', grade: 2 }), /Unknown card/);
  await call('prep:st:grade', { id: cards[0].id, grade: 3 });
  assert.equal((await call('prep:st:stats', 'Biology')).fresh, st.total - 1);
  assert.equal((await call('prep:st:cards', { subject: 'Biology', count: 50 })).filter((c: { id: string }) => c.id === cards[0].id)[0]?.status ?? 'later', 'later');
  const quiz = await call('prep:st:quiz', { subject: 'Biology', n: 5 });
  assert.ok(quiz.length > 0);
  for (const it of quiz) assert.ok(it.options[it.answer] && it.source);
  await call('prep:st:quizResult', { cardId: quiz[0].cardId, ok: false });
  const ask = await call('prep:st:ask', { q: 'how do plants make glucose?', subject: 'Biology' });
  assert.match(ask.hits[0].text, /Photosynthesis/);
  const items = await call('prep:st:assign', { text: '1. Explain how mitochondria produce energy.\n2. Compare osmosis and photosynthesis.', subject: 'Biology' });
  assert.equal(items.length, 2);
  assert.ok(items[0].passages.some((p: { doc: string }) => p.doc === 'Cell biology'));
  const cov = await call('prep:st:check', { answer: 'Mitochondria make ATP, the energy of the cell.', ideas: items[0].ideas });
  assert.ok(cov.pct > 0);
  assert.deepEqual((await call('prep:st:ask', { q: 'zzzz qqqq', subject: 'Chemistry' })).hits, []);   // otra materia: nada
});

test('reiniciar: el progreso de entrevistas no toca las tarjetas, y al revés', async () => {
  await call('prep:reset', 'interview');
  const saved = JSON.parse(readFileSync(join(dir, 'data', 'prep.json'), 'utf8'));
  assert.equal(saved.history.length, 0);
  assert.ok(Object.keys(saved.srs).length > 0 && Object.keys(saved.srs).every((k) => k.startsWith('k')));
  await call('prep:reset', 'study');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'data', 'prep.json'), 'utf8')).srs, {});
});
