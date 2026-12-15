// Exportar una reunión: Markdown, PDF, correo (borrador en tu programa de correo) y Notion.
import { BrowserWindow, dialog, net, shell } from 'electron';
import { writeFileSync } from 'node:fs';
import type { Meeting } from '../shared';
import { meetingHtml, meetingMarkdown, notionBlocks, notionPageId } from './report';
import { locale, T } from '../i18n';
import { scrub } from './ai-core';

const safeName = (m: Meeting) =>
  `${(m.topic || m.title).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)} ${new Date(m.startedAt).toISOString().slice(0, 10)}`;

async function ask(win: BrowserWindow | null, m: Meeting, ext: 'md' | 'pdf') {
  const opts = { defaultPath: `${safeName(m)}.${ext}`, filters: [ext === 'md' ? { name: 'Markdown', extensions: ['md'] } : { name: 'PDF', extensions: ['pdf'] }] };
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  return r.canceled ? null : r.filePath ?? null;
}

export async function exportMarkdown(win: BrowserWindow | null, m: Meeting): Promise<string | null> {
  const file = await ask(win, m, 'md');
  if (!file) return null;
  writeFileSync(file, meetingMarkdown(m), 'utf8');
  return file;
}

/** PDF: se dibuja el documento en una ventana oculta SIN JavaScript ni acceso a nada, y se imprime a PDF. */
export async function exportPdf(win: BrowserWindow | null, m: Meeting): Promise<string | null> {
  const file = await ask(win, m, 'pdf');
  if (!file) return null;
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(meetingHtml(m)));
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } });
    writeFileSync(file, pdf);
    return file;
  } finally { w.destroy(); }
}

/** Guarda en PDF un documento ya montado (el informe de la entrevista simulada), con la misma ventana oculta sin JavaScript. */
export async function htmlToPdf(win: BrowserWindow | null, title: string, html: string): Promise<string | null> {
  const name = `${title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'report'} ${new Date().toISOString().slice(0, 10)}.pdf`;
  const opts = { defaultPath: name, filters: [{ name: 'PDF', extensions: ['pdf'] }] };
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  if (r.canceled || !r.filePath) return null;
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } });
    writeFileSync(r.filePath, pdf);
    return r.filePath;
  } finally { w.destroy(); }
}

/** Abre un borrador de correo con el resumen, dirigido a los asistentes del calendario (si los hay). */
export async function exportEmail(m: Meeting) {
  const to = (m.attendees ?? []).map((a) => a.email).filter(Boolean).join(',');
  const subject = T('Summary: {t}', { t: m.topic || m.title });
  // los enlaces mailto tienen un límite de longitud (~2000 caracteres en Windows): se envía el resumen sin transcripción
  let body = meetingMarkdown(m, false).replace(/\*\*/g, '');
  if (body.length > 1700) body = body.slice(0, 1700) + '\n\n[…] ' + T('(full summary exported from Subtitle Copilot)');
  await shell.openExternal(`mailto:${encodeURIComponent(to).replace(/%2C/g, ',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
}

/** Crea una página de Notion (hija de la página indicada) con el resumen, la memoria y la transcripción. */
export async function exportNotion(m: Meeting, token: string, parent: string): Promise<string> {
  if (!token) throw new Error(T('Notion token missing (Settings › Export to Notion).'));
  const pageId = notionPageId(parent);
  if (!pageId) throw new Error(T('The Notion page to save to is missing (paste its link in Settings › Export to Notion).'));
  const headers = { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' };
  const call = async (url: string, method: string, body: unknown) => {
    const r = await net.fetch(url, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const j = (await r.json().catch(() => ({}))) as { id?: string; url?: string; message?: string };
    if (!r.ok) {
      if (r.status === 401) throw new Error(T('Notion rejected the token. Check it in Settings › Export to Notion.'));
      if (r.status === 404) throw new Error(T("Notion can't find the page: share it with your integration (… › Connections › your integration)."));
      throw new Error(scrub(`Notion ${r.status}: ${j.message ?? ''}`, [token]));
    }
    return j;
  };
  const blocks = notionBlocks(m).slice(0, 900);
  // la API acepta como máximo 100 bloques por petición: la página se crea con los primeros y se completa por tandas
  const page = await call('https://api.notion.com/v1/pages', 'POST', {
    parent: { page_id: pageId },
    properties: { title: { title: [{ type: 'text', text: { content: `${m.topic || m.title} · ${new Date(m.startedAt).toLocaleDateString(locale())}`.slice(0, 200) } }] } },
    children: blocks.slice(0, 100),
  });
  for (let i = 100; i < blocks.length; i += 100) {
    await call(`https://api.notion.com/v1/blocks/${page.id}/children`, 'PATCH', { children: blocks.slice(i, i + 100) });
  }
  return page.url ?? '';
}
