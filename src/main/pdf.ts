// Lector mínimo de PDF: extrae el texto de las páginas sin dependencias (solo zlib de Node).
// Cubre lo habitual: objetos y flujos comprimidos (Flate), flujos de objetos (PDF 1.5), fuentes con ToUnicode (Word, Chrome, LibreOffice),
// fuentes simples con codificación estándar o «Differences». No descifra PDFs protegidos ni hace OCR de escaneados.
import { constants, inflateSync } from 'node:zlib';
import { T } from '../i18n';

// ───────────── Objetos PDF ─────────────
type V = null | boolean | number | { t: 'name'; v: string } | { t: 'str'; v: Buffer } | { t: 'ref'; n: number } | { t: 'arr'; v: V[] } | { t: 'dict'; v: Record<string, V> } | { t: 'kw'; v: string };
type Dict = Record<string, V>;
interface PObj { v: V; data?: Buffer }

const isWs = (c: number) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = (c: number) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const isReg = (c: number) => !isWs(c) && !isDelim(c);
const nameOf = (v: V | undefined): string => (v && typeof v === 'object' && v.t === 'name' ? v.v : '');
const kwOf = (v: V): string | null => (v && typeof v === 'object' && v.t === 'kw' ? v.v : null);

class Lexer {
  constructor(readonly b: Buffer, public p = 0) {}
  skip() {
    const { b } = this;
    while (this.p < b.length) {
      const c = b[this.p];
      if (isWs(c)) this.p++;
      else if (c === 37) { while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++; }
      else break;
    }
  }
  /** Siguiente valor. En «modo objeto», «n g R» es una referencia. Una palabra clave suelta sale como {t:'kw'}. */
  read(obj: boolean, depth = 0): V {
    this.skip();
    const { b } = this;
    if (this.p >= b.length) return { t: 'kw', v: '' };
    if (depth > 40) { this.p = b.length; return null; }
    const c = b[this.p];
    if (c === 47) {
      this.p++;
      const s = this.p;
      while (this.p < b.length && isReg(b[this.p])) this.p++;
      return { t: 'name', v: b.toString('latin1', s, this.p).replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) };
    }
    if (c === 40) return { t: 'str', v: this.literal() };
    if (c === 60) {
      if (b[this.p + 1] !== 60) return { t: 'str', v: this.hex() };
      this.p += 2;
      const v: Dict = {};
      for (;;) {
        this.skip();
        if (this.p >= b.length) break;
        if (b[this.p] === 62 && b[this.p + 1] === 62) { this.p += 2; break; }
        const k = this.read(obj, depth + 1);
        if (k && typeof k === 'object' && k.t === 'name') v[k.v] = this.read(obj, depth + 1);
      }
      return { t: 'dict', v };
    }
    if (c === 91) {
      this.p++;
      const v: V[] = [];
      for (;;) {
        this.skip();
        if (this.p >= b.length) break;
        if (b[this.p] === 93) { this.p++; break; }
        v.push(this.read(obj, depth + 1));
      }
      return { t: 'arr', v };
    }
    if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) { this.p++; return { t: 'kw', v: String.fromCharCode(c) }; }
    const s = this.p;
    while (this.p < b.length && isReg(b[this.p])) this.p++;
    const w = b.toString('latin1', s, this.p);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) {
      const n = parseFloat(w);
      if (obj && /^\d+$/.test(w)) {               // ¿«n g R»?
        const save = this.p;
        this.skip();
        const g = this.p;
        while (this.p < b.length && b[this.p] >= 48 && b[this.p] <= 57) this.p++;
        if (this.p > g) {
          this.skip();
          if (b[this.p] === 82 && (this.p + 1 >= b.length || !isReg(b[this.p + 1]))) { this.p++; return { t: 'ref', n }; }
        }
        this.p = save;
      }
      return n;
    }
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    return { t: 'kw', v: w };
  }
  private literal(): Buffer {
    const { b } = this;
    this.p++;
    const out: number[] = [];
    let depth = 1;
    while (this.p < b.length) {
      const c = b[this.p++];
      if (c === 92) {
        const d = b[this.p++];
        if (d === 110) out.push(10); else if (d === 114) out.push(13); else if (d === 116) out.push(9); else if (d === 98) out.push(8); else if (d === 102) out.push(12);
        else if (d >= 48 && d <= 55) { let n = d - 48; for (let i = 0; i < 2 && b[this.p] >= 48 && b[this.p] <= 55; i++) n = n * 8 + b[this.p++] - 48; out.push(n & 255); }
        else if (d === 13) { if (b[this.p] === 10) this.p++; }
        else if (d !== 10 && d !== undefined) out.push(d);
      } else if (c === 40) { depth++; out.push(c); }
      else if (c === 41) { if (--depth === 0) break; out.push(c); }
      else out.push(c);
    }
    return Buffer.from(out);
  }
  private hex(): Buffer {
    const { b } = this;
    this.p++;
    const s = this.p;
    while (this.p < b.length && b[this.p] !== 62) this.p++;
    const h = b.toString('latin1', s, this.p).replace(/[^0-9a-fA-F]/g, '');
    this.p++;
    return Buffer.from(h.length % 2 ? h + '0' : h, 'hex');
  }
}

// ───────────── Fuentes: de los códigos del PDF a texto ─────────────
/** Cómo leer una fuente: bytes por código, de código a texto, y anchos (milésimas de em) para saber cuánto avanza el texto. */
interface Font { bytes: 1 | 2; map: Map<number, string> | null; widths: Map<number, number>; dw: number }
const NO_FONT: Font = { bytes: 1, map: null, widths: new Map(), dw: 500 };

const u16 = (h: string): string => {
  if (h.length <= 2) return String.fromCharCode(parseInt(h || '0', 16));
  let s = '';
  for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
  return s;
};

/** CMap «ToUnicode»: bfchar y bfrange. */
function parseCMap(t: string): { map: Map<number, string>; bytes: 1 | 2 } {
  const map = new Map<number, string>();
  let bytes = 0;
  const cs = /begincodespacerange([\s\S]*?)endcodespacerange/.exec(t);
  const first = cs && /<([0-9a-fA-F]+)>/.exec(cs[1]);
  if (first) bytes = Math.ceil(first[1].length / 2);
  for (const m of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const x of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
      if (!bytes) bytes = Math.ceil(x[1].length / 2);
      if (map.size < 200_000) map.set(parseInt(x[1], 16), u16(x[2]));
    }
  }
  for (const m of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const x of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      if (!bytes) bytes = Math.ceil(x[1].length / 2);
      const lo = parseInt(x[1], 16), hi = Math.min(parseInt(x[2], 16), lo + 65535);
      if (x[3][0] === '[') {
        const items = [...x[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((y) => u16(y[1]));
        for (let c = lo; c <= hi && c - lo < items.length && map.size < 200_000; c++) map.set(c, items[c - lo]);
      } else {
        const base = u16(x[3].slice(1, -1));
        if (!base) continue;
        const head = base.slice(0, -1), last = base.charCodeAt(base.length - 1);
        for (let c = lo; c <= hi && map.size < 200_000; c++) map.set(c, head + String.fromCharCode(last + (c - lo)));
      }
    }
  }
  return { map, bytes: bytes === 1 ? 1 : 2 };
}

const GLYPHS: Record<string, string> = {
  space: ' ', period: '.', comma: ',', colon: ':', semicolon: ';', exclam: '!', question: '?', hyphen: '-', minus: '-', underscore: '_', plus: '+', equal: '=',
  less: '<', greater: '>', asterisk: '*', ampersand: '&', percent: '%', dollar: '$', numbersign: '#', at: '@', slash: '/', backslash: '\\', bar: '|',
  parenleft: '(', parenright: ')', bracketleft: '[', bracketright: ']', braceleft: '{', braceright: '}', quotesingle: "'", quotedbl: '"', asciitilde: '~', asciicircum: '^', grave: '`',
  quoteright: '’', quoteleft: '‘', quotedblleft: '“', quotedblright: '”', quotesinglbase: '‚', quotedblbase: '„', endash: '–', emdash: '—', bullet: '•', ellipsis: '…',
  guillemotleft: '«', guillemotright: '»', questiondown: '¿', exclamdown: '¡', degree: '°', copyright: '©', registered: '®', trademark: '™', section: '§', paragraph: '¶',
  Euro: '€', sterling: '£', yen: '¥', cent: '¢', multiply: '×', divide: '÷', germandbls: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', oslash: 'ø', Oslash: 'Ø', aring: 'å', Aring: 'Å',
  fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  dotlessi: 'ı', Lslash: 'Ł', lslash: 'ł', Scaron: 'Š', scaron: 'š', Zcaron: 'Ž', zcaron: 'ž', Ccedilla: 'Ç', ccedilla: 'ç',
};
const ACCENT: Record<string, string> = { grave: '̀', acute: '́', circumflex: '̂', tilde: '̃', dieresis: '̈', ring: '̊', cedilla: '̧', caron: '̌' };

function glyphChar(name: string): string {
  if (GLYPHS[name] !== undefined) return GLYPHS[name];
  if (/^[A-Za-z]$/.test(name)) return name;
  const u = /^uni([0-9A-Fa-f]{4})$/.exec(name) ?? /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (u) return String.fromCodePoint(parseInt(u[1], 16));
  const a = /^([A-Za-z])(grave|acute|circumflex|tilde|dieresis|ring|cedilla|caron)$/.exec(name);
  return a ? (a[1] + ACCENT[a[2]]).normalize('NFC') : '';
}

function decoder(label: string): TextDecoder {
  try { return new TextDecoder(label); } catch { return new TextDecoder('windows-1252'); }
}

// ───────────── Documento ─────────────
class Pdf {
  objs = new Map<number, PObj>();
  private fonts = new Map<number, Font>();
  private budget = 400e6;                        // bytes que se pueden descomprimir en total
  readonly raw: string;
  constructor(readonly b: Buffer) {
    this.raw = b.toString('latin1');
    this.load();
    this.expandObjStms();
  }

  deref = (v: V | undefined): V => {
    let n = 0;
    while (v && typeof v === 'object' && v.t === 'ref' && n++ < 20) v = this.objs.get(v.n)?.v;
    return v ?? null;
  };
  dict = (v: V | undefined): Dict | null => { const x = this.deref(v); return x && typeof x === 'object' && x.t === 'dict' ? x.v : null; };
  arr = (v: V | undefined): V[] => { const x = this.deref(v); return x && typeof x === 'object' && x.t === 'arr' ? x.v : []; };
  /** El objeto (con su flujo, si lo tiene) al que apunta una referencia. */
  private obj(v: V | undefined): PObj | undefined {
    for (let n = 0; n < 20 && v && typeof v === 'object' && v.t === 'ref'; n++) {
      const o = this.objs.get(v.n);
      if (!o) return undefined;
      if (o.v && typeof o.v === 'object' && o.v.t === 'ref') { v = o.v; continue; }
      return o;
    }
    return undefined;
  }

  private load() {
    const { b, raw } = this;
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    for (let m = re.exec(raw); m; m = re.exec(raw)) {
      const lx = new Lexer(b, re.lastIndex);
      const v = lx.read(true);
      let data: Buffer | undefined;
      lx.skip();
      if (v && typeof v === 'object' && v.t === 'dict' && raw.startsWith('stream', lx.p)) {
        let st = lx.p + 6;
        if (b[st] === 13) st++;
        if (b[st] === 10) st++;
        const len = v.v.Length;
        let end: number;
        if (typeof len === 'number' && st + len <= b.length && /^\s*endstream/.test(raw.slice(st + len, st + len + 14))) end = st + len;
        else {
          const e = raw.indexOf('endstream', st);
          end = e < 0 ? b.length : e;
          if (b[end - 1] === 10) end--;
          if (b[end - 1] === 13) end--;
        }
        data = b.subarray(st, end);
        re.lastIndex = Math.max(re.lastIndex, end);
      }
      this.objs.set(Number(m[1]), { v, data });
    }
  }

  /** Bytes de un flujo ya sin comprimir (null si el filtro no se sabe leer). */
  stream(o: PObj | undefined): Buffer | null {
    if (!o?.data || !(o.v && typeof o.v === 'object' && o.v.t === 'dict')) return null;
    const f = this.deref(o.v.v.Filter);
    const filters = (f && typeof f === 'object' && f.t === 'arr' ? f.v : f ? [f] : []).map((x) => nameOf(this.deref(x)));
    let buf = o.data;
    for (const fl of filters) {
      if (fl === 'FlateDecode' || fl === 'Fl') {
        let out: Buffer | null = null;
        for (const flush of [constants.Z_FINISH, constants.Z_SYNC_FLUSH]) {
          try { out = inflateSync(buf, { finishFlush: flush, maxOutputLength: 64e6 }); break; } catch { /* se prueba tolerando un final cortado */ }
        }
        if (!out) return null;
        buf = out;
      } else if (fl === 'ASCIIHexDecode' || fl === 'AHx') {
        const h = buf.toString('latin1').replace(/>.*$/s, '').replace(/[^0-9a-fA-F]/g, '');
        buf = Buffer.from(h.length % 2 ? h + '0' : h, 'hex');
      } else if (fl === 'ASCII85Decode' || fl === 'A85') buf = ascii85(buf);
      else return null;
    }
    this.budget -= buf.length;
    return this.budget < 0 ? null : buf;
  }

  /** Flujos de objetos (PDF 1.5): varios objetos pequeños comprimidos dentro de uno. */
  private expandObjStms() {
    for (const o of [...this.objs.values()]) {
      const d = o.v && typeof o.v === 'object' && o.v.t === 'dict' ? o.v.v : null;
      if (!d || nameOf(d.Type) !== 'ObjStm') continue;
      const data = this.stream(o);
      if (!data) continue;
      const n = Number(this.deref(d.N)), first = Number(this.deref(d.First));
      if (!(n > 0) || !(first >= 0)) continue;
      const lx = new Lexer(data, 0);
      const heads: [number, number][] = [];
      for (let i = 0; i < Math.min(n, 100_000); i++) {
        const a = lx.read(false), c = lx.read(false);
        if (typeof a !== 'number' || typeof c !== 'number') break;
        heads.push([a, c]);
      }
      for (const [id, off] of heads) if (!this.objs.has(id)) this.objs.set(id, { v: new Lexer(data, first + off).read(true) });
    }
  }

  get encrypted(): boolean { return /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(this.raw); }

  private font(v: V | undefined): Font {
    const key = v && typeof v === 'object' && v.t === 'ref' ? v.n : -1;
    if (key >= 0 && this.fonts.has(key)) return this.fonts.get(key)!;
    const f = this.makeFont(v);
    if (key >= 0) this.fonts.set(key, f);
    return f;
  }

  /** Anchos de una fuente: /W y /DW en las compuestas (CID); /Widths y /FirstChar en las simples. */
  private fontWidths(d: Dict, type0: boolean): { widths: Map<number, number>; dw: number } {
    const widths = new Map<number, number>();
    const num = (v: V | undefined) => { const x = this.deref(v); return typeof x === 'number' ? x : NaN; };
    if (type0) {
      const desc = this.dict(this.arr(d.DescendantFonts)[0]);
      if (!desc) return { widths, dw: 1000 };
      const a = this.arr(desc.W);
      for (let i = 0; i < a.length && widths.size < 70_000;) {
        const c = num(a[i]), nx = this.deref(a[i + 1]);
        if (!Number.isFinite(c)) { i++; continue; }
        if (nx && typeof nx === 'object' && nx.t === 'arr') { nx.v.forEach((x, k) => { const w = num(x); if (Number.isFinite(w)) widths.set(c + k, w); }); i += 2; }
        else {
          const hi = num(a[i + 1]), w = num(a[i + 2]);
          if (Number.isFinite(hi) && Number.isFinite(w)) for (let k = c; k <= Math.min(hi, c + 65_535); k++) widths.set(k, w);
          i += 3;
        }
      }
      const dw = num(desc.DW);
      return { widths, dw: Number.isFinite(dw) ? dw : 1000 };
    }
    const first = num(d.FirstChar);
    if (Number.isFinite(first)) this.arr(d.Widths).forEach((x, k) => { const w = num(x); if (Number.isFinite(w)) widths.set(first + k, w); });
    const missing = num(this.dict(d.FontDescriptor)?.MissingWidth);
    return { widths, dw: missing > 0 ? missing : 500 };
  }

  private makeFont(v: V | undefined): Font {
    const d = this.dict(v);
    if (!d) return NO_FONT;
    const type0 = nameOf(this.deref(d.Subtype)) === 'Type0';
    const w = this.fontWidths(d, type0);
    const tu = d.ToUnicode ? this.stream(this.obj(d.ToUnicode)) : null;
    if (tu) {
      const cm = parseCMap(tu.toString('latin1'));
      if (cm.map.size) return { bytes: type0 ? 2 : cm.bytes, map: cm.map, ...w };
    }
    if (type0) return { bytes: 2, map: null, ...w };      // códigos de glifo sin ToUnicode: no hay forma de leerlos
    // Fuente simple: codificación base (WinAnsi/Estándar o MacRoman) y «Differences»
    const enc = this.deref(d.Encoding);
    const encDict = this.dict(enc);
    const baseName = encDict ? nameOf(this.deref(encDict.BaseEncoding)) : nameOf(enc);
    const dec = decoder(baseName === 'MacRomanEncoding' ? 'macintosh' : 'windows-1252');
    const map = new Map<number, string>();
    for (let c = 32; c < 256; c++) map.set(c, dec.decode(Uint8Array.of(c)));
    if (encDict) {
      let code = 0;
      for (const it of this.arr(encDict.Differences)) {
        const x = this.deref(it);
        if (typeof x === 'number') code = x;
        else if (x && typeof x === 'object' && x.t === 'name') map.set(code++, glyphChar(x.v));
      }
    }
    return { bytes: 1, map, ...w };
  }

  private show(font: Font, s: Buffer): string {
    if (!font.map) return font.bytes === 1 ? s.toString('latin1') : '';
    let out = '';
    if (font.bytes === 1) for (const c of s) out += font.map.get(c) ?? (c === 32 ? ' ' : '');
    else for (let i = 0; i + 1 < s.length; i += 2) out += font.map.get(s.readUInt16BE(i)) ?? '';
    return out;
  }

  /** Cuánto avanza un texto: suma de anchos (milésimas de em), número de códigos y de espacios (código 32 en fuentes de 1 byte). */
  private advance(font: Font, s: Buffer): { w: number; n: number; sp: number } {
    let w = 0, n = 0, sp = 0;
    if (font.bytes === 1) for (const c of s) { w += font.widths.get(c) ?? font.dw; n++; if (c === 32) sp++; }
    else for (let i = 0; i + 1 < s.length; i += 2) { w += font.widths.get(s.readUInt16BE(i)) ?? font.dw; n++; }
    return { w, n, sp };
  }

  /** Recorre las operaciones de texto de un contenido y devuelve su texto, con saltos de línea y de párrafo. */
  private interpret(content: Buffer, res: Dict | null, depth: number, seen: Set<number>): string {
    const lx = new Lexer(content);
    const fonts = res ? this.dict(res.Font) : null;
    let cur = '', pending = 0;                                  // 0 nada · 1 espacio · 2 salto · 3 párrafo
    let font = NO_FONT, fs = 12, leading = 0, scale = 1, tc = 0, tw = 0, th = 1;
    let lastE: number | null = null, lastF: number | null = null, atStart = true;
    let ctm = [1, 0, 0, 1, 0, 0];                               // matriz de transformación (cm): cada bloque de ReportLab/Skia se coloca con ella
    const ctmStack: number[][] = [];
    const abs = (x: number, y: number): [number, number] => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
    const sx = () => Math.hypot(ctm[0], ctm[1]) || 1, sy = () => Math.hypot(ctm[2], ctm[3]) || 1;
    let adv = 0;                                                // lo que avanzó el texto desde el último movimiento (espacio de texto)
    const args: V[] = [];
    const sep = (k: number) => { if (k > pending) pending = k; };
    const emit = (s: string) => {
      if (!s) return;
      if (pending && cur) {
        if (pending === 1) { if (!/\s$/.test(cur)) cur += ' '; }
        else { cur = cur.replace(/ +$/, ''); const have = /\n*$/.exec(cur)![0].length; cur += '\n'.repeat(Math.max(0, pending - 1 - have)); }
      }
      pending = 0;
      cur += s;
    };
    /** Un movimiento del texto. En la misma línea solo es un espacio si el hueco (lo que se movió menos lo que avanzó el texto) es de verdad un hueco. */
    const move = (dx: number, dy: number, base: number, advanced: number) => {
      const r = Math.abs(dy) / (base || 1);
      if (r < 0.35) { if (Math.abs(dx - advanced) > 0.2 * base) sep(1); } else sep(r > 1.9 ? 3 : 2);
      adv = 0;
    };
    const num = (i: number) => { const x = args[args.length - 1 - i]; return typeof x === 'number' ? x : 0; };
    const str = (v: V | undefined) => {
      if (!(v && typeof v === 'object' && v.t === 'str')) return '';
      const a = this.advance(font, v.v);
      adv += ((a.w / 1000) * fs + a.n * tc + a.sp * tw) * th;
      return this.show(font, v.v);
    };

    for (let guard = 0; guard < 3_000_000; guard++) {
      const t = lx.read(false);
      const op = kwOf(t);
      if (op === '' ) break;
      if (op === null) { args.push(t); if (args.length > 64) args.shift(); continue; }
      switch (op) {
        case 'BT': atStart = true; break;
        case 'Tf': { const nm = nameOf(args[args.length - 2]); font = fonts && nm ? this.font(fonts[nm]) : NO_FONT; fs = Math.abs(num(0)) || fs; break; }
        case 'TL': leading = num(0); break;
        case 'Tc': tc = num(0); break;
        case 'Tw': tw = num(0); break;
        case 'Tz': th = (num(0) || 100) / 100; break;
        case 'Td': case 'TD': {
          const tx = num(1), ty = num(0);
          if (op === 'TD') leading = -ty;
          if (atStart) {                                       // el primer Td de un BT es una posición absoluta
            const [E, F] = abs(tx, ty);
            move(lastE === null ? 0 : E - lastE, lastF === null ? 0 : F - lastF, fs * sy(), adv * scale * sx());
            lastE = E; lastF = F; atStart = false; scale = 1;
          } else { move(tx, ty, fs, adv); lastE = (lastE ?? 0) + tx * scale * ctm[0]; lastF = (lastF ?? 0) + ty * scale * ctm[3]; }
          break;
        }
        case 'Tm': {
          const e = num(1), f = num(0), next = Math.hypot(num(2), num(3)) || 1;
          const [E, F] = abs(e, f);
          if (lastE !== null && lastF !== null) move(E - lastE, F - lastF, fs * next * sy(), adv * scale * sx());
          adv = 0; scale = next; lastE = E; lastF = F; atStart = false;
          break;
        }
        case 'T*': move(0, -leading, fs, adv); if (lastF !== null) lastF -= leading * scale * ctm[3]; break;
        case 'q': if (ctmStack.length < 64) ctmStack.push(ctm); break;
        case 'Q': ctm = ctmStack.pop() ?? ctm; break;
        case 'cm': {
          if (args.length >= 6) {
            const [a, b, c, d, e, f] = args.slice(-6).map((x) => (typeof x === 'number' ? x : 0)), m = ctm;
            ctm = [a * m[0] + b * m[2], a * m[1] + b * m[3], c * m[0] + d * m[2], c * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]];
          }
          break;
        }
        case 'Tj': emit(str(args[args.length - 1])); break;
        case "'": case '"': {
          if (op === '"') { tw = num(2); tc = num(1); }
          move(0, -leading, fs, adv); if (lastF !== null) lastF -= leading * scale * ctm[3];
          emit(str(args[args.length - 1]));
          break;
        }
        case 'TJ': {
          const a = args[args.length - 1];
          if (a && typeof a === 'object' && a.t === 'arr') {
            for (const it of a.v) {
              if (typeof it === 'number') { adv -= (it / 1000) * fs * th; if (it <= -180) sep(1); }
              else emit(str(it));
            }
          }
          break;
        }
        case 'Do': {
          const ref = (res ? this.dict(res.XObject) : null)?.[nameOf(args[args.length - 1])];
          const key = ref && typeof ref === 'object' && ref.t === 'ref' ? ref.n : -1;
          const o = this.obj(ref);
          const d = o && o.v && typeof o.v === 'object' && o.v.t === 'dict' ? o.v.v : null;
          if (d && nameOf(d.Subtype) === 'Form' && depth < 3 && !seen.has(key)) {
            const body = this.stream(o);
            if (body) { sep(2); emit(this.interpret(body, this.dict(d.Resources) ?? res, depth + 1, new Set([...seen, key]))); sep(2); }
          }
          break;
        }
        case 'BI': {                                           // imagen en línea: se salta hasta «EI»
          const rest = content.toString('latin1', lx.p);
          const m = /\sEI(?=\s|$)/.exec(rest);
          lx.p = m ? lx.p + m.index + m[0].length : content.length;
          break;
        }
        default: break;
      }
      args.length = 0;
    }
    return cur;
  }

  /** Páginas en orden del documento. */
  private pages(): Dict[] {
    const out: Dict[] = [];
    const seen = new Set<number>();
    const walk = (v: V | undefined, inherited: Dict | null, depth: number) => {
      const key = v && typeof v === 'object' && v.t === 'ref' ? v.n : -1;
      if (key >= 0) { if (seen.has(key)) return; seen.add(key); }
      const d = this.dict(v);
      if (!d || depth > 30 || out.length >= 2000) return;
      const res = d.Resources ? d : inherited;
      if (d.Kids) for (const k of this.arr(d.Kids)) walk(k, res, depth + 1);
      else out.push(d.Resources || !inherited?.Resources ? d : { ...d, Resources: inherited.Resources });
    };
    const roots = [...this.raw.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)];
    const root = roots.length ? this.dict({ t: 'ref', n: Number(roots[roots.length - 1][1]) }) : null;
    if (root?.Pages) walk(root.Pages, null, 0);
    if (!out.length) {
      for (const [, o] of [...this.objs].sort((a, b) => a[0] - b[0])) {
        if (o.v && typeof o.v === 'object' && o.v.t === 'dict' && nameOf(o.v.v.Type) === 'Page') out.push(o.v.v);
      }
    }
    return out;
  }

  text(): string {
    const parts: string[] = [];
    for (const page of this.pages()) {
      const c = this.deref(page.Contents);
      const streams = c && typeof c === 'object' && c.t === 'arr' ? c.v : page.Contents ? [page.Contents] : [];
      const body = Buffer.concat(streams.flatMap((s) => { const b = this.stream(this.obj(s)); return b ? [b, Buffer.from('\n')] : []; }));
      if (!body.length) continue;
      const t = this.interpret(body, this.dict(page.Resources), 0, new Set()).trim();
      if (t) parts.push(t);
    }
    return parts.join('\n\n');
  }
}

function ascii85(buf: Buffer): Buffer {
  const s = buf.toString('latin1').replace(/^\s*<~/, '').replace(/~>[\s\S]*$/, '').replace(/\s+/g, '');
  const out: number[] = [];
  let group: number[] = [];
  const flush = (n: number) => {
    let v = 0;
    for (let i = 0; i < 5; i++) v = v * 85 + (group[i] ?? 84);
    for (let i = 0; i < n; i++) out.push((v / 2 ** (24 - 8 * i)) & 255);
  };
  for (const ch of s) {
    if (ch === 'z' && !group.length) { out.push(0, 0, 0, 0); continue; }
    group.push(ch.charCodeAt(0) - 33);
    if (group.length === 5) { flush(4); group = []; }
  }
  if (group.length > 1) flush(group.length - 1);
  return Buffer.from(out);
}

/** Une las líneas cortadas por el ancho de la página y deja títulos y viñetas en su línea. */
/** Un título en MAYÚSCULAS («PERFIL PROFESIONAL», «EXPERIENCIA»): nunca se une a la línea anterior ni a la siguiente. */
const isCaps = (s: string) => { const l = s.replace(/[^\p{L}]/gu, ''); return l.length >= 4 && l === l.toUpperCase() && s.split(/\s+/).length <= 8 && !/[.!?]$/.test(s); };
const isMeta = (s: string) => /@|https?:|www\.|\s\|\s/.test(s);          // contacto y datos sueltos: no son un párrafo que continúa

export function tidyPdfText(text: string): string {
  const lines = text.replace(/\r/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f­]/g, '').split('\n').map((l) => l.replace(/[ \t ]+/g, ' ').trim());
  const out: string[] = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    if (!line) { if (prev !== undefined && prev !== '') out.push(''); continue; }
    const bullet = /^(?:[•◦▪●·–*]\s*|-\s+|\d+[.)]\s|[a-z][.)]\s)/.test(line);
    if (prev && !bullet && !isCaps(line) && !isCaps(prev) && !(isMeta(prev) && isMeta(line)) && !/[.!?:;]["”')\]]*$/.test(prev) && (/^[\p{Ll}(,;]/u.test(line) || (prev.length >= 60 && !isMeta(prev)))) {
      out[out.length - 1] = /\p{L}-$/u.test(prev) && /^\p{Ll}/u.test(line) ? prev.slice(0, -1) + line : prev + ' ' + line;
    } else out.push(line.replace(/^[•◦▪●·–*]\s*/, '- '));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Texto de un PDF. Lanza un error con un mensaje claro si está protegido, no es un PDF o no tiene texto (escaneado). */
export function pdfText(buf: Buffer): string {
  if (buf.length < 12 || !buf.toString('latin1', 0, 1024).includes('%PDF-')) throw new Error(T('That file does not look like a valid PDF.'));
  const pdf = new Pdf(buf);
  if (pdf.encrypted) throw new Error(T('This PDF is password-protected. Remove the protection, or copy its text and paste it here.'));
  const text = tidyPdfText(pdf.text());
  if (!/\p{L}{2}/u.test(text)) throw new Error(T('No readable text found in this PDF (it may be a scan or made of images). Copy its text and paste it here.'));
  return text;
}
