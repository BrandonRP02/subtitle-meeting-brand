import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { cleanText, contentWords, gapAnalysis, parseQA, questionsFromDocs, questionsFromPack, sentencesOf, splitSections } from '../src/main/docs';
import { docxText, extractText, readZipEntry } from '../src/main/extract';
import { analyzeAssignment, buildCards, buildQuiz, cardsFromDoc, coverage, searchDocs, splitAssignment, taskShape, type StudyDoc } from '../src/main/study';

// ───────────── Documentos de ejemplo ─────────────
const NOTES_EN = `# Cell biology

The cell is the basic unit of life. All living organisms are made of cells, and every cell comes from another cell.

## Mitochondria
Mitochondria are organelles that produce most of the chemical energy a cell needs, in the form of ATP. They have their own DNA and they were probably once free-living bacteria. The number of mitochondria in a cell depends on how much energy the cell uses, and muscle cells contain thousands of them because they need so much energy.

## Photosynthesis
Photosynthesis is the process by which plants, algae and some bacteria convert light energy into chemical energy stored in glucose. It takes place in the chloroplasts, which contain the green pigment chlorophyll. The reaction needs water, carbon dioxide and light, and it releases oxygen as a by-product.

Osmosis: the movement of water across a semipermeable membrane from a region of low solute concentration to a region of high solute concentration.`;

const NOTES_ES = `# Biología celular

La mitocondria es el orgánulo que produce la mayor parte de la energía química de la célula en forma de ATP. Las células musculares tienen miles de mitocondrias porque necesitan mucha energía.

La fotosíntesis es el proceso mediante el cual las plantas convierten la energía de la luz en energía química almacenada en glucosa.`;

const doc = (id: string, text: string, kind: StudyDoc['kind'] = 'notes', title = 'Biology', subject = 'Biology'): StudyDoc => ({ id, title, subject, kind, text });
const bio = doc('d1', NOTES_EN);

test('secciones: títulos markdown, numerados y en mayúsculas; y frases con viñetas', () => {
  const s = splitSections(NOTES_EN);
  assert.deepEqual(s.map((x) => x.heading), ['Cell biology', 'Mitochondria', 'Photosynthesis']);
  assert.deepEqual(splitSections('INTRODUCTION\nSome text here.\n\n2.1 Cell structure\nMore text.').map((x) => x.heading), ['INTRODUCTION', '2.1 Cell structure']);
  assert.equal(splitSections('Just a paragraph without headings.').length, 1);
  assert.deepEqual(sentencesOf('Types of cells:\n- Prokaryotic cells have no nucleus\n- Eukaryotic cells have a nucleus. They are bigger.'),
    ['Types of cells:', 'Prokaryotic cells have no nucleus', 'Eukaryotic cells have a nucleus.', 'They are bigger.']);
  assert.equal(cleanText('﻿a\r\n\r\n\r\n\r\nb  \n'), 'a\n\nb');
});

test('pares pregunta/respuesta: con marcas (EN y ES) y sin ellas', () => {
  const marked = parseQA('Q: What is a vector?\nA: A quantity with magnitude and direction.\n\nP: ¿Qué es un escalar?\nR: Una magnitud sin dirección,\nsolo con valor.\n');
  assert.deepEqual(marked, [
    { q: 'What is a vector?', a: 'A quantity with magnitude and direction.' },
    { q: '¿Qué es un escalar?', a: 'Una magnitud sin dirección,\nsolo con valor.' },
  ]);
  const plain = parseQA('1. What does DNS do?\nIt translates domain names into IP addresses.\n2. What is a router?\nA device that forwards packets between networks.');
  assert.equal(plain.length, 2);
  assert.equal(plain[0].q, 'What does DNS do?');
  assert.match(plain[1].a, /forwards packets/);
});

test('contentWords: sin palabras vacías, una por raíz y las más repetidas primero', () => {
  assert.deepEqual(contentWords('Mitosis divides cells. Mitosis makes new cells. Cells use energy.', 3), ['cells', 'mitosis', 'divides']);
});

// ───────────── Tarjetas y cuestionarios ─────────────
test('tarjetas en inglés: definiciones (singular y plural), estilo «Término: …», huecos y temas', () => {
  const cards = cardsFromDoc(bio);
  const front = (t: string) => cards.find((c) => c.type === 'def' && c.front === t);
  assert.ok(front('What is the cell?'), cards.map((c) => c.front).join('\n'));
  assert.ok(front('What are mitochondria?'));
  assert.ok(front('What is photosynthesis?'));
  assert.ok(front('What is osmosis?'));
  assert.match(front('What are mitochondria?')!.short!, /^Organelles that produce/);
  assert.equal(front('What is osmosis?')!.section, 'Photosynthesis');
  assert.match(front('What is osmosis?')!.short!, /^The movement of water across a semipermeable membrane/);
  // siglas y nombres propios conservan la mayúscula
  const names = cardsFromDoc(doc('n1', 'ATP is the energy currency of the cell and it is made in mitochondria.\n\nThe Krebs cycle is a series of reactions that happen in the mitochondria.\n\nWe studied the Krebs cycle in class.'));
  assert.ok(names.some((c) => c.front === 'What is ATP?') && names.some((c) => c.front === 'What is the Krebs cycle?'), names.map((c) => c.front).join('\n'));

  const clozes = cards.filter((c) => c.type === 'cloze');
  assert.ok(clozes.length >= 3);
  for (const c of clozes) {
    assert.match(c.front, /_____/);
    assert.ok(!c.front.toLowerCase().includes(c.back.toLowerCase()), 'el hueco no deja ver la respuesta');
    assert.ok(c.hint);
  }
  assert.deepEqual(cards.filter((c) => c.type === 'topic').map((c) => c.front), ['Explain in your own words: Mitochondria', 'Explain in your own words: Photosynthesis']);
  assert.equal(new Set(cards.map((c) => c.id)).size, cards.length);
  assert.deepEqual(cardsFromDoc(bio).map((c) => c.id), cards.map((c) => c.id)); // ids estables: el repaso sobrevive a regenerar
});

test('tarjetas en español: el idioma de la tarjeta es el del documento', () => {
  const cards = cardsFromDoc(doc('d2', NOTES_ES, 'notes', 'Biología', 'Biología'));
  assert.ok(cards.some((c) => c.front === '¿Qué es la mitocondria?'), cards.map((c) => c.front).join('\n'));
  assert.ok(cards.some((c) => c.front === '¿Qué es la fotosíntesis?'));
});

test('un documento de preguntas y respuestas da una tarjeta por par; los de CV o tareas no dan tarjetas', () => {
  const qa = doc('d3', 'Q: What is TCP?\nA: A reliable, connection-oriented transport protocol.\nQ: What is UDP?\nA: A connectionless transport protocol with no delivery guarantee.', 'qa', 'Networking');
  assert.deepEqual(cardsFromDoc(qa).map((c) => [c.type, c.front]), [['qa', 'What is TCP?'], ['qa', 'What is UDP?']]);
  assert.equal(buildCards([doc('x', NOTES_EN, 'cv'), doc('y', NOTES_EN, 'assignment')]).length, 0);
});

test('cuestionario: la respuesta correcta está entre las opciones, sin repetidas y con origen', () => {
  const second = doc('d4', `# Chemistry\n\nAn atom is the smallest unit of an element that keeps its chemical properties.\n\nA molecule is a group of two or more atoms held together by chemical bonds.\n\nAn ion is an atom or molecule that carries an electric charge because it lost or gained electrons.\n\nA catalyst is a substance that speeds up a chemical reaction without being used up by it.`, 'notes', 'Chemistry', 'Chemistry');
  const cards = buildCards([bio, second]);
  const quiz = buildQuiz(cards, 8, () => 0.4);
  assert.ok(quiz.length >= 4);
  for (const it of quiz) {
    assert.ok(it.options.length >= 3 && it.options.length <= 4);
    assert.equal(new Set(it.options.map((o) => o.toLowerCase())).size, it.options.length);
    const card = cards.find((c) => c.id === it.cardId)!;
    assert.equal(it.options[it.answer], it.kind === 'def' ? card.short : card.back);
    assert.ok(it.source.length > 0);
  }
  assert.equal(buildQuiz([], 5).length, 0);
});

// ───────────── Búsqueda y tareas ─────────────
test('buscar en tus apuntes: el pasaje correcto primero, con su sección y documento', () => {
  const lib = [bio, doc('d5', 'Photosynthesis in detail\n\nLight reactions happen in the thylakoid membranes.', 'notes', 'Plants', 'Biology')];
  const r = searchDocs(lib, 'how do muscle cells get their energy?');
  assert.equal(r.hits[0].heading, 'Mitochondria');
  assert.equal(r.hits[0].doc, 'Biology');
  assert.match(r.hits[0].snippet, /muscle cells/);
  assert.ok(r.stems.length >= 3);
  assert.equal(searchDocs(lib, 'quantum chromodynamics').hits.length, 0);
  assert.equal(searchDocs([], 'energy').hits.length, 0);
  assert.equal(searchDocs(lib, 'the of and').hits.length, 0); // solo palabras vacías
});

test('enunciado: apartados numerados, estructura según el verbo y pasajes de tus apuntes', () => {
  const text = 'Instructions: answer all questions.\n1. Explain how mitochondria produce energy for the cell.\n   Use an example.\n2) Compare photosynthesis and osmosis.\n3. Calculate the ATP produced from 2 glucose molecules.';
  const items = splitAssignment(text);
  assert.deepEqual(items.map((i) => i.n), ['1', '2', '3']);
  assert.match(items[0].text, /Use an example/);

  assert.match(taskShape('Compare photosynthesis and osmosis.').shape[0], /criteria/);
  assert.equal(taskShape('Compare photosynthesis and osmosis.').verb, 'compare');
  assert.match(taskShape('Calcula la energía').shape[0], /data/);
  assert.match(taskShape('Hello there').shape[0], /directly/);

  const out = analyzeAssignment(text, [bio]);
  assert.equal(out.length, 3);
  assert.equal(out[0].passages[0].heading, 'Mitochondria');
  assert.ok(out[0].ideas.includes('mitochondria') && out[0].ideas.length > 3);
  assert.ok(!out[0].ideas.includes('explain')); // el verbo de la tarea no es una idea que cubrir
  assert.equal(analyzeAssignment('Why does the sky look blue?', []).length, 1);
  assert.equal(splitAssignment('Describe the water cycle.\n\nIt is due on Friday.').length, 1); // sin numerar: solo lo que parece una tarea
});

test('comprobar un borrador: qué ideas de tus apuntes faltan', () => {
  const ideas = ['mitochondria', 'energy', 'ATP', 'glucose'];
  const c = coverage('Mitochondria make energy for the cell using glucose.', ideas);
  assert.deepEqual(c.hit, ['mitochondria', 'energy', 'glucose']);
  assert.deepEqual(c.miss, ['ATP']);
  assert.equal(c.pct, 75);
  assert.equal(coverage('', ideas).pct, 0);
});

// ───────────── Preguntas desde tus documentos ─────────────
const JOB = `Backend Engineer

Responsibilities:
- Design and maintain REST APIs used by our mobile apps and partners
- Deploy services with Docker and Kubernetes on AWS
- Work closely with product managers and mentor junior developers

We use Python, PostgreSQL and Docker every day. Strong communication and leadership matter. Kubernetes experience is a plus; Kubernetes knowledge will be tested.`;
const CV = `Maria Lopez — Software developer
- Built a REST API in Python and PostgreSQL that handled 2 million requests per day
- Reduced deployment time by 40% with automated pipelines on AWS
- Led a team of 4 developers (2019-2022)
Skills: Python, PostgreSQL, AWS, Git`;

test('oferta frente a CV: habilidades que ya tienes, las que faltan y otros temas', () => {
  const g = gapAnalysis(JOB, CV, 'en');
  const names = (a: { name: string }[]) => a.map((x) => x.name);
  assert.ok(names(g.matched).includes('Python') && names(g.matched).includes('PostgreSQL') && names(g.matched).includes('AWS'));
  assert.ok(names(g.missing).includes('Docker') && names(g.missing).includes('Kubernetes'));
  assert.ok(g.missing.find((m) => m.name === 'Kubernetes')!.n >= 3);
  assert.ok(g.extra.includes('Git'));
  assert.ok(names(gapAnalysis(JOB, CV, 'es').missing).length >= 2);
  assert.ok(names(gapAnalysis('Buscamos liderazgo y comunicación', 'Tengo experiencia con liderazgo', 'es').matched).includes('Liderazgo'));
  assert.ok(names(gapAnalysis('We need C# and .NET', 'I know C# well', 'en').missing).includes('.NET'));
});

test('preguntas generadas: experiencia en lo que piden, huecos y cifras de tu CV', () => {
  const qs = questionsFromDocs({ job: JOB, cv: CV, lang: 'en', jobTitle: 'Backend Engineer' });
  const texts = qs.map((x) => x.text);
  assert.ok(texts.some((t) => /asks for Python.*Tell me about a time/.test(t)));
  assert.ok(texts.some((t) => /asks for Docker.*don't see on your CV/.test(t)));
  assert.ok(texts.some((t) => /Your CV says: "Reduced deployment time by 40%/.test(t)));
  assert.ok(!texts.some((t) => /2019-2022/.test(t) && /Your CV says/.test(t)), 'un rango de años no es una cifra de logro');
  assert.ok(texts.some((t) => /One of the responsibilities is: "Design and maintain REST APIs/.test(t)));
  assert.ok(qs.every((x) => x.cat === 'docs' && x.src === 'docs' && x.id.startsWith('d') && x.keys.length >= 2));
  assert.equal(new Set(qs.map((x) => x.id)).size, qs.length);
  assert.deepEqual(questionsFromDocs({ job: JOB, cv: CV, lang: 'en' }).map((x) => x.id), qs.map((x) => x.id)); // ids estables

  const es = questionsFromDocs({ job: JOB, cv: CV, lang: 'es' }).map((x) => x.text);
  assert.ok(es.some((t) => /^La oferta pide Python\./.test(t)) && es.some((t) => /^Tu CV dice: «/.test(t)));
  assert.equal(questionsFromDocs({ lang: 'en' }).length, 0);
  assert.ok(questionsFromDocs({ job: JOB, lang: 'en' }).some((x) => /asks for Docker.*Tell me about a time/.test(x.text)), 'sin CV todo es experiencia, no hueco');
});

test('banco propio de preguntas: nivel por etiqueta y respuesta modelo como ideas clave', () => {
  const qs = questionsFromPack('Q: [advanced] How does a database index speed up queries?\nA: An index keeps sorted pointers so the engine can binary search instead of scanning the whole table.\nQ: What is a primary key?\nA: A column that uniquely identifies every row.', 'My SQL pack');
  assert.deepEqual(qs.map((x) => x.level), [3, 2]);
  assert.equal(qs[0].text, 'How does a database index speed up queries?');
  assert.ok(qs[0].keys.includes('index') && qs[0].keys.length <= 8);
  assert.ok(qs.every((x) => x.cat === 'custom' && x.from === 'My SQL pack'));
  // En español: marcas P:/R: y niveles con o sin tilde
  const es = questionsFromPack('P: [básico] ¿Qué es una clave primaria?\nR: Una columna que identifica cada fila.\nP: [avanzado] ¿Cómo funciona un índice?\nR: Mantiene punteros ordenados.', 'Banco');
  assert.deepEqual(es.map((x) => x.level), [1, 3]);
  assert.equal(es[0].text, '¿Qué es una clave primaria?');
});

// ───────────── Archivos ─────────────
/** ZIP mínimo con un solo archivo comprimido (lo que necesita el lector de .docx). */
function zip(name: string, data: string): Buffer {
  const raw = Buffer.from(data, 'utf8'), comp = deflateRawSync(raw), nm = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nm.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nm.length, 28); central.writeUInt32LE(0, 42);
  const body = Buffer.concat([local, nm, comp]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + nm.length, 12); eocd.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, central, nm, eocd]);
}

test('Word (.docx): párrafos, títulos y listas; entidades XML; error claro si no es un .docx', () => {
  const xml = `<?xml version="1.0"?><w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Cell &amp; tissue</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">Cells are </w:t></w:r><w:r><w:t>small.</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>First point</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Ttulo2"/></w:pPr><w:r><w:t>Segunda parte</w:t></w:r></w:p>
  </w:body></w:document>`;
  const buf = zip('word/document.xml', xml);
  assert.equal(readZipEntry(buf, 'word/document.xml')!.toString('utf8'), xml);
  assert.equal(readZipEntry(buf, 'nope.xml'), null);
  assert.equal(docxText(buf), '# Cell & tissue\nCells are small.\n- First point\n# Segunda parte');
  assert.match(extractText('apuntes.docx', buf), /^# Cell & tissue/);
  assert.throws(() => docxText(Buffer.from('not a zip')), /valid Word document/);
});

test('texto plano: UTF-8 o Windows-1252, y se rechaza lo que no se puede leer', () => {
  assert.equal(extractText('a.txt', Buffer.from('Hola señor\r\n\r\n\r\nAdiós', 'utf8')), 'Hola señor\n\nAdiós');
  assert.equal(extractText('a.md', Buffer.from('Se\xf1or', 'latin1')), 'Señor');
  assert.throws(() => extractText('a.pdf', Buffer.from('%PDF')), /PDF/);
  assert.throws(() => extractText('a.exe', Buffer.from('MZ')), /Unsupported/);
  assert.throws(() => extractText('a.txt', Buffer.from('   \n ')), /no text/);
});

test('habilidades de automatización: n8n, Zapier, webhooks, OAuth; «CI/CD» es una sola habilidad', () => {
  const job = 'Experience with n8n or Zapier, REST APIs, webhooks and OAuth. CI/CD pipelines and Docker are a plus. Integrate OpenAI APIs.';
  const cv = 'Automaticé flujos en n8n con la API de OpenAI y Google Sheets. Uso Git y Docker.';
  const g = gapAnalysis(job, cv, 'en');
  const names = (xs: { name: string }[]) => xs.map((x) => x.name);
  for (const s of ['n8n', 'Docker', 'OpenAI']) assert.ok(names(g.matched).includes(s), `matched ${s}`);
  for (const s of ['Zapier', 'Webhooks', 'OAuth', 'CI/CD']) assert.ok(names(g.missing).includes(s), `missing ${s}`);
  assert.ok(!names(g.missing).includes('CI') && !names(g.matched).includes('CD'));
});

test('preguntas desde el CV: no usan la línea de contacto (correo, teléfono, enlaces) como logro', () => {
  const cv = 'Ana Pérez\nBogotá | ana@example.com | +57 300 000 0000 linkedin.com/in/ana | github.com/ana\nReduje el tiempo de respuesta de 4 horas a 20 minutos para 300 clientes con un asistente en Python.';
  const qs = questionsFromDocs({ cv, lang: 'en' }).map((q) => q.text);
  assert.equal(qs.length, 1);
  assert.match(qs[0], /Reduje el tiempo/);
  assert.ok(!qs.some((q) => /ana@example|linkedin|\+57/.test(q)));
});
