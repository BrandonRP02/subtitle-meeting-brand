// Lectura de archivos para la biblioteca: texto plano, Markdown, Word (.docx) y PDF. Sin dependencias: un .docx es un ZIP con XML y el PDF se lee en pdf.ts.
import { inflateRawSync } from 'node:zlib';
import { cleanText } from './docs';
import { pdfText } from './pdf';
import { T } from '../i18n';

export const MAX_CHARS = 600_000;           // por documento
export const IMPORT_EXTS = ['txt', 'md', 'markdown', 'docx', 'pdf', 'csv'];

/** Contenido de un archivo dentro de un ZIP (solo entradas almacenadas o comprimidas con deflate, sin ZIP64). */
export function readZipEntry(buf: Buffer, name: string): Buffer | null {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    if (buf.toString('utf8', p + 46, p + 46 + nlen) === name) {
      if (off + 30 > buf.length) return null;
      const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
      const data = buf.subarray(start, start + csize);
      return method === 0 ? data : method === 8 ? inflateRawSync(data, { maxOutputLength: 64e6 }) : null;
    }
    p += 46 + nlen + elen + clen;
  }
  return null;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m);

/** Texto de un .docx: un párrafo por línea, los estilos de título como «# Título» y las listas como «- elemento». */
export function docxText(buf: Buffer): string {
  const xml = readZipEntry(buf, 'word/document.xml')?.toString('utf8');
  if (!xml) throw new Error(T('That file does not look like a valid Word document (.docx).'));
  const lines: string[] = [];
  for (const m of xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const p = m[1];
    const text = decodeXml([...p.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g)].map((x) => (x[1] !== undefined ? x[1] : x[0].startsWith('<w:tab') ? '\t' : ' ')).join('')).trim();
    if (!text) { lines.push(''); continue; }
    const style = p.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/)?.[1] ?? '';
    if (/^(?:heading|title|subtitle|ttulo|titulo|encabezado)/i.test(style)) lines.push('# ' + text);
    else if (/<w:numPr>/.test(p) || /^list/i.test(style)) lines.push('- ' + text);
    else lines.push(text);
  }
  return lines.join('\n');
}

/** Texto de un archivo según su extensión. Lanza un error con un mensaje claro si no se puede leer. */
export function extractText(fileName: string, buf: Buffer): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  let text: string;
  if (ext === 'docx') text = docxText(buf);
  else if (ext === 'pdf') text = pdfText(buf);
  else if (IMPORT_EXTS.includes(ext) || ext === 'text') {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  } else throw new Error(T('Unsupported file type. Use .txt, .md, .docx or .pdf, or paste the text.'));
  text = cleanText(text);
  if (!text) throw new Error(T('The file has no text.'));
  return text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
}
