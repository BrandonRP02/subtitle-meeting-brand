// Plan de clase a partir de apuntes: temas, objetivos, minutos que suman, vocabulario, preguntas y exportación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLesson, lessonMarkdown, lessonTopics } from '../src/main/teach';
import { setLang } from '../src/i18n';
import type { StudyDoc } from '../src/main/study';

const BIO: StudyDoc = {
  id: 'd1', title: 'Biology notes', subject: 'Biology', kind: 'notes', text: `# Cell energy

Mitochondria are organelles that produce most of the chemical energy a cell needs, in the form of ATP. They have their own DNA and are found in almost all eukaryotic cells.
ATP stands for adenosine triphosphate and it stores energy in its phosphate bonds. For example, a muscle cell contains thousands of mitochondria because it needs a lot of energy.
Cellular respiration takes place in three stages: glycolysis, the Krebs cycle and the electron transport chain. About 36 molecules of ATP are produced from one molecule of glucose.

# Osmosis

Osmosis is the movement of water across a membrane from a region of low solute concentration to a region of high solute concentration.
Cells placed in pure water swell because water enters them. In salty water they shrink because water leaves them. This is why the concentration of a solution matters.`,
};
const ES: StudyDoc = {
  id: 'd2', title: 'Apuntes de historia', subject: 'Historia', kind: 'notes', text: `# La Revolución Francesa

La Revolución Francesa fue un proceso social y político que comenzó en 1789 y transformó Francia. La monarquía absoluta fue sustituida por una república.
Los Estados Generales son una asamblea que reunía a los tres estamentos: clero, nobleza y pueblo. Por ejemplo, en 1789 el tercer estado se proclamó Asamblea Nacional.
La Declaración de los Derechos del Hombre y del Ciudadano establece que todos los hombres nacen libres e iguales en derechos.`,
};
const TASK: StudyDoc = { id: 'd3', title: 'Homework', subject: 'Biology', kind: 'assignment', text: '1. Explain how osmosis works.' };

test('temas de clase: las secciones de tus apuntes; los enunciados y las secciones vacías no cuentan', () => {
  const t = lessonTopics([BIO, TASK]);
  assert.deepEqual(t.map((x) => x.heading), ['Cell energy', 'Osmosis']);
  assert.equal(t[0].doc, 'Biology notes');
  assert.ok(t[0].words > 30);
  assert.deepEqual(lessonTopics([TASK]), []);
});

test('plan de clase: objetivos, vocabulario de tus definiciones y minutos que suman exactamente la duración', () => {
  for (const minutes of [20, 45, 60, 90]) {
    const p = buildLesson([BIO], { minutes, audience: 'general' })!;
    assert.equal(p.steps.reduce((a, s) => a + s.minutes, 0), minutes, `${minutes} min`);
    assert.ok(p.steps.every((s) => s.minutes >= 1 && s.points.length));
    assert.ok(p.objectives.length >= 3);
    assert.ok(p.vocabulary.some((v) => /mitochondria/i.test(v.term)), 'vocabulario');
    assert.ok(p.checks.length >= 3 && p.checks.every((c) => c.q && c.a));
    assert.ok(p.studentQs.length >= 3);
    assert.deepEqual(p.sources, ['Biology notes › Cell energy', 'Biology notes › Osmosis']);
  }
  const p = buildLesson([BIO], { minutes: 45, audience: 'general' })!;
  assert.deepEqual(p.steps.map((s) => s.phase), ['Warm-up', 'Present the objectives', 'Direct instruction', 'Guided practice', 'Independent practice', 'Wrap-up']);
  assert.ok(buildLesson([BIO], { minutes: 15, audience: 'general' })!.steps.length === 5, 'clase corta: sin práctica independiente');
});

test('un tema concreto: solo esa sección; el nivel cambia los objetivos; el ticket de salida trae la respuesta entre las opciones', () => {
  const topic = lessonTopics([BIO])[1];
  const p = buildLesson([BIO], { topic: topic.id, minutes: 30, audience: 'beginners' })!;
  assert.equal(p.title, 'Osmosis');
  assert.deepEqual(p.sources, ['Biology notes › Osmosis']);
  assert.match(p.objectives[0], /^define /);
  const adv = buildLesson([BIO], { topic: topic.id, minutes: 30, audience: 'advanced' })!;
  assert.notDeepEqual(adv.objectives, p.objectives);
  for (const q of buildLesson([BIO], { minutes: 45, audience: 'general' })!.exit) {
    assert.ok(q.options.length >= 2 && q.answer >= 0 && q.answer < q.options.length);
  }
  assert.equal(buildLesson([BIO], { topic: 'nope#9', minutes: 30, audience: 'general' }), null);
  assert.equal(buildLesson([TASK], { minutes: 30, audience: 'general' }), null);
});

test('los apuntes en español dan preguntas y objetivos en español, y se sabe si caben en el tiempo', () => {
  const p = buildLesson([ES], { minutes: 45, audience: 'general' })!;
  assert.match(p.objectives[0], /^definir /);
  assert.ok(p.studentQs.every((q) => /^¿/.test(q)));
  assert.ok(p.vocabulary.some((v) => /Estados Generales/i.test(v.term)));
  const long = buildLesson([{ ...BIO, text: BIO.text + '\n' + 'Una frase más con palabras suficientes para llenar espacio de la clase de hoy. '.repeat(400) }], { minutes: 20, audience: 'general' })!;
  assert.equal(long.fit.verdict, 'long');
  assert.equal(buildLesson([BIO], { minutes: 180, audience: 'general' })!.fit.verdict, 'short');
});

test('Markdown del plan: título, tiempos, vocabulario, ticket de salida con claves y se traduce con la interfaz', () => {
  const p = buildLesson([BIO], { minutes: 45, audience: 'general' })!;
  const md = lessonMarkdown(p);
  assert.match(md, /^# Lesson plan: Biology notes/);
  assert.match(md, /### 3\. Direct instruction \(\d+ min\)/);
  assert.match(md, /## Vocabulary/);
  assert.match(md, /\*\*Answer key:\*\* 1[abcd]/);
  setLang('es');
  try { assert.match(lessonMarkdown(p), /^# Plan de clase: Biology notes/); assert.match(lessonMarkdown(p), /## Vocabulario/); } finally { setLang('en'); }
});
