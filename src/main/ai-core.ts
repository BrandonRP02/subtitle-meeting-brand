// Piezas puras de los proveedores de IA (sin red ni Electron), para poder probarlas aparte:
// cuerpos de petición de cada «dialecto», lectura del streaming, errores legibles y limpieza de la respuesta.
import type { ProviderInfo } from '../shared';
import { T } from '../i18n';

export interface Msg { role: 'user' | 'assistant'; content: string }
export interface GenReq {
  /** suggest: sugerencias (rápido) · summary: resumen final · brief: ficha de la reunión en segundo plano ·
   *  ask: preguntas sobre tus reuniones · translate: traducción en vivo · tutor: ayudas de Entrevista y Estudio (solo al pedirlas) */
  kind: 'suggest' | 'summary' | 'brief' | 'ask' | 'translate' | 'tutor';
  system: string;
  messages: Msg[];
  maxTokens: number;
  /** Esquema JSON de la respuesta (salida estructurada). */
  jsonSchema?: object;
  /** Permite a Gemini buscar en Google (para identificar productos, nombres propios, jerga). Los demás lo ignoran. */
  search?: boolean;
}

export class AiError extends Error {
  constructor(msg: string, public status = 0, public retryAfterMs = 0) { super(msg); }
}

// =====================================================================
// Claves: nunca deben salir en un mensaje de error
// =====================================================================
/** Quita de un texto cualquier clave (la que se pase y las que tienen forma de clave): algunos proveedores devuelven
 *  fragmentos de la clave en sus errores («Incorrect API key provided: sk-abc…xyz»). */
export function scrub(text: string, keys: string[] = []): string {
  let out = text;
  for (const k of keys) if (k && k.length >= 8) out = out.split(k).join('••••');
  return out
    .replace(/\b(?:sk-ant-|sk-or-v1-|sk-proj-|sk-|gsk_|xai-|csk-|pplx-|AIza|hf_|ntn_|secret_)[A-Za-z0-9_\-*.]{4,}/g, '••••')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]{8,}/gi, '$1 ••••')
    .replace(/([?&](?:key|api_key|apikey|token)=)[^&\s"']+/gi, '$1••••');
}

// =====================================================================
// Errores de los proveedores → mensajes para el usuario
// =====================================================================
export function apiError(p: ProviderInfo, status: number, body: string, retryAfter?: string | null, keys: string[] = []): AiError {
  let msg = '', retry = 0;
  try {
    const j = JSON.parse(body);
    const e = j?.error ?? j;
    msg = typeof e === 'string' ? e : String(e?.message ?? j?.message ?? '');
    const d = (Array.isArray(e?.details) ? e.details : []).find((x: any) => x?.retryDelay);
    if (d) retry = parseFloat(d.retryDelay) * 1000;
  } catch { msg = body.slice(0, 200); }
  msg = scrub(msg.replace(/\s+/g, ' ').trim().slice(0, 300), keys);
  if (!retry && retryAfter) { const s = parseFloat(retryAfter); if (s > 0) retry = s * 1000; }
  const name = p.name;
  if (status === 429) {
    return new AiError(retry
      ? T('{name}: rate limit or quota reached (available again in ~{s} s).', { name, s: Math.ceil(retry / 1000) })
      : T('{name}: rate limit or quota reached.', { name }), 429, retry || 60000);
  }
  if (status === 401 || (status === 400 && /api[ _-]?key/i.test(msg))) return new AiError(T('The {name} API key is not valid. Check it in Settings.', { name }), status);
  if (status === 402) return new AiError(T('{name} needs credit on your account (payment required).', { name }), 402);
  if (status === 403) return new AiError(T('{name} rejected the request (permission): {msg}', { name, msg }), 403);
  if (status === 404) return new AiError(T('The {name} model does not exist or is not available for your key: {msg}', { name, msg }), 404);
  if (status >= 500) return new AiError(T('{name} is not available right now ({status}).', { name, status }), status, 5000);
  return new AiError(`${name} ${status}: ${msg}`, status);
}

// =====================================================================
// Streaming (Server-Sent Events)
// =====================================================================
/** Los objetos JSON de las líneas «data: {…}» de una respuesta en streaming (ignora comentarios, [DONE] y líneas rotas). */
export async function* sseJson(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<any> {
  const dec = new TextDecoder();
  let buf = '';
  const parse = (line: string) => {
    if (!line.startsWith('data:')) return undefined;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return undefined;
    try { return JSON.parse(data); } catch { return undefined; }
  };
  for await (const chunk of chunks) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const j = parse(buf.slice(0, i).trim());
      buf = buf.slice(i + 1);
      if (j !== undefined) yield j;
    }
  }
  const j = parse(buf.trim());
  if (j !== undefined) yield j;
}

// =====================================================================
// Limpieza de la respuesta
// =====================================================================
const partialTail = (buf: string, tag: string) => {
  for (let k = Math.min(tag.length - 1, buf.length); k > 0; k--) if (buf.endsWith(tag.slice(0, k))) return k;
  return 0;
};

/** Quita los bloques «<think>…</think>» (razonamiento en voz alta de algunos modelos) aunque lleguen partidos. */
export class ThinkStripper {
  private buf = '';
  private inside = false;
  private trim = false;
  push(t: string): string {
    this.buf += t;
    let out = '';
    for (;;) {
      if (this.inside) {
        const i = this.buf.indexOf('</think>');
        if (i < 0) { this.buf = this.buf.slice(-7); return out; }
        this.buf = this.buf.slice(i + 8);
        this.inside = false; this.trim = true;
        continue;
      }
      if (this.trim) { this.buf = this.buf.replace(/^\s+/, ''); if (this.buf) this.trim = false; }
      const i = this.buf.indexOf('<think>');
      if (i >= 0) { out += this.buf.slice(0, i); this.buf = this.buf.slice(i + 7); this.inside = true; continue; }
      const keep = partialTail(this.buf, '<think>');
      out += this.buf.slice(0, this.buf.length - keep);
      this.buf = this.buf.slice(this.buf.length - keep);
      return out;
    }
  }
  flush(): string { const r = this.inside ? '' : this.buf; this.buf = ''; return r; }
}

/** Deja solo el objeto JSON de la respuesta: sin «```json», sin frases antes ni después. Si no aparece ningún «{», devuelve
 *  el texto tal cual al terminar (mejor un texto raro que nada). */
export class JsonOnly {
  private started = false;
  private done = false;
  private depth = 0;
  private inStr = false;
  private esc = false;
  private raw = '';
  push(t: string): string {
    if (this.done) return '';
    if (!this.started) this.raw += t;
    let out = '';
    for (const ch of t) {
      if (!this.started) { if (ch === '{') { this.started = true; this.depth = 1; out += ch; } continue; }
      out += ch;
      if (this.inStr) { if (this.esc) this.esc = false; else if (ch === '\\') this.esc = true; else if (ch === '"') this.inStr = false; }
      else if (ch === '"') this.inStr = true;
      else if (ch === '{') this.depth++;
      else if (ch === '}' && --this.depth === 0) { this.done = true; break; }
    }
    return out;
  }
  flush(): string { return this.started ? '' : this.raw; }
}

/** Instrucción que sustituye a la «salida estructurada» en los proveedores que no la admiten por igual. */
export const jsonRule = (schema: object) =>
  `Reply ONLY with one JSON object (no Markdown, no text before or after it) that follows this JSON Schema:\n${JSON.stringify(schema)}`;

// =====================================================================
// Dialecto OpenAI (chat/completions): OpenAI, Groq, OpenRouter, Mistral, DeepSeek, xAI, Together, Cerebras
// =====================================================================
/** Lo que se aprende de cada modelo en tiempo de ejecución: los proveedores no aceptan los mismos campos. */
export interface OaCompat { tokens: 'max_tokens' | 'max_completion_tokens'; json: boolean; usage: boolean; reasoning: boolean }
export const newOaCompat = (p: ProviderInfo): OaCompat => ({
  tokens: ['openai', 'groq', 'xai', 'cerebras'].includes(p.id) ? 'max_completion_tokens' : 'max_tokens',
  json: true, usage: true, reasoning: true,
});
/** Modelos que «piensan» antes de contestar: gastan parte del límite de tokens en ello y conviene darles holgura. */
export const isReasoning = (p: ProviderInfo, model: string) =>
  (p.id === 'openai' && /^(o\d|gpt-5)/i.test(model)) || (p.id === 'groq' && /gpt-oss/i.test(model));

export function openaiBody(p: ProviderInfo, model: string, req: GenReq, c: OaCompat): Record<string, unknown> {
  const think = c.reasoning && isReasoning(p, model);
  const body: Record<string, unknown> = {
    model, stream: true,
    messages: [{ role: 'system', content: req.jsonSchema ? `${req.system}\n\n${jsonRule(req.jsonSchema)}` : req.system }, ...req.messages],
    [c.tokens]: req.maxTokens + (think ? 2000 : 0),
  };
  if (c.usage) body.stream_options = { include_usage: true };
  if (req.jsonSchema && c.json) body.response_format = { type: 'json_object' };
  if (think) body.reasoning_effort = 'low';
  return body;
}

/** Ajusta la compatibilidad según el error 400/422 del proveedor. true = hay que reintentar con otro cuerpo. */
export function fixOaCompat(c: OaCompat, status: number, text: string): boolean {
  if (status !== 400 && status !== 422) return false;
  if (/max_completion_tokens/i.test(text)) { c.tokens = c.tokens === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens'; return true; }
  if (/max_tokens/i.test(text) && c.tokens === 'max_tokens') { c.tokens = 'max_completion_tokens'; return true; }
  if (c.reasoning && /reasoning/i.test(text)) { c.reasoning = false; return true; }
  if (c.usage && /stream_options|include_usage/i.test(text)) { c.usage = false; return true; }
  if (c.json && /response_format|json_object|json_schema|json mode/i.test(text)) { c.json = false; return true; }
  return false;
}

// =====================================================================
// Dialecto Claude (API Messages de Anthropic)
// =====================================================================
export interface ClaudeCompat { tune: boolean }
/** Cada familia de Claude trata distinto el «pensamiento»: para sugerencias rápidas se apaga o se baja al mínimo. */
export function claudeTuning(model: string): { thinking?: object; effort?: string; headroom: number } {
  const m = model.toLowerCase();
  if (/opus-5-5|fable|mythos/.test(m)) return { effort: 'low', headroom: 4000 };          // no se puede apagar: se le da holgura
  if (/sonnet-5-5/.test(m)) return { thinking: { type: 'between_tools' }, effort: 'low', headroom: 0 };
  if (/haiku-5|opus-5(?!-)|sonnet-5(?!-)/.test(m)) return { thinking: { type: 'disabled' }, headroom: 0 };
  return { headroom: 0 };
}
export function claudeBody(model: string, req: GenReq, c: ClaudeCompat): Record<string, unknown> {
  const tune = c.tune ? claudeTuning(model) : { headroom: 0 } as ReturnType<typeof claudeTuning>;
  const body: Record<string, unknown> = {
    model, stream: true,
    max_tokens: req.maxTokens + tune.headroom,
    system: req.jsonSchema ? `${req.system}\n\n${jsonRule(req.jsonSchema)}` : req.system,
    messages: req.messages,
  };
  if (tune.thinking) body.thinking = tune.thinking;
  if (tune.effort) body.output_config = { effort: tune.effort };
  return body;
}
export function fixClaudeCompat(c: ClaudeCompat, status: number, text: string): boolean {
  if (status !== 400 || !c.tune || !/thinking|effort|output_config/i.test(text)) return false;
  c.tune = false;
  return true;
}

// =====================================================================
// Elegir un modelo de la lista real de la cuenta
// =====================================================================
const NOT_CHAT = /embed|whisper|tts|speech|audio|transcri|image|imagen|veo|lyria|moderation|guard|rerank|realtime|dall-e|sora|video|ocr|aqa|robotics|computer-use|safeguard/i;
/** El modelo a usar: el de por defecto si la cuenta lo tiene; si no, uno pequeño y rápido de los que ofrece. */
export function suggestModel(p: ProviderInfo, ids: string[]): string {
  if (ids.includes(p.model)) return p.model;
  const chat = ids.filter((i) => !NOT_CHAT.test(i));
  const pool = chat.length ? chat : ids;
  for (const rx of [/nano|flash-lite|lite/i, /instant|haiku|mini|small|flash|8b|20b/i]) {
    const hit = pool.find((i) => rx.test(i));
    if (hit) return hit;
  }
  return pool[0] ?? p.model;
}
