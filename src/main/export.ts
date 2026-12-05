// Exportar una reunión: Markdown, PDF, correo (borrador en tu programa de correo) y Notion.
import { BrowserWindow, dialog, net, shell } from 'electron';
import { writeFileSync } from 'node:fs';
import type { Meeting } from '../shared';
import { meetingHtml, meetingMarkdown, notionBlocks, notionPageId } from './report';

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

/** Abre un borrador de correo con el resumen, dirigido a los asistentes del calendario (si los hay). */
export async function exportEmail(m: Meeting) {
  const to = (m.attendees ?? []).map((a) => a.email).filter(Boolean).join(',');
  const subject = `Resumen: ${m.topic || m.title}`;
  // los enlaces mailto tienen un límite de longitud (~2000 caracteres en Windows): se envía el resumen sin transcripción
  let body = meetingMarkdown(m, false).replace(/\*\*/g, '');
  if (body.length > 1700) body = body.slice(0, 1700) + '\n\n[…] (resumen completo exportado desde Subtitle Copilot)';
  await shell.openExternal(`mailto:${encodeURIComponent(to).replace(/%2C/g, ',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
}

/** Crea una página de Notion (hija de la página indicada) con el resumen, la memoria y la transcripción. */
export async function exportNotion(m: Meeting, token: string, parent: string): Promise<string> {
  if (!token) throw new Error('Falta el token de Notion (Ajustes › Exportar).');
  const pageId = notionPageId(parent);
  if (!pageId) throw new Error('Falta la página de Notion donde guardar (pega su enlace en Ajustes › Exportar).');
  const headers = { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' };
  const call = async (url: string, method: string, body: unknown) => {
    const r = await net.fetch(url, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    const j = (await r.json().catch(() => ({}))) as { id?: string; url?: string; message?: string };
    if (!r.ok) {
      if (r.status === 401) throw new Error('Notion rechazó el token. Revísalo en Ajustes › Exportar.');
      if (r.status === 404) throw new Error('Notion no encuentra la página: compártela con tu integración (… › Conexiones › tu integración).');
      throw new Error(`Notion ${r.status}: ${j.message ?? ''}`);
    }
    return j;
  };
  const blocks = notionBlocks(m).slice(0, 900);
  // la API acepta como máximo 100 bloques por petición: la página se crea con los primeros y se completa por tandas
  const page = await call('https://api.notion.com/v1/pages', 'POST', {
    parent: { page_id: pageId },
    properties: { title: { title: [{ type: 'text', text: { content: `${m.topic || m.title} · ${new Date(m.startedAt).toLocaleDateString('es')}`.slice(0, 200) } }] } },
    children: blocks.slice(0, 100),
  });
  for (let i = 100; i < blocks.length; i += 100) {
    await call(`https://api.notion.com/v1/blocks/${page.id}/children`, 'PATCH', { children: blocks.slice(i, i + 100) });
  }
  return page.url ?? '';
}
