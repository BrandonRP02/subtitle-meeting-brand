// Proveedores de IA para sugerencias y resúmenes:
//   · Google Gemini por API (por defecto): no usa la GPU del PC.
//   · Ollama local: sin internet ni cuotas; también hace de respaldo si Gemini falla.
import { net } from 'electron';
import type { Settings } from '../shared';
import { getGeminiKey } from './store';
import type { Redactor } from './privacy';
import { addTokens, recordGemini } from './usage';
import { T } from '../i18n';

// Las peticiones a Google salen por la pila de red de Chromium (net.fetch): mantiene la conexión abierta mucho más tiempo
// que la de Node (que la cierra a los ~4 s), así cada sugerencia no vuelve a pagar la negociación TLS (~150-300 ms).
const gfetch = (url: string, init: RequestInit) => net.fetch(url, init);

export interface Msg { role: 'user' | 'assistant'; content: string }
export interface GenReq {
  /** suggest: sugerencias (rápido) · summary: resumen final · brief: ficha de la reunión en segundo plano ·
   *  ask: preguntas sobre tus reuniones · translate: traducción en vivo */
  kind: 'suggest' | 'summary' | 'brief' | 'ask' | 'translate';
  system: string;
  messages: Msg[];
  maxTokens: number;
  /** Esquema JSON de la respuesta (salida estructurada). */
  jsonSchema?: object;
  /** Permite a Gemini buscar en Google (para identificar productos, nombres propios, jerga). */
  search?: boolean;
  /** false = si Gemini falla, NO usar la IA local (tareas de fondo que no merecen cargar la GPU). */
  fallback?: boolean;
}

export class AiError extends Error {
  constructor(msg: string, public status = 0, public retryAfterMs = 0, public fallbackOk = true) { super(msg); }
}

/** Avisos para la interfaz (p. ej. "se está usando la IA local"). Lo conecta main.ts. */
let notice: (m: string) => void = () => {};
export const onAiNotice = (fn: (m: string) => void) => { notice = fn; };
/** true si en esta reunión se llegó a usar Ollama (para liberarlo al terminar). */
export let usedOllama = false;
export const resetUsage = () => { usedOllama = false; };

/** Ocultación de datos sensibles antes de enviar texto a Google (lo configura main.ts según los ajustes). */
let redactor: Redactor | null = null;
export const setRedactor = (r: Redactor | null) => { redactor = r; };

// =====================================================================
// Ollama (local)
// =====================================================================
export async function ollamaModels(s: Settings): Promise<string[] | null> {
  try {
    const r = await fetch(`${s.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(1500) });
    return ((await r.json()) as { models: { name: string }[] }).models.map((m) => m.name);
  } catch { return null; }
}
const ollamaHasModel = async (s: Settings) => !!(await ollamaModels(s))?.some((m) => m === s.llmModel || m.startsWith(s.llmModel + ':'));

/** Contexto de las sugerencias: el mismo en warmup y en cada petición, o Ollama recargaría el modelo. */
const SUGGEST_CTX = 2048;

async function* ollama(s: Settings, req: GenReq, signal?: AbortSignal) {
  usedOllama = true;
  const messages = [{ role: 'system', content: req.system }, ...req.messages];
  const options = req.kind === 'summary' || req.kind === 'ask'
    ? { num_ctx: 8192, num_predict: req.maxTokens, temperature: 0.3 }
    : { num_ctx: SUGGEST_CTX, num_predict: req.maxTokens, temperature: 0.4, top_p: 0.9, repeat_penalty: 1.1 };
  const r = await fetch(`${s.ollamaUrl}/api/chat`, {
    method: 'POST', signal,
    body: JSON.stringify({ model: s.llmModel, messages, stream: true, think: false, keep_alive: '10m', options, ...(req.jsonSchema ? { format: req.jsonSchema } : {}) }),
  });
  if (!r.ok || !r.body) throw new AiError(`IA local (Ollama) ${r.status}: ${await r.text().catch(() => '')}`, r.status, 0, false);
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const j = JSON.parse(line);
      if (j.message?.content) yield j.message.content as string;
    }
  }
}

/** Precarga en curso: liberar la VRAM antes de que termine dejaría el modelo cargado igualmente. */
let warming: Promise<void> = Promise.resolve();

/** Libera el modelo local de la VRAM (esperando a que termine una precarga en curso). */
export async function unloadOllama(s: Settings) {
  await warming.catch(() => {});
  try { await fetch(`${s.ollamaUrl}/api/generate`, { method: 'POST', body: JSON.stringify({ model: s.llmModel, keep_alive: 0 }), signal: AbortSignal.timeout(4000) }); }
  catch { /* ignorar */ }
}

/** Carga el modelo local en VRAM de antemano para que la primera sugerencia sea instantánea. */
export function warmupOllama(s: Settings): Promise<void> {
  usedOllama = true; // queda cargado en VRAM: hay que liberarlo al terminar
  warming = (async () => {
    try {
      await fetch(`${s.ollamaUrl}/api/chat`, {
        method: 'POST',
        body: JSON.stringify({ model: s.llmModel, messages: [{ role: 'user', content: 'hola' }], stream: false, think: false, keep_alive: '10m', options: { num_predict: 1, num_ctx: SUGGEST_CTX } }),
      });
    } catch { /* ignorar */ }
  })();
  return warming;
}

// =====================================================================
// Google Gemini (API)
// =====================================================================
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
// Compatibilidad aprendida en tiempo de ejecución (la API ha cambiado nombres de campos entre versiones de modelo)
const compat: Record<string, { schemaField: 'responseJsonSchema' | 'responseSchema'; thinking: boolean; search: boolean }> = {};
let blockedUntil = 0;   // tras un 429 (cuota agotada) no se insiste hasta que pase el tiempo indicado
let lastSuggest = 0;    // las sugerencias se espacian entre sí (límite por minuto del plan gratuito)

/** Esquema en el formato antiguo (responseSchema, tipos en mayúsculas), por si el modelo no acepta responseJsonSchema. */
function legacySchema(x: any): any {
  if (Array.isArray(x)) return x.map(legacySchema);
  if (!x || typeof x !== 'object') return x;
  const o: any = {};
  for (const [k, v] of Object.entries(x)) o[k] = k === 'type' && typeof v === 'string' ? v.toUpperCase() : legacySchema(v);
  return o;
}

function geminiError(status: number, body: string): AiError {
  let msg = '', retry = 0;
  try {
    const e = JSON.parse(body).error;
    msg = e?.message ?? '';
    const d = (e?.details ?? []).find((x: any) => x.retryDelay);
    if (d) retry = parseFloat(d.retryDelay) * 1000;
  } catch { msg = body.slice(0, 200); }
  if (status === 429) return new AiError(retry ? T('Gemini free-tier limit reached (available again in ~{s} s).', { s: Math.ceil(retry / 1000) }) : T('Gemini free-tier limit reached.'), 429, retry || 60000);
  if (status === 400 && /api key/i.test(msg)) return new AiError(T('The Gemini API key is not valid. Check it in Settings.'), 400, 0, true);
  if (status === 403) return new AiError(T('Gemini rejected the request (permission): {msg}', { msg }), 403);
  if (status === 404) return new AiError(T('The Gemini model does not exist or is not available for your key: {msg}', { msg }), 404);
  if (status >= 500) return new AiError(T('Gemini is not available right now ({status}).', { status }), status, 5000);
  return new AiError(`Gemini ${status}: ${msg}`, status);
}

async function* gemini(s: Settings, key: string, req: GenReq, signal?: AbortSignal): AsyncGenerator<string> {
  const model = s.geminiModel;
  const c = (compat[model] ??= { schemaField: 'responseJsonSchema', thinking: true, search: true });
  const generationConfig: Record<string, unknown> = { maxOutputTokens: req.maxTokens };
  // Las sugerencias necesitan rapidez: razonamiento mínimo. El resumen puede pensar un poco más.
  if (c.thinking) generationConfig.thinkingConfig = { thinkingLevel: req.kind === 'suggest' || req.kind === 'translate' ? 'MINIMAL' : 'LOW' };
  if (req.jsonSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig[c.schemaField] = c.schemaField === 'responseSchema' ? legacySchema(req.jsonSchema) : req.jsonSchema;
  }
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    generationConfig,
    ...(req.search && c.search ? { tools: [{ googleSearch: {} }] } : {}),
  };
  if (req.kind === 'suggest') lastSuggest = Date.now();
  const r = await gfetch(`${GEMINI}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  });
  if (!r.ok || !r.body) {
    const t = await r.text().catch(() => '');
    // Ajustes automáticos de compatibilidad con el modelo elegido (un solo reintento por cada uno)
    if (r.status === 400 && req.jsonSchema && c.schemaField === 'responseJsonSchema' && /response_?json_?schema/i.test(t)) { c.schemaField = 'responseSchema'; yield* gemini(s, key, req, signal); return; }
    if (r.status === 400 && c.thinking && /thinking/i.test(t)) { c.thinking = false; yield* gemini(s, key, req, signal); return; }
    if (r.status === 400 && req.search && c.search && /tool|search|grounding/i.test(t)) { c.search = false; yield* gemini(s, key, req, signal); return; }
    // La búsqueda en Google tiene cuota propia (en el plan gratuito suele ser 0): sin ella se sigue igual, y no se
    // vuelve a intentar en 30 min para no gastar peticiones.
    if (r.status === 429 && req.search && c.search) {
      c.search = false;
      setTimeout(() => { c.search = true; }, 30 * 60000);
      yield* gemini(s, key, req, signal);
      return;
    }
    throw geminiError(r.status, t);
  }
  recordGemini();
  let tokens = 0;
  // Respuesta en streaming (Server-Sent Events): líneas "data: {json}"
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const j = JSON.parse(line.slice(5));
      if (j.promptFeedback?.blockReason) throw new AiError(T('Gemini blocked the request ({reason}).', { reason: j.promptFeedback.blockReason }), 400);
      if (j.usageMetadata?.totalTokenCount) tokens = j.usageMetadata.totalTokenCount; // acumulado: vale el último
      const parts: { text?: string; thought?: boolean }[] = j.candidates?.[0]?.content?.parts ?? [];
      const text = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('');
      if (text) yield text;
    }
  }
  addTokens(tokens);
}

/** Comprueba la clave y el modelo de Gemini sin gastar cuota de generación (consulta la ficha del modelo). */
export async function checkGemini(s: Settings): Promise<{ ok: boolean; detail: string }> {
  const key = getGeminiKey();
  if (!key) return { ok: false, detail: T('API key missing') };
  try {
    const r = await gfetch(`${GEMINI}/models/${encodeURIComponent(s.geminiModel)}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(5000) });
    if (r.ok) return { ok: true, detail: '' };
    const e = geminiError(r.status, await r.text().catch(() => ''));
    return { ok: false, detail: r.status === 404 ? T('Model not available') : r.status === 400 || r.status === 403 ? T('Invalid key') : e.message };
  } catch { return { ok: false, detail: T('No connection') }; }
}

/** Abre (o mantiene viva) la conexión con Google sin gastar cuota de generación: así la primera sugerencia de la
 *  reunión no paga la conexión. Se llama al empezar y cada ~50 s durante la reunión. */
export async function warmGemini(s: Settings) {
  const key = getGeminiKey();
  if (!key || s.llmProvider !== 'gemini') return;
  try { await (await gfetch(`${GEMINI}/models/${encodeURIComponent(s.geminiModel)}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(5000) })).arrayBuffer(); }
  catch { /* sin conexión: ya se avisará al pedir sugerencias */ }
}

// =====================================================================
// Punto de entrada único
// =====================================================================
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')); }, { once: true });
});

/** Ejecuta un proveedor con límite de tiempo: una conexión que se queda colgada no puede dejar "Pensando…" para siempre.
 *  El límite se cuenta hasta el PRIMER texto (si ya está escribiendo, se le deja terminar hasta 3× ese tiempo). */
async function* withTimeout(
  fn: (s: Settings, req: GenReq, signal?: AbortSignal) => AsyncGenerator<string>,
  s: Settings, req: GenReq, signal: AbortSignal | undefined, ms: number, who: string,
): AsyncGenerator<string> {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  let timedOut = false;
  let timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
  try {
    let first = true;
    for await (const t of fn(s, req, ctl.signal)) {
      if (first) { first = false; clearTimeout(timer); timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms * 3); }
      yield t;
    }
  } catch (e) {
    if (timedOut && !signal?.aborted) throw new AiError(T('{who} took too long to respond.', { who }), 408, 3000);
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Genera texto en streaming con el proveedor configurado. Si Gemini falla antes de responder (sin clave, cuota agotada,
 *  sin internet…) y el respaldo está activado, usa la IA local de forma transparente. */
export async function* generate(s: Settings, req: GenReq, signal?: AbortSignal): AsyncGenerator<string> {
  if (s.llmProvider !== 'gemini') { yield* withTimeout(ollama, s, req, signal, req.kind === 'summary' ? 180000 : 30000, T('The local AI')); return; }

  const fallback = async (why: string) => {
    if (req.fallback === false || !s.localFallback || !(await ollamaHasModel(s))) return false;
    notice(T('{why} Using the local AI in the meantime.', { why }));
    return true;
  };
  const local = () => withTimeout(ollama, s, req, signal, req.kind === 'summary' || req.kind === 'ask' ? 180000 : 30000, T('The local AI'));
  const LIMIT = { summary: 60000, ask: 30000, brief: 25000, suggest: 8000, translate: 8000 } as const;
  // Privacidad: a Google se envía el texto con los datos sensibles sustituidos por marcadores; aquí se restauran
  const red = redactor;
  const sent: GenReq = red ? { ...req, system: red.redact(req.system), messages: req.messages.map((m) => ({ ...m, content: red.redact(m.content) })) } : req;
  async function* remote(key: string): AsyncGenerator<string> {
    const back = red?.streamRestorer();
    for await (const t of withTimeout((ss, rr, sg) => gemini(ss, key, rr, sg), s, sent, signal, LIMIT[req.kind], 'Gemini')) {
      const out = back ? back.push(t) : t;
      if (out) yield out;
    }
    const rest = back?.flush();
    if (rest) yield rest;
  }

  const key = getGeminiKey();
  if (!key) {
    if (await fallback(T('Gemini API key missing (Settings or .env file).'))) { yield* local(); return; }
    throw new AiError(T('Gemini API key missing. Add it in Settings or in the .env file.'));
  }
  if (Date.now() < blockedUntil) {
    if (await fallback(T('Gemini free-tier limit reached (back in ~{s} s).', { s: Math.ceil((blockedUntil - Date.now()) / 1000) }))) { yield* local(); return; }
    throw new AiError(T('Gemini free-tier limit reached. Available again in ~{s} s.', { s: Math.ceil((blockedUntil - Date.now()) / 1000) }), 429);
  }
  // Plan gratuito: separa un poco las peticiones de sugerencias para no agotar el límite por minuto
  if (req.kind === 'suggest') { const wait = 1500 - (Date.now() - lastSuggest); if (wait > 0) await sleep(wait, signal); }

  let produced = false;
  try {
    for await (const t of remote(key)) { produced = true; yield t; }
  } catch (e) {
    if (signal?.aborted || (e as Error).name === 'AbortError') throw e;
    const err = e instanceof AiError ? e : new AiError(T('Could not connect to Gemini (no internet?).'), 0, 5000);
    if (err.status === 429 && !req.search) blockedUntil = Date.now() + err.retryAfterMs;
    // Solo se pasa a la IA local si Gemini no llegó a escribir nada (si no, se duplicaría el texto)
    if (!produced && err.fallbackOk && req.fallback !== false && (await fallback(err.message))) { yield* local(); return; }
    throw err;
  }
}
