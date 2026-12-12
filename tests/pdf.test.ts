import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { pdfText, tidyPdfText } from '../src/main/pdf';
import { extractText } from '../src/main/extract';

// ───────────── PDFs de ejemplo, escritos a mano ─────────────
const L = (s: string) => Buffer.from(s, 'latin1');
function build(objs: [number, string | Buffer][], trailer = '<< /Root 1 0 R >>'): Buffer {
  const parts: Buffer[] = [L('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n')];
  for (const [n, body] of objs) parts.push(L(`${n} 0 obj\n`), typeof body === 'string' ? L(body) : body, L('\nendobj\n'));
  parts.push(L(`trailer\n${trailer}\n%%EOF\n`));
  return Buffer.concat(parts);
}
const stream = (data: string | Buffer, extra = '', compress = false): Buffer => {
  const raw = typeof data === 'string' ? L(data) : data;
  const body = compress ? deflateSync(raw) : raw;
  return Buffer.concat([L(`<< /Length ${body.length} ${compress ? '/Filter /FlateDecode ' : ''}${extra}>>\nstream\n`), body, L('\nendstream')]);
};
const HELV = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
const onePage = (content: string, font = HELV, compress = false) => build([
  [1, '<< /Type /Catalog /Pages 2 0 R >>'],
  [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
  [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>'],
  [4, stream(content, '', compress)],
  [5, font],
]);

test('PDF sencillo: líneas unidas dentro del párrafo, párrafos separados y el título en su línea', () => {
  const pdf = onePage('BT /F1 12 Tf 72 700 Td (Cell biology) Tj 0 -14 Td (Mitosis is the process in which one cell divides) Tj 0 -14 Td (into two identical cells.) Tj 0 -40 Td (Osmosis is the movement of water.) Tj ET');
  assert.equal(pdfText(pdf), 'Cell biology\nMitosis is the process in which one cell divides into two identical cells.\n\nOsmosis is the movement of water.');
});

test('PDF con el contenido comprimido (Flate) y escapes en las cadenas', () => {
  const pdf = onePage('BT /F1 12 Tf 72 700 Td (Price \\(USD\\) \\\\ caf\\351 \\101 and more words here) Tj ET', HELV, true);
  assert.equal(pdfText(pdf), 'Price (USD) \\ café A and more words here');
});

test('fuente con «Differences»: nombres de glifo a texto (acentos, ñ, ligaduras)', () => {
  const font = '<< /Type /Font /Subtype /Type1 /BaseFont /X /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [65 /eacute /fi 97 /ntilde] >> >>';
  assert.equal(pdfText(onePage('BT /F1 12 Tf 72 700 Td (AB a) Tj ET', font)), 'éfi ñ');
});

test('estilo Chrome/Skia: tamaño 1 y la escala en la matriz; misma línea = espacio, otra línea = salto', () => {
  const pdf = onePage('BT /F1 1 Tf 12 0 0 12 72 700 Tm (Hello) Tj 12 0 0 12 130 700 Tm (world.) Tj 12 0 0 12 72 686 Tm (Second line here) Tj 12 0 0 12 72 640 Tm (Third paragraph) Tj ET');
  assert.equal(pdfText(pdf), 'Hello world.\nSecond line here\n\nThird paragraph');
});

test('letras colocadas una a una (Td): solo hay espacio donde el hueco es mayor que el avance del texto', () => {
  const widths = Array.from({ length: 224 }, () => 500).join(' ');
  const font = `<< /Type /Font /Subtype /TrueType /BaseFont /Arial /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${widths}] >>`;
  const pdf = onePage('BT /F1 10 Tf 72 700 Td (A) Tj 5 0 Td (B) Tj 5 0 Td (C) Tj 12 0 Td (D) Tj 4.2 0 Td (E) Tj ET', font);
  assert.equal(pdfText(pdf), 'ABC DE');
});

test('fuente Type0 (Identity-H) con ToUnicode: bfrange, bfchar, espacios por separación en TJ y por glifo', () => {
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
1 begincodespacerange <0000> <FFFF> endcodespacerange
3 beginbfchar <0003> <0020> <0040> <00E9> <0041> <00F1> endbfchar
1 beginbfrange <0010> <0029> <0061> endbfrange
endcmap end end`;
  const pdf = build([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>'],
    [4, stream('BT /F1 12 Tf 72 700 Td [<0017><001E><001B><0010> -320 <001C><0024><001D><0013><001E> <0003> <0040><0041>] TJ ET', '', true)],
    [5, '<< /Type /Font /Subtype /Type0 /BaseFont /ABC /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>'],
    [6, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ABC >>'],
    [7, stream(cmap)],
  ]);
  assert.equal(pdfText(pdf), 'hola mundo éñ');
});

test('PDF 1.5: objetos dentro de un flujo de objetos, varias páginas en orden y recursos heredados', () => {
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',                                                   // 1
    `<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 /Resources << /Font << /F1 6 0 R >> >> >>`, // 2
    '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',                                     // 3
    '<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>',                                     // 5
    HELV,                                                                                  // 6
  ];
  const ids = [1, 2, 3, 5, 6];
  let off = 0;
  const head = ids.map((id, i) => { const s = `${id} ${off} `; off += bodies[i].length + 1; return s; }).join('');
  const objstm = stream(head + '\n' + bodies.join('\n'), `/Type /ObjStm /N ${ids.length} /First ${head.length + 1} `, true);
  const pdf = build([
    [8, objstm],
    [4, stream('BT /F1 12 Tf 72 700 Td (Page one text goes here.) Tj ET', '', true)],
    [7, stream('BT /F1 12 Tf 72 700 Td (Page two text goes here.) Tj ET', '', true)],
    [9, stream('', '/Type /XRef /Root 1 0 R ')],
  ], '');
  assert.equal(pdfText(pdf), 'Page one text goes here.\n\nPage two text goes here.');
});

test('texto dentro de un «Form XObject»', () => {
  const pdf = build([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /XObject << /Fm1 6 0 R >> >> >>'],
    [4, stream('q /Fm1 Do Q')],
    [5, HELV],
    [6, stream('BT /F1 12 Tf 72 700 Td (Inside a form object) Tj ET', '/Type /XObject /Subtype /Form /Resources << /Font << /F1 5 0 R >> >> ')],
  ]);
  assert.equal(pdfText(pdf), 'Inside a form object');
});

test('errores claros: no es un PDF, protegido con contraseña, escaneado (sin texto)', () => {
  assert.throws(() => pdfText(Buffer.from('esto no es un pdf, es texto normal')), /valid PDF/);
  const locked = build([[1, '<< /Type /Catalog /Pages 2 0 R >>'], [2, '<< /Type /Pages /Kids [] /Count 0 >>']], '<< /Root 1 0 R /Encrypt 9 0 R >>');
  assert.throws(() => pdfText(locked), /password/);
  const scan = build([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [3, '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>'],
    [4, stream('q 612 0 0 792 0 0 cm /Im1 Do Q')],
    [5, stream(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), '/Type /XObject /Subtype /Image /Width 1 /Height 1 /Filter /DCTDecode ')],
  ]);
  assert.throws(() => pdfText(scan), /No readable text/);
});

test('un PDF dañado no cuelga ni revienta: da un error o un texto, nunca una excepción rara', () => {
  const good = onePage('BT /F1 12 Tf 72 700 Td (Some readable words in a sentence.) Tj ET');
  for (const cut of [20, 60, 140, good.length - 30]) {
    try { pdfText(good.subarray(0, cut)); } catch (e) { assert.ok(e instanceof Error && e.message.length > 0); }
  }
  const noise = Buffer.concat([L('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Kids [2 0 R] /Type /Pages >>\nendobj\n'), Buffer.alloc(300, 0x28)]);
  assert.throws(() => pdfText(noise), /No readable text/);        // referencias circulares y cadenas sin cerrar
});

test('extractText lee .pdf como los demás formatos y limpia el texto', () => {
  const pdf = onePage('BT /F1 12 Tf 72 700 Td (A short document about vectors and their magnitude.) Tj ET');
  assert.equal(extractText('Notes.PDF', pdf), 'A short document about vectors and their magnitude.');
  assert.throws(() => extractText('old.doc', Buffer.from('x')), /Unsupported file type/);
});

test('tidyPdfText: une líneas cortadas y palabras con guion, deja viñetas y títulos', () => {
  const raw = ['Introduction', 'Cells are the basic unit of life and every living organism is made of', 'one or more cells. Most are micro-', 'scopic.', '', '• first item', '• second item', '2. Numbered step', 'Another sentence.'].join('\n');
  assert.equal(tidyPdfText(raw),
    'Introduction\nCells are the basic unit of life and every living organism is made of one or more cells. Most are microscopic.\n\n- first item\n- second item\n2. Numbered step\nAnother sentence.');
});

test('estilo ReportLab: cada bloque se coloca con «cm» (q/Q); los títulos no se pegan a la línea de arriba', () => {
  const block = (y: number, body: string) => `q\n1 0 0 1 51 ${y} cm\nq\nBT 1 0 0 1 0 2 Tm /F1 9 Tf 11 TL ${body} ET\nQ\nQ\n`;
  const contact = '(Bogot\\341, Colombia | ana@example.com | +57 300 000 0000) Tj T* (linkedin.com/in/ana | github.com/ana) Tj T*';
  const pdf = onePage(
    block(700, contact) + block(684, '(PERFIL PROFESIONAL) Tj') +
    block(640, '(Desarrolladora con experiencia en Python y automatizaci\\363n de procesos operativos en equipos remotos.) Tj') +   // sin «T*» final: solo la matriz separa los bloques
    block(620, '(HABILIDADES) Tj') + block(606, '(Lenguajes: Python, SQL) Tj') + block(594, '(Herramientas: Git, Linux) Tj'),
    HELV, true);
  assert.equal(pdfText(pdf), 'Bogotá, Colombia | ana@example.com | +57 300 000 0000\nlinkedin.com/in/ana | github.com/ana\nPERFIL PROFESIONAL\n\nDesarrolladora con experiencia en Python y automatización de procesos operativos en equipos remotos.\n\nHABILIDADES\nLenguajes: Python, SQL\nHerramientas: Git, Linux');
});

test('tidyPdfText: un título en mayúsculas ni se une a la línea larga de arriba ni a la de abajo', () => {
  const t = tidyPdfText('Herramientas: Linux, Git, GitHub, tcpdump y muchas otras que usa cada día\nEXPERIENCIA PROFESIONAL\nAutomation Developer | ACME | 2026\nTexto de un párrafo que se parte\nen dos líneas.');
  assert.equal(t, 'Herramientas: Linux, Git, GitHub, tcpdump y muchas otras que usa cada día\nEXPERIENCIA PROFESIONAL\nAutomation Developer | ACME | 2026\nTexto de un párrafo que se parte en dos líneas.');
});
