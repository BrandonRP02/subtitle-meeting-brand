// Documento de una reunión (Markdown, HTML para PDF y bloques de Notion). Sin dependencias de Electron.
import type { Meeting } from '../shared';
import { speakerName } from './text';
import { locale, T } from '../i18n';

const fmtTime = (ms: number) => new Date(ms).toISOString().substring(11, 19).replace(/^00:/, '');
const fmtDate = (ms: number) => new Date(ms).toLocaleString(locale(), { dateStyle: 'full', timeStyle: 'short' });

/** Participantes de la reunión: tú, los identificados por voz (con su nombre si se lo diste) y los del calendario. */
export function participants(m: Meeting): string[] {
  const ids = [...new Set(m.segments.filter((s) => s.source === 'other' && s.speaker).map((s) => s.speaker!))].sort((a, b) => a - b);
  const voices = ids.map((id) => speakerName({ source: 'other', speaker: id }, m.speakers));
  const cal = (m.attendees ?? []).map((a) => a.name);
  return [...new Set([T('Me'), ...voices, ...cal])];
}

export function meetingMarkdown(m: Meeting, withTranscript = true): string {
  const dur = m.endedAt ? Math.round((m.endedAt - m.startedAt) / 60000) : 0;
  const out: string[] = [`# ${m.topic || m.title}`, '', `- **${T('Date')}:** ${fmtDate(m.startedAt)}${dur ? ` · ${dur} min` : ''}`];
  const p = participants(m);
  if (p.length > 1) out.push(`- **${T('Participants')}:** ${p.join(', ')}`);
  if (m.event && m.event !== m.topic) out.push(`- **${T('Calendar event')}:** ${m.event}`);
  out.push('');
  if (m.summary) out.push(m.summary.trim(), '');
  const f = m.followup;
  if (f && (f.nextCall.length || f.pending.length || f.lessons.length)) {
    out.push(`## ${T('Memory for the next call')}`, '');
    if (f.nextCall.length) out.push(`**${T('Prepare / follow up')}**`, ...f.nextCall.map((x) => `- ${x}`), '');
    if (f.pending.length) out.push(`**${T('Pending')}**`, ...f.pending.map((x) => `- ${x}`), '');
    if (f.lessons.length) out.push(`**${T('To improve')}**`, ...f.lessons.map((x) => `- ${x}`), '');
  }
  if (withTranscript && m.segments.length) {
    out.push(`## ${T('Transcript')}`, '');
    for (const s of m.segments) out.push(`**[${fmtTime(s.t)}] ${speakerName(s, m.speakers)}:** ${s.text}${s.tr ? `  \n_${s.tr}_` : ''}`, '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** HTML imprimible (tema claro) a partir del Markdown: títulos, viñetas, negrita y cursiva. */
export function meetingHtml(m: Meeting): string {
  const body: string[] = [];
  let list = false;
  for (const raw of meetingMarkdown(m).split('\n')) {
    const line = esc(raw).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\s)_(.+?)_(?=\s|$)/g, '$1<i>$2</i>');
    const li = line.match(/^\s*-\s+(.*)/);
    if (li) { if (!list) { body.push('<ul>'); list = true; } body.push(`<li>${li[1]}</li>`); continue; }
    if (list) { body.push('</ul>'); list = false; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) body.push(`<h${h[1].length}>${h[2]}</h${h[1].length}>`);
    else if (line.trim()) body.push(`<p>${line.replace(/ {2}$/, '')}</p>`);
  }
  if (list) body.push('</ul>');
  return `<!doctype html><html lang="${locale()}"><head><meta charset="utf-8"><title>${esc(m.topic || m.title)}</title><style>
body{font:11pt/1.5 "Segoe UI",system-ui,sans-serif;color:#1d2433;margin:0}
h1{font-size:20pt;margin:0 0 6px;color:#0b4a6f}h2{font-size:13.5pt;margin:18px 0 6px;color:#0b4a6f;border-bottom:1px solid #d6e4ee;padding-bottom:3px}
h3{font-size:12pt;margin:14px 0 4px}ul{margin:4px 0 8px;padding-left:20px}li{margin:2px 0}p{margin:4px 0}i{color:#55627a}
</style></head><body>${body.join('\n')}</body></html>`;
}

// ---------- Notion ----------
type RichText = { type: 'text'; text: { content: string }; annotations?: { bold?: boolean; italic?: boolean } }[];
export type NotionBlock = Record<string, unknown>;

/** Texto con **negrita** → rich_text de Notion (trozos de máx. 2000 caracteres, el límite de la API). */
function rich(s: string): RichText {
  const out: RichText = [];
  for (const [i, part] of s.split(/\*\*(.+?)\*\*/g).entries()) {
    for (let k = 0; k < part.length; k += 2000) {
      const content = part.slice(k, k + 2000);
      if (content) out.push({ type: 'text', text: { content }, ...(i % 2 ? { annotations: { bold: true } } : {}) });
    }
  }
  return out.length ? out : [{ type: 'text', text: { content: '' } }];
}

/** Markdown de la reunión → bloques de Notion (sin el título, que va como título de la página). */
export function notionBlocks(m: Meeting, withTranscript = true): NotionBlock[] {
  const blocks: NotionBlock[] = [];
  for (const line of meetingMarkdown(m, withTranscript).split('\n').slice(1)) {
    const t = line.replace(/ {2}$/, '').replace(/(^|\s)_(.+?)_(?=\s|$)/g, '$1$2');
    if (!t.trim()) continue;
    const h = t.match(/^(#{1,3})\s+(.*)/);
    const li = t.match(/^\s*-\s+(.*)/);
    if (h) { const k = `heading_${Math.min(3, h[1].length + 1)}`; blocks.push({ object: 'block', type: k, [k]: { rich_text: rich(h[2]) } }); }
    else if (li) blocks.push({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: rich(li[1]) } });
    else blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: rich(t) } });
  }
  return blocks;
}

/** Id de una página de Notion a partir de su enlace o del id pegado tal cual. */
export function notionPageId(input: string): string | null {
  const m = input.replace(/-/g, '').match(/([0-9a-f]{32})(?:\?|#|$)/i) ?? input.replace(/-/g, '').match(/([0-9a-f]{32})/i);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
