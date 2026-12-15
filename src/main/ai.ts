// Proveedores de IA para sugerencias, traducción y resúmenes. Todos funcionan por API con tu propia clave: el audio se
// transcribe siempre en tu PC y solo el TEXTO de la reunión (con los datos sensibles ocultos) llega al proveedor elegido.
//   · Google Gemini (API propia, con búsqueda en Google opcional)
//   · Anthropic Claude (API Messages)
//   · OpenAI y los que hablan su mismo idioma: Groq, OpenRouter, Mistral, DeepSeek, xAI, Together y Cerebras
import { net } from 'electron';
import { providerInfo, type ProviderInfo, type Settings } from '../shared';
import { getApiKey } from './store';
import type { Redactor } from './privacy';
import { addTokens, recordRequest } from './usage';
import { T } from '../i18n';
import {
  AiError, ThinkStripper, JsonOnly, apiError, claudeBody, fixClaudeCompat, fixOaCompat, newOaCompat, openaiBody, scrub, sseJson, suggestModel,
  type ClaudeCompat, type GenReq, type OaCompat,
} from './ai-core';

export { AiError, suggestModel };
export type { GenReq, Msg } from './ai-core';

// Las peticiones salen por la pila de red de Chromium (net.fetch): mantiene la conexión abierta mucho más tiempo
// que la de Node (que la cierra a los ~4 s), así cada sugerencia no vuelve a pagar la negociación TLS (~150-300 ms).
const gfetch = (url: string, init: RequestInit) => net.fetch(url, init);

/** Ocultación de datos sensibles antes de enviar texto al proveedor (lo configura main.ts según los ajustes). */
let redactor: Redactor | null = null;
export const setRedactor = (r: Redactor | null) => { redactor = r; };

const blockedUntil = new Map<string, number>(); // tras un 429 (cuota agotada) no se insiste hasta que pase el tiempo indicado
let lastSuggest = 0;                            // las sugerencias se espacian entre sí (límites por minuto de los planes gratuitos)

const modelOf = (s: Settings, p: ProviderInfo) => (s.llmModel || '').trim() || p.model;

// =====================================================================
// Cabeceras de cada proveedor
// =====================================================================
const headers = (p: ProviderInfo, key: string): Record<string, string> => {
  if (p.kind === 'gemini') return { 'x-goog-api-key': key };
  if (p.kind === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  return { authorization: `Bearer ${key}`, ...(p.id === 'openrouter' ? { 'x-title': 'Subtitle Copilot' } : {}) };
};

// =====================================================================
// Google Gemini
// =====================================================================
// Compatibilidad aprendida en tiempo de ejecución (la API ha cambiado nombres de campos entre versiones de modelo)
const geminiCompat: Record<string, { schemaField: 'responseJsonSchema' | 'responseSchema'; thinking: boolean; search: boolean }> = {};

/** Esquema en el formato antiguo (responseSchema, tipos en mayúsculas), por si el modelo no acepta responseJsonSchema. */
function legacySchema(x: any): any {
  if (Array.isArray(x)) return x.map(legacySchema);
  if (!x || typeof x !== 'object') return x;
  const o: any = {};
  for (const [k, v] of Object.entries(x)) o[k] = k === 'type' && typeof v === 'string' ? v.toUpperCase() : legacySchema(v);
  return o;
}

async function* gemini(p: ProviderInfo, key: string, model: string, req: GenReq, signal?: AbortSignal): AsyncGenerator<string> {
  const c = (geminiCompat[model] ??= { schemaField: 'responseJsonSchema', thinking: true, search: true });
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
  const r = await gfetch(`${p.base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...headers(p, key) },
    body: JSON.stringify(body),
  });
  if (!r.ok || !r.body) {
    const t = await r.text().catch(() => '');
    // Ajustes automáticos de compatibilidad con el modelo elegido (un solo reintento por cada uno)
    if (r.status === 400 && req.jsonSchema && c.schemaField === 'responseJsonSchema' && /response_?json_?schema/i.test(t)) { c.schemaField = 'responseSchema'; yield* gemini(p, key, model, req, signal); return; }
    if (r.status === 400 && c.thinking && /thinking/i.test(t)) { c.thinking = false; yield* gemini(p, key, model, req, signal); return; }
    if (r.status === 400 && req.search && c.search && /tool|search|grounding/i.test(t)) { c.search = false; yield* gemini(p, key, model, req, signal); return; }
    // La búsqueda en Google tiene cuota propia (en el plan gratuito suele ser 0): sin ella se sigue igual, y no se
    // vuelve a intentar en 30 min para no gastar peticiones.
    if (r.status === 429 && req.search && c.search) {
      c.search = false;
      setTimeout(() => { c.search = true; }, 30 * 60000);
      yield* gemini(p, key, model, req, signal);
      return;
    }
    throw apiError(p, r.status, t, r.headers.get('retry-after'), [key]);
  }
  recordRequest();
  let tokens = 0;
  for await (const j of sseJson(r.body as unknown as AsyncIterable<Uint8Array>)) {
    if (j.promptFeedback?.blockReason) throw new AiError(T('{name} blocked the request ({reason}).', { name: p.name, reason: j.promptFeedback.blockReason }), 400);
    if (j.usageMetadata?.totalTokenCount) tokens = j.usageMetadata.totalTokenCount; // acumulado: vale el último
    const parts: { text?: string; thought?: boolean }[] = j.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((x) => !x.thought && x.text).map((x) => x.text).join('');
    if (text) yield text;
  }
  addTokens(tokens);
}

// =====================================================================
// Anthropic Claude (API Messages)
// =====================================================================
const claudeCompat: Record<string, ClaudeCompat> = {};

async function* claude(p: ProviderInfo, key: string, model: string, req: GenReq, signal?: AbortSignal): AsyncGenerator<string> {
  const c = (claudeCompat[model] ??= { tune: true });
  for (let attempt = 0; ; attempt++) {
    const r = await gfetch(`${p.base}/messages`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', ...headers(p, key) },
      body: JSON.stringify(claudeBody(model, req, c)),
    });
    if (r.ok && r.body) {
      recordRequest();
      let tokens = 0;
      for await (const j of sseJson(r.body as unknown as AsyncIterable<Uint8Array>)) {
        if (j.type === 'message_start') tokens = (j.message?.usage?.input_tokens ?? 0) + (j.message?.usage?.output_tokens ?? 0);
        else if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta' && j.delta.text) yield j.delta.text as string;
        else if (j.type === 'message_delta') {
          if (j.usage?.output_tokens) tokens += j.usage.output_tokens;
          if (j.delta?.stop_reason === 'refusal') throw new AiError(T('{name} declined this request.', { name: p.name }), 400);
        } else if (j.type === 'error') {
          const kind = String(j.error?.type ?? '');
          throw kind === 'overloaded_error' ? new AiError(T('{name} is not available right now ({status}).', { name: p.name, status: 529 }), 529, 5000)
            : kind === 'rate_limit_error' ? new AiError(T('{name}: rate limit or quota reached.', { name: p.name }), 429, 60000)
            : new AiError(scrub(`${p.name}: ${String(j.error?.message ?? kind)}`, [key]), 500);
        }
      }
      addTokens(tokens);
      return;
    }
    const t = await r.text().catch(() => '');
    if (attempt < 2 && fixClaudeCompat(c, r.status, t)) continue;
    throw apiError(p, r.status, t, r.headers.get('retry-after'), [key]);
  }
}

// =====================================================================
// OpenAI y compatibles (chat/completions)
// =====================================================================
const openaiCompat: Record<string, OaCompat> = {};

async function* openai(p: ProviderInfo, key: string, model: string, req: GenReq, signal?: AbortSignal): AsyncGenerator<string> {
  const c = (openaiCompat[`${p.id}:${model}`] ??= newOaCompat(p));
  for (let attempt = 0; ; attempt++) {
    const r = await gfetch(`${p.base}/chat/completions`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', ...headers(p, key) },
      body: JSON.stringify(openaiBody(p, model, req, c)),
    });
    if (r.ok && r.body) {
      recordRequest();
      const think = new ThinkStripper();
      let tokens = 0;
      for await (const j of sseJson(r.body as unknown as AsyncIterable<Uint8Array>)) {
        if (j.error) throw new AiError(scrub(`${p.name}: ${String(j.error?.message ?? j.error)}`, [key]), Number(j.error?.code) || 500);
        if (j.usage?.total_tokens) tokens = j.usage.total_tokens;
        const ch = j.choices?.[0];
        const text = typeof ch?.delta?.content === 'string' ? ch.delta.content : '';
        const out = text ? think.push(text) : '';
        if (out) yield out;
        if (ch?.finish_reason === 'content_filter') throw new AiError(T('{name} blocked the request ({reason}).', { name: p.name, reason: 'content_filter' }), 400);
      }
      const rest = think.flush();
      if (rest) yield rest;
      addTokens(tokens);
      return;
    }
    const t = await r.text().catch(() => '');
    if (attempt < 4 && fixOaCompat(c, r.status, t)) continue;
    throw apiError(p, r.status, t, r.headers.get('retry-after'), [key]);
  }
}

// =====================================================================
// Comprobar la clave y listar los modelos (no gastan cuota de generación)
// =====================================================================
export interface Probe { ok: boolean; detail: string; models: string[] }

/** Pregunta al proveedor qué modelos ofrece tu cuenta: sirve a la vez para comprobar que la clave vale. */
export async function probeProvider(p: ProviderInfo, key: string): Promise<Probe> {
  if (!key) return { ok: false, detail: T('API key missing'), models: [] };
  const path = p.kind === 'gemini' ? '/models?pageSize=1000' : p.kind === 'anthropic' ? '/models?limit=1000' : p.check ?? '/models';
  try {
    const r = await gfetch(`${p.base}${path}`, { headers: headers(p, key), signal: AbortSignal.timeout(8000) });
    const text = await r.text().catch(() => '');
    if (!r.ok) {
      const bad = r.status === 400 || r.status === 401 || r.status === 403;
      return { ok: false, detail: bad ? T('Invalid key') : apiError(p, r.status, text, null, [key]).message, models: [] };
    }
    let j: any = {};
    try { j = JSON.parse(text); } catch { /* la respuesta no es JSON: la clave vale, pero no hay lista */ }
    const rows: any[] = Array.isArray(j) ? j : Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : [];
    const ids = rows
      .filter((m) => p.kind !== 'gemini' || !Array.isArray(m?.supportedGenerationMethods) || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m?.id ?? m?.name ?? '').replace(/^models\//, ''))
      .filter(Boolean);
    return { ok: true, detail: '', models: [...new Set(ids)].sort().slice(0, 600) };
  } catch { return { ok: false, detail: T('No connection'), models: [] }; }
}

/** Comprueba la clave guardada del proveedor y, si el modelo no está en la lista de tu cuenta, lo dice. */
export async function checkProvider(s: Settings): Promise<{ ok: boolean; detail: string }> {
  const p = providerInfo(s.llmProvider);
  const r = await probeProvider(p, getApiKey(p.id));
  if (!r.ok) return { ok: false, detail: r.detail };
  const model = modelOf(s, p);
  if (r.models.length && !r.models.includes(model)) return { ok: false, detail: T('Model not available') };
  return { ok: true, detail: '' };
}

/** Mantiene viva la conexión con el proveedor sin gastar cuota: así la primera sugerencia de la reunión no paga la
 *  conexión. Se llama al empezar y cada ~50 s durante la reunión. */
export async function warmProvider(s: Settings) {
  const p = providerInfo(s.llmProvider);
  const key = getApiKey(p.id);
  if (!key) return;
  const path = p.kind === 'gemini' ? `/models/${encodeURIComponent(modelOf(s, p))}` : p.kind === 'anthropic' ? '/models?limit=1' : p.check ?? '/models';
  try { await (await gfetch(`${p.base}${path}`, { headers: headers(p, key), signal: AbortSignal.timeout(5000) })).arrayBuffer(); }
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
async function* withTimeout(fn: (signal: AbortSignal) => AsyncGenerator<string>, signal: AbortSignal | undefined, ms: number, who: string): AsyncGenerator<string> {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  let timedOut = false;
  let timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
  try {
    let first = true;
    for await (const t of fn(ctl.signal)) {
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

const LIMIT = { summary: 60000, ask: 30000, brief: 25000, suggest: 8000, translate: 8000, tutor: 30000 } as const;

/** Genera texto en streaming con el proveedor y el modelo de los ajustes. */
export async function* generate(s: Settings, req: GenReq, signal?: AbortSignal): AsyncGenerator<string> {
  const p = providerInfo(s.llmProvider);
  const key = getApiKey(p.id);
  if (!key) throw new AiError(T('{name} API key missing. Add it in Settings or in the .env file.', { name: p.name }));
  const wait = (blockedUntil.get(p.id) ?? 0) - Date.now();
  if (wait > 0) throw new AiError(T('{name}: rate limit or quota reached. Available again in ~{s} s.', { name: p.name, s: Math.ceil(wait / 1000) }), 429);
  // Plan gratuito: separa un poco las peticiones de sugerencias para no agotar el límite por minuto
  if (req.kind === 'suggest') { const gap = 1500 - (Date.now() - lastSuggest); if (gap > 0) await sleep(gap, signal); lastSuggest = Date.now(); }

  // Privacidad: al proveedor se envía el texto con los datos sensibles sustituidos por marcadores; aquí se restauran
  const red = redactor;
  const sent: GenReq = red ? { ...req, system: red.redact(req.system), messages: req.messages.map((m) => ({ ...m, content: red.redact(m.content) })) } : req;
  const model = modelOf(s, p);
  const run = p.kind === 'gemini' ? gemini : p.kind === 'anthropic' ? claude : openai;
  // Los que no tienen «salida estructurada» propia a veces envuelven el JSON en ```json … ```: se deja solo el objeto
  const onlyJson = sent.jsonSchema && (sent.jsonSchema as { type?: string }).type === 'object' && p.kind !== 'gemini' ? new JsonOnly() : null;

  async function* remote(): AsyncGenerator<string> {
    const back = red?.streamRestorer();
    for await (const t0 of withTimeout((sg) => run(p, key, model, sent, sg), signal, LIMIT[req.kind], p.name)) {
      const t = onlyJson ? onlyJson.push(t0) : t0;
      const out = back ? back.push(t) : t;
      if (out) yield out;
    }
    const raw = onlyJson?.flush() ?? '';
    const tail = back ? back.push(raw) : raw;
    if (tail) yield tail;
    const rest = back?.flush();
    if (rest) yield rest;
  }

  try {
    yield* remote();
  } catch (e) {
    if (signal?.aborted || (e as Error).name === 'AbortError') throw e;
    const err = e instanceof AiError ? e : new AiError(T('Could not connect to {name} (no internet?).', { name: p.name }), 0, 5000);
    if (err.status === 429 && !req.search) blockedUntil.set(p.id, Date.now() + err.retryAfterMs);
    throw err;
  }
}
