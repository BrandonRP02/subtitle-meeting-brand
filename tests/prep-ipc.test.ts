// Integración de los canales de entrevista y estudio: biblioteca en disco, práctica, repaso y validaciones.
// «electron» es el sustituto de tests/stubs/electron.ts (scripts/test.mjs): no se abre ninguna ventana.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, dialog, handlers } from './stubs/electron';   // es el mismo módulo que recibe «electron» gracias al alias de esbuild
import { registerPrepIpc } from '../src/main/prep-ipc';
import { setLang } from '../src/i18n';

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

test('arrastrar archivos: .pdf y .docx llegan como bytes; se rechazan los datos raros y los archivos enormes', async () => {
  const pdf = Buffer.from(`%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length 64 >>
stream
BT /F1 12 Tf 72 700 Td (A vector has magnitude and direction.) Tj ET
endstream
endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> endobj
trailer << /Root 1 0 R >>
%%EOF`, 'latin1');
  const meta = await call('prep:docs:importData', { name: 'C:\\x\\Vectors.pdf', kind: 'notes', subject: 'Physics', data: new Uint8Array(pdf) });
  assert.equal(meta.title, 'Vectors');                       // solo el nombre, sin ruta ni extensión
  assert.equal(meta.subject, 'Physics');
  assert.match((await call('prep:docs:get', meta.id)).text, /A vector has magnitude and direction\./);
  await assert.rejects(call('prep:docs:importData', { name: 'a.pdf', kind: 'notes', data: 'no son bytes' }), /Unsupported file type/);
  await assert.rejects(call('prep:docs:importData', { name: 'a.pdf', kind: 'notes', data: new Uint8Array(26_000_000) }), /too large/);
  await assert.rejects(call('prep:docs:importData', { name: 'scan.pdf', kind: 'notes', data: new Uint8Array(Buffer.from('%PDF-1.4 solo imágenes')) }), /No readable text/);
  await call('prep:docs:delete', meta.id);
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

test('enseñar: temas, plan de clase con Markdown, guardar en disco y errores claros', async () => {
  for (const d of await call('prep:docs:list')) await call('prep:docs:delete', d.id);     // biblioteca vacía: no hay apuntes de los otros ensayos
  await assert.rejects(call('prep:teach:plan', { minutes: 45 }), /No notes to plan a lesson from/);
  const doc = await call('prep:docs:add', { kind: 'notes', title: 'Cell notes', subject: 'Biology', text: NOTES });
  const topics = await call('prep:teach:topics', 'Biology');
  assert.deepEqual(topics.map((t: { heading: string }) => t.heading), ['Cell biology', 'Osmosis', 'Photosynthesis']);
  assert.deepEqual(await call('prep:teach:topics', 'Chemistry'), []);
  const r = await call('prep:teach:plan', { subject: 'Biology', topic: topics[1].id, minutes: 9999, audience: 'nope' });
  assert.equal(r.plan.title, 'Osmosis');
  assert.equal(r.plan.minutes, 180);                          // se acota
  assert.equal(r.plan.audience, 'general');                   // un valor raro cae al público general
  assert.match(r.markdown, /^# Lesson plan: Osmosis/);
  assert.equal(await call('prep:teach:save', { subject: 'Biology', topic: topics[1].id, minutes: 30 }), null);   // sin elegir archivo: cancela
  const file = join(dir, 'plan.md');
  dialog.saveTo = file;
  try {
    assert.equal(await call('prep:teach:save', { subject: 'Biology', topic: topics[2].id, minutes: 30 }), file);
    assert.match(readFileSync(file, 'utf8'), /^# Lesson plan: Photosynthesis/);
  } finally { dialog.saveTo = ''; }
  await call('prep:docs:delete', doc.id);
});

test('reuniones: hábitos desde las reuniones guardadas, agenda y práctica de situaciones', async () => {
  const o = await call('prep:coach:overview');
  assert.deepEqual(o, { meetings: [], habits: { good: [], work: [] }, skipped: 0 });
  const a = await call('prep:coach:agenda', { goal: 'Decide the launch date', topics: 'Budget\nRisks\n', minutes: 45, kind: 'decision', lang: 'en' });
  assert.equal(a.plan.items.length, 4);
  assert.equal(a.plan.items.reduce((s: number, it: { minutes: number }) => s + it.minutes, 0), 45);
  assert.match(a.markdown, /^# Decide the launch date/);
  const bad = await call('prep:coach:agenda', { goal: 'x', topics: ['A'], minutes: 'abc', kind: 'weird', lang: 'fr' });
  assert.equal(bad.plan.minutes, 30);                          // minutos y tipo inválidos: valores por defecto
  const file = join(dir, 'agenda.md');
  dialog.saveTo = file;
  try {
    assert.equal(await call('prep:coach:save', { goal: 'Plan Q3', topics: ['Hiring'], minutes: 30, kind: 'status', lang: 'en' }), file);
    assert.match(readFileSync(file, 'utf8'), /^# Plan Q3/);
  } finally { dialog.saveTo = ''; }
  // «Work meetings» es un tipo más de la práctica de entrevistas
  const p = await call('prep:iv:start', { level: 'all', cat: 'meeting', count: 30, lang: 'en' });
  assert.equal(p.questions.length, 12);
  assert.ok(p.questions.every((q: { cat: string }) => q.cat === 'meeting'));
  const fb = await call('prep:iv:evaluate', { id: p.questions[0].id, answer: 'First I thank everybody, then I state the goal of the meeting in one sentence, the agenda and the time we have, and who takes notes.' });
  assert.ok(fb.feedback.score > 40, `score ${fb.feedback.score}`);
});

test('cambio de idioma a mitad de una práctica: las mismas preguntas en el idioma nuevo (banco, generadas y con idioma fijo)', async () => {
  setLang('en');
  try {
    await call('prep:docs:add', { kind: 'job', title: 'Backend Engineer', text: JOB });
    await call('prep:docs:add', { kind: 'cv', title: 'Jane CV', text: CV });
    const docs = (await call('prep:iv:start', { level: 'all', cat: 'docs', count: 10, lang: 'auto' })).questions;
    const bank = (await call('prep:iv:start', { level: 'all', cat: 'intro', count: 4, lang: 'auto' })).questions;
    const before = [...docs, ...bank];
    assert.ok(docs.length >= 3 && bank.length === 4);
    assert.ok(docs.every((q: { ref?: string }) => !!q.ref));
    setLang('es');
    const ids = before.map((q: { id: string }) => q.id);
    const r = await call('prep:iv:relang', { ids, lang: 'auto' });
    assert.equal(r.length, ids.length);
    r.forEach((x: { q: { id: string; cat: string; level: number; text: string; tip: string; outline: string; ref?: string } } | null, i: number) => {
      assert.ok(x, `pregunta ${ids[i]} sin equivalente`);
      assert.equal(x.q.cat, before[i].cat);
      assert.equal(x.q.level, before[i].level);
      assert.notEqual(x.q.text, before[i].text);                       // el texto cambió de idioma
      assert.notEqual(x.q.tip, before[i].tip);
      assert.notEqual(x.q.outline, before[i].outline);
      if (before[i].src === 'bank') assert.equal(x.q.id, ids[i]);      // las del banco conservan el id
      else { assert.notEqual(x.q.id, ids[i]); assert.equal(x.q.ref, before[i].ref); }
    });
    // Evaluar y puntuar con el id nuevo funciona (la sesión se actualizó)
    const q0 = r[0].q;
    const ev = await call('prep:iv:evaluate', { id: q0.id, answer: 'Trabajé en un equipo de cuatro personas y reduje el tiempo de respuesta un 40% en dos meses.' });
    assert.ok(ev.feedback.checks.length > 1);
    // Con el idioma de las preguntas fijado en inglés, el texto sigue en inglés y solo los consejos pasan a español
    const fixed = await call('prep:iv:relang', { ids: bank.map((q: { id: string }) => q.id), lang: 'en' });
    fixed.forEach((x: { q: { text: string; tip: string } }, i: number) => { assert.equal(x.q.text, bank[i].text); assert.notEqual(x.q.tip, bank[i].tip); });
    // Lo desconocido o raro: null, sin fallar
    assert.deepEqual(await call('prep:iv:relang', { ids: ['nope', 7, null], lang: 'auto' }), [null, null, null]);
    assert.deepEqual(await call('prep:iv:relang', {}), []);
    // Agenda y plan de clase se piden otra vez y salen en el idioma nuevo
    const notes = await call('prep:docs:add', { kind: 'notes', title: 'Cell biology', subject: 'Idioma', text: NOTES });
    try {
      const ag = { goal: 'Decide the launch date', topics: ['Budget', 'Risks'], minutes: 30, kind: 'decision', lang: 'auto' };
      const pl = { subject: 'Idioma', minutes: 45, audience: 'general' };
      setLang('en');
      const agEn = await call('prep:coach:agenda', ag), plEn = await call('prep:teach:plan', pl);
      setLang('es');
      const agEs = await call('prep:coach:agenda', ag), plEs = await call('prep:teach:plan', pl);
      assert.notEqual(agEs.plan.opening[0], agEn.plan.opening[0]);
      assert.notEqual(agEs.plan.items[0].title, agEn.plan.items[0].title);
      assert.notEqual(agEs.plan.closing[0], agEn.plan.closing[0]);
      assert.notEqual(plEs.plan.steps[0].phase, plEn.plan.steps[0].phase);
      assert.notEqual(plEs.markdown, plEn.markdown);
    } finally { await call('prep:docs:delete', notes.id); }
  } finally { setLang('en'); }
});

test('sesiones: cada pestaña ve solo los documentos de su sesión y «Nueva sesión» empieza de cero', async () => {
  // Los documentos de antes de las sesiones (sin pestaña) valen en la primera sesión de cada pestaña
  const legacyNotes = await call('prep:docs:add', { kind: 'notes', title: 'Old notes', text: '# Old topic\nOld notes about cells and energy in the body.' });
  const legacyCv = await call('prep:docs:add', { kind: 'cv', title: 'Old CV', text: 'Old CV text with SQL experience and five years at Acme.' });
  assert.ok((await call('prep:docs:list', 'study')).some((d: { id: string }) => d.id === legacyNotes.id));
  assert.ok((await call('prep:docs:list', 'teach')).some((d: { id: string }) => d.id === legacyNotes.id));
  // Lo que se añade en una pestaña queda en su sesión: los apuntes de Enseñar no aparecen en Estudio
  const job = await call('prep:docs:add', { kind: 'job', text: 'Data Analyst\nWe need SQL and Python for dashboards.', tab: 'interview' });
  const teachNotes = await call('prep:docs:add', { kind: 'notes', text: '# Fractions\nA fraction is a part of a whole.', tab: 'teach' });
  assert.equal(job.tab, 'interview');
  assert.ok((await call('prep:docs:list', 'interview')).some((d: { id: string }) => d.id === job.id));
  assert.ok(!(await call('prep:docs:list', 'study')).some((d: { id: string }) => d.id === teachNotes.id));
  const info = await call('prep:session:info', 'interview');
  assert.ok(info.startedAt > 0 && info.docs.length >= 2);
  // Nueva sesión de Entrevista: se borran la oferta de la sesión y el CV de antes (ya no lo usa ninguna pestaña)
  const r = await call('prep:session:new', 'interview');
  assert.ok(r.removed >= 2);
  assert.equal((await call('prep:docs:list', 'interview')).length, 0);
  const all = (await call('prep:docs:list')).map((d: { id: string }) => d.id);
  assert.ok(!all.includes(job.id) && !all.includes(legacyCv.id));
  assert.ok(all.includes(legacyNotes.id));                            // los apuntes de antes siguen (Estudio y Enseñar aún los usan)
  // Nueva sesión de Enseñar: sus apuntes se borran; los de antes siguen porque Estudio todavía los usa
  await call('prep:session:new', 'teach');
  assert.equal((await call('prep:docs:list', 'teach')).length, 0);
  assert.ok((await call('prep:docs:list', 'study')).some((d: { id: string }) => d.id === legacyNotes.id));
  // Nueva sesión de Estudio: ya ninguna pestaña usa los apuntes de antes, así que se borran del equipo
  await call('prep:session:new', 'study');
  assert.ok(!(await call('prep:docs:list')).some((d: { id: string }) => d.id === legacyNotes.id));
  await assert.rejects(call('prep:session:new', 'nope'), /Unknown tab/);
});

test('papelera: «Nueva sesión» se puede deshacer y lo añadido en la sesión nueva no se pierde', async () => {
  const a = await call('prep:docs:add', { kind: 'cv', text: 'CV for the undo test: SQL, Python and five years at Acme.', tab: 'interview' });
  const r = await call('prep:session:new', 'interview');
  assert.ok(r.removed >= 1);
  assert.ok(!(await call('prep:docs:list')).some((d: { id: string }) => d.id === a.id));       // fuera de la biblioteca…
  assert.equal((await call('prep:session:info', 'interview')).undo, r.removed);                // …pero recuperable
  const b = await call('prep:docs:add', { kind: 'job', text: 'Job posting added in the new session.', tab: 'interview' });
  const u = await call('prep:session:undo', 'interview');
  assert.ok(u.restored >= 1);
  const ids = (await call('prep:docs:list', 'interview')).map((d: { id: string }) => d.id);
  assert.ok(ids.includes(a.id) && ids.includes(b.id));                                         // vuelve lo anterior y se queda lo nuevo
  await assert.rejects(call('prep:session:undo', 'interview'), /nothing to undo/);
});

test('puntos de experiencia y fecha del examen con su plan de repaso', async () => {
  const x0 = await call('prep:xp:get');
  assert.equal(await call('prep:xp:add', 12), x0 + 12);
  assert.equal(await call('prep:xp:get'), x0 + 12);
  const dt = new Date(Date.now() + 5 * 86400000), pad = (n: number) => String(n).padStart(2, '0');
  const d = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;                 // fecha local
  const plan = await call('prep:exam:set', d);
  assert.equal(plan.days, 5);
  assert.equal((await call('prep:exam:get')).date, d);
  assert.equal(await call('prep:exam:set', ''), null);                                         // se borra
});
