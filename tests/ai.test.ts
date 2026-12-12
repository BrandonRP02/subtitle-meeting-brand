// Proveedores de IA: cuerpos de petición, streaming, errores sin claves, migración de ajustes y la generación completa contra
// un servidor simulado (el fetch de Node sustituye a net.fetch). Nunca se llama a un proveedor real ni se usa una clave real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app } from './stubs/electron';
import { DEFAULT_SETTINGS, PROVIDERS, migrateSettings, providerInfo, type Settings } from '../src/shared';
import {
  AiError, JsonOnly, ThinkStripper, apiError, claudeBody, claudeTuning, fixClaudeCompat, fixOaCompat, newOaCompat, openaiBody, scrub, sseJson, suggestModel,
  type GenReq,
} from '../src/main/ai-core';
import { checkProvider, generate, probeProvider } from '../src/main/ai';
import { apiKeySource, getApiKey, setApiKey } from '../src/main/store';

const dir = mkdtempSync(join(tmpdir(), 'ai-'));
app.dir = dir;
app.getAppPath = () => dir;   // el .env que se lea es el de la prueba, nunca el del proyecto

const REQ: GenReq = { kind: 'summary', system: 'Be brief.', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100 };
const SCHEMA = { type: 'object', properties: { replies: { type: 'array', items: { type: 'string' } } }, required: ['replies'] };
const bytes = (...parts: string[]) => (async function* () { for (const p of parts) yield new TextEncoder().encode(p); })();
const collect = async <T>(it: AsyncIterable<T>) => { const out: T[] = []; for await (const x of it) out.push(x); return out; };

test('claves: no salen en los errores (ni la misma ni las que tienen forma de clave)', () => {
  const key = 'sk-test-ABCDEF1234567890';
  assert.ok(!scrub(`Incorrect API key provided: ${key}`, [key]).includes('ABCDEF'));
  assert.ok(!scrub('bad key sk-proj-abcdefghijklmnop').includes('abcdefghijklmnop'));
  assert.ok(!scrub('x-api-key: sk-ant-api03-abcdefghijkl').includes('abcdefghijkl'));
  assert.ok(!scrub('Bearer abcdefghijklmnopqrstuvwxyz').includes('abcdefghij'));
  assert.ok(!scrub('https://x.test/v1?key=SECRETVALUE123&a=1').includes('SECRETVALUE123'));
  assert.equal(scrub('Rate limit reached for gpt-5.4-mini in organization'), 'Rate limit reached for gpt-5.4-mini in organization');
  const e = apiError(providerInfo('openai'), 401, JSON.stringify({ error: { message: `Incorrect API key provided: ${key}.` } }), null, [key]);
  assert.ok(!e.message.includes('ABCDEF'));
});

test('errores de proveedores: mensaje claro, espera del 429 y sin inventar nada', () => {
  const openai = providerInfo('openai');
  const e429 = apiError(openai, 429, '{"error":{"message":"slow down"}}', '12');
  assert.ok(e429 instanceof AiError);
  assert.equal(e429.status, 429);
  assert.equal(e429.retryAfterMs, 12000);
  assert.match(e429.message, /OpenAI.*12 s/);
  const g = apiError(providerInfo('gemini'), 429, JSON.stringify({ error: { message: 'quota', details: [{ retryDelay: '30s' }] } }));
  assert.equal(g.retryAfterMs, 30000);
  assert.match(apiError(openai, 401, '{}').message, /OpenAI API key is not valid/);
  assert.match(apiError(providerInfo('gemini'), 400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}').message, /Google Gemini API key is not valid/);
  assert.match(apiError(providerInfo('deepseek'), 402, '{"error":{"message":"Insufficient Balance"}}').message, /DeepSeek needs credit/);
  assert.match(apiError(providerInfo('groq'), 404, '{"error":{"message":"model_not_found"}}').message, /model does not exist.*model_not_found/);
  assert.match(apiError(providerInfo('mistral'), 503, 'upstream').message, /Mistral is not available right now \(503\)/);
  assert.match(apiError(providerInfo('xai'), 418, 'plain text').message, /^xAI Grok 418: plain text/);
});

test('streaming SSE: líneas partidas entre trozos, comentarios, [DONE] y líneas rotas', async () => {
  const got = await collect(sseJson(bytes(': keep-alive\n', 'data: {"a":1}\n\nda', 'ta: {"b":', '2}\n', 'data: [DONE]\n', 'data: {no json}\n', 'data: {"c":3}')));
  assert.deepEqual(got, [{ a: 1 }, { b: 2 }, { c: 3 }]);
});

test('razonamiento en voz alta: se quitan los bloques <think> aunque lleguen partidos', () => {
  const t = new ThinkStripper();
  const parts = ['Hola <thi', 'nk>pienso en', ' voz alta</th', 'ink>\n\n mundo', ' <b>ok</b>'];
  const out = parts.map((p) => t.push(p)).join('') + t.flush();
  assert.equal(out, 'Hola mundo <b>ok</b>');
  const u = new ThinkStripper();
  assert.equal(u.push('1 < 2 y 3 > 2') + u.flush(), '1 < 2 y 3 > 2');
  const open = new ThinkStripper();
  assert.equal(open.push('texto <think>nunca termina') + open.flush(), 'texto ');
});

test('JSON de la respuesta: sin ```json, sin frases antes ni después, con llaves y comillas dentro de textos', () => {
  const j = new JsonOnly();
  const raw = 'Claro:\n```json\n{"replies":["Usa {llaves} y \\"comillas\\"","b"]}\n```\nEspero que sirva.';
  const out = [raw.slice(0, 9), raw.slice(9, 40), raw.slice(40)].map((p) => j.push(p)).join('') + j.flush();
  assert.equal(out, '{"replies":["Usa {llaves} y \\"comillas\\"","b"]}');
  assert.deepEqual(JSON.parse(out), { replies: ['Usa {llaves} y "comillas"', 'b'] });
  const none = new JsonOnly();
  assert.equal(none.push('no hay objeto') + none.flush(), 'no hay objeto'); // mejor un texto raro que nada
});

test('OpenAI y compatibles: campo de tokens por proveedor, JSON y holgura para los modelos que piensan', () => {
  const sug: GenReq = { ...REQ, kind: 'suggest', maxTokens: 220, jsonSchema: SCHEMA };
  const oa = openaiBody(providerInfo('openai'), 'gpt-5.4-mini', sug, newOaCompat(providerInfo('openai')));
  assert.equal(oa.max_completion_tokens, 2220);        // piensa antes de contestar: se le da holgura
  assert.equal(oa.max_tokens, undefined);
  assert.equal(oa.reasoning_effort, 'low');
  assert.deepEqual(oa.response_format, { type: 'json_object' });
  assert.deepEqual(oa.stream_options, { include_usage: true });
  assert.match(String((oa.messages as { content: string }[])[0].content), /JSON Schema/);   // el esquema va en las instrucciones
  const mi = openaiBody(providerInfo('mistral'), 'mistral-small-latest', REQ, newOaCompat(providerInfo('mistral')));
  assert.equal(mi.max_tokens, 100);
  assert.equal(mi.response_format, undefined);
  assert.equal(mi.reasoning_effort, undefined);
  assert.equal(openaiBody(providerInfo('groq'), 'openai/gpt-oss-20b', REQ, newOaCompat(providerInfo('groq'))).reasoning_effort, 'low');
  assert.equal(openaiBody(providerInfo('groq'), 'llama-3.3-70b-versatile', REQ, newOaCompat(providerInfo('groq'))).reasoning_effort, undefined);
});

test('OpenAI y compatibles: se aprende de los errores 400 y no se insiste sin motivo', () => {
  const c = newOaCompat(providerInfo('mistral'));
  assert.equal(c.tokens, 'max_tokens');
  assert.equal(fixOaCompat(c, 400, "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead."), true);
  assert.equal(c.tokens, 'max_completion_tokens');
  assert.equal(fixOaCompat(c, 400, 'Unrecognized request argument supplied: max_completion_tokens'), true);
  assert.equal(c.tokens, 'max_tokens');
  assert.equal(fixOaCompat(c, 400, "'response_format' of type 'json_object' is not supported"), true);
  assert.equal(c.json, false);
  assert.equal(fixOaCompat(c, 400, 'Unknown parameter: stream_options.include_usage'), true);
  assert.equal(c.usage, false);
  assert.equal(fixOaCompat(c, 400, 'reasoning_effort is not supported'), true);
  assert.equal(c.reasoning, false);
  assert.equal(fixOaCompat(c, 400, 'something else entirely'), false);
  assert.equal(fixOaCompat(c, 401, 'max_tokens'), false);
});

test('Claude: el pensamiento se apaga o se baja según la familia, y se desactiva si el modelo no lo admite', () => {
  assert.deepEqual(claudeTuning('claude-haiku-5-5').thinking, { type: 'disabled' });
  assert.deepEqual(claudeTuning('claude-sonnet-5-5'), { thinking: { type: 'between_tools' }, effort: 'low', headroom: 0 });
  assert.equal(claudeTuning('claude-opus-5-5').thinking, undefined);
  assert.equal(claudeTuning('claude-opus-5-5').effort, 'low');
  assert.ok(claudeTuning('claude-fable-5-2').headroom > 0);
  assert.deepEqual(claudeTuning('claude-opus-5').thinking, { type: 'disabled' });
  assert.deepEqual(claudeTuning('claude-haiku-4-5'), { headroom: 0 });
  const c = { tune: true };
  const b = claudeBody('claude-haiku-5-5', { ...REQ, jsonSchema: SCHEMA }, c);
  assert.equal(b.max_tokens, 100);
  assert.deepEqual(b.thinking, { type: 'disabled' });
  assert.equal(b.temperature, undefined);
  assert.match(String(b.system), /^Be brief\.\n\nReply ONLY with one JSON object/);
  assert.equal(fixClaudeCompat(c, 400, 'thinking: Input should be a valid dictionary'), true);
  assert.equal(claudeBody('claude-haiku-5-5', REQ, c).thinking, undefined);
  assert.equal(fixClaudeCompat(c, 400, 'thinking'), false);
});

test('elegir modelo: el de por defecto si lo tienes; si no, uno pequeño y rápido, nunca de voz ni de imágenes', () => {
  const openai = providerInfo('openai');
  assert.equal(suggestModel(openai, [openai.model, 'gpt-x']), openai.model);
  assert.equal(suggestModel(openai, ['whisper-1', 'text-embedding-3-large', 'gpt-9', 'gpt-9-nano', 'gpt-9-mini']), 'gpt-9-nano');
  assert.equal(suggestModel(providerInfo('anthropic'), ['claude-opus-9', 'claude-haiku-9']), 'claude-haiku-9');
  assert.equal(suggestModel(providerInfo('groq'), ['whisper-large', 'orpheus-tts']), 'whisper-large'); // si no hay otra cosa, la primera
  assert.equal(suggestModel(providerInfo('groq'), []), providerInfo('groq').model);
});

test('ajustes antiguos: sin IA local; Ollama pasa a Gemini y se conserva el modelo y el límite de Gemini', () => {
  const old = { schema: 6, llmProvider: 'ollama', llmModel: 'llama3.2:3b', ollamaUrl: 'http://127.0.0.1:11434', localFallback: true, geminiModel: 'gemini-3.1-flash-lite', geminiDailyLimit: 250, uiLang: 'es' };
  const s = migrateSettings(old) as unknown as Record<string, unknown>;
  assert.equal(s.llmProvider, 'gemini');
  assert.equal(s.llmModel, DEFAULT_SETTINGS.llmModel);          // el modelo de Ollama no vale para Gemini
  assert.equal(s.dailyLimit, 250);
  assert.equal(s.uiLang, 'es');
  for (const k of ['ollamaUrl', 'localFallback', 'geminiModel', 'geminiDailyLimit', 'schema']) assert.ok(!(k in s), k);
  const g = migrateSettings({ schema: 6, llmProvider: 'gemini', geminiModel: 'gemini-3.6-flash' });
  assert.equal(g.llmProvider, 'gemini');
  assert.equal(g.llmModel, 'gemini-3.6-flash');
  assert.deepEqual(g.llmModels, { gemini: 'gemini-3.6-flash' });
  const v7 = migrateSettings({ schema: 7, llmProvider: 'groq', llmModel: 'openai/gpt-oss-120b', llmModels: { groq: 'x', openai: 'gpt-5.4-nano', nope: 'y', gemini: '' } });
  assert.equal(v7.llmProvider, 'groq');
  assert.equal(v7.llmModel, 'openai/gpt-oss-120b');
  assert.deepEqual(v7.llmModels, { groq: 'openai/gpt-oss-120b', openai: 'gpt-5.4-nano' });   // lo desconocido o vacío se descarta
  assert.equal(migrateSettings({ schema: 7, llmProvider: 'inventado' }).llmProvider, 'gemini');
  assert.equal(migrateSettings({ schema: 7, llmProvider: 'openai', llmModel: '  ' }).llmModel, providerInfo('openai').model);
});

test('catálogo: ids y variables únicos, URLs https y un modelo de partida por proveedor', () => {
  assert.equal(new Set(PROVIDERS.map((p) => p.id)).size, PROVIDERS.length);
  assert.equal(new Set(PROVIDERS.map((p) => p.env)).size, PROVIDERS.length);
  for (const p of PROVIDERS) {
    assert.match(p.base, /^https:\/\/[^/]+(\/.*[^/])?$/, p.id);     // sin barra final
    assert.match(p.keyUrl, /^https:\/\//, p.id);
    assert.match(p.env, /^[A-Z][A-Z0-9_]+_API_KEY$/, p.id);
    assert.ok(p.models.includes(p.model), p.id);
  }
  assert.deepEqual(['gemini', 'anthropic', 'openai', 'groq'], PROVIDERS.slice(0, 4).map((p) => p.id));
});

test('claves: guardadas por proveedor, el .env es el segundo origen y quitar una no toca las demás', () => {
  writeFileSync(join(dir, '.env'), '# claves de prueba\nANTHROPIC_API_KEY="sk-ant-from-env-0001"  # comentario\nGROQ_API_KEY=gsk_env_value_0002\n');
  assert.equal(getApiKey('anthropic'), 'sk-ant-from-env-0001');
  assert.equal(apiKeySource('anthropic'), 'env');
  assert.equal(getApiKey('groq'), 'gsk_env_value_0002');
  assert.equal(getApiKey('openai'), '');
  assert.equal(apiKeySource('openai'), '');
  setApiKey('anthropic', '  sk-ant-saved-0003  ');
  assert.equal(getApiKey('anthropic'), 'sk-ant-saved-0003');   // lo guardado en Ajustes gana al .env y se recorta
  assert.equal(apiKeySource('anthropic'), 'ajustes');
  assert.equal(getApiKey('groq'), 'gsk_env_value_0002');
  setApiKey('anthropic', '');
  assert.equal(getApiKey('anthropic'), 'sk-ant-from-env-0001');
  assert.equal(apiKeySource('anthropic'), 'env');
});

// ---------- Generación completa contra un servidor simulado ----------
type Call = { url: string; headers: Record<string, string>; body: any };
const calls: Call[] = [];
let respond: (c: Call) => Response = () => new Response('', { status: 500 });
globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  const c: Call = { url: String(url), headers, body: init?.body ? JSON.parse(String(init.body)) : undefined };
  calls.push(c);
  return respond(c);
}) as typeof fetch;
const sse = (...events: unknown[]) => new Response(events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
const settings = (id: string, model = ''): Settings => ({ ...DEFAULT_SETTINGS, llmProvider: id as Settings['llmProvider'], llmModel: model || providerInfo(id).model });
const run = async (s: Settings, req: GenReq = REQ) => (await collect(generate(s, req))).join('');
const delta = (content: string) => ({ choices: [{ delta: { content } }] });

test('generar con OpenAI: clave en la cabecera, un 400 de compatibilidad se corrige solo y el JSON sale limpio', async () => {
  setApiKey('openai', 'sk-test-openai-0001');
  calls.length = 0;
  let n = 0;
  respond = () => ++n === 1
    ? new Response(JSON.stringify({ error: { message: 'Unrecognized request argument supplied: max_completion_tokens' } }), { status: 400 })
    : sse(delta('<think>hmm</think>```json\n{"replies":["Hello'), delta(' there","Sure"]}\n```'), { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { total_tokens: 42 } }, '[DONE]');
  const out = await run(settings('openai', 'gpt-5.4-mini'), { ...REQ, jsonSchema: SCHEMA });
  assert.deepEqual(JSON.parse(out), { replies: ['Hello there', 'Sure'] });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(calls[1].headers.authorization, 'Bearer sk-test-openai-0001');
  assert.equal(calls[1].body.max_tokens, 2100);
  assert.equal(calls[1].body.max_completion_tokens, undefined);
  assert.equal(calls[1].body.model, 'gpt-5.4-mini');
  assert.equal(calls[1].body.stream, true);
});

test('generar con Claude: cabeceras de Anthropic, texto en streaming y sin parámetros de más', async () => {
  setApiKey('anthropic', 'sk-ant-test-0002');
  calls.length = 0;
  respond = () => sse(
    { type: 'message_start', message: { usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hola ' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'mundo' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 7 } },
    { type: 'message_stop' },
  );
  assert.equal(await run(settings('anthropic')), 'Hola mundo');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].headers['x-api-key'], 'sk-ant-test-0002');
  assert.equal(calls[0].headers['anthropic-version'], '2023-06-01');
  assert.equal(calls[0].headers.authorization, undefined);
  assert.equal(calls[0].body.system, 'Be brief.');
  assert.equal(calls[0].body.temperature, undefined);
});

test('generar con Claude: un error del streaming y una negativa salen como mensajes claros', async () => {
  calls.length = 0;
  respond = () => sse({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
  await assert.rejects(run(settings('anthropic')), /Anthropic Claude is not available right now \(529\)/);
  respond = () => sse({ type: 'message_delta', delta: { stop_reason: 'refusal' }, usage: { output_tokens: 1 } });
  await assert.rejects(run(settings('anthropic')), /declined this request/);
});

test('generar con Gemini: clave por cabecera (no en la URL) y las partes de «pensamiento» no salen', async () => {
  setApiKey('gemini', 'AIza-test-gemini-0003');
  calls.length = 0;
  respond = () => sse(
    { candidates: [{ content: { parts: [{ text: 'razono', thought: true }, { text: 'Buenas ' }] } }] },
    { candidates: [{ content: { parts: [{ text: 'tardes' }] } }], usageMetadata: { totalTokenCount: 9 } },
  );
  assert.equal(await run(settings('gemini')), 'Buenas tardes');
  assert.match(calls[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:streamGenerateContent\?alt=sse$/);
  assert.ok(!calls[0].url.includes('AIza'));
  assert.equal(calls[0].headers['x-goog-api-key'], 'AIza-test-gemini-0003');
});

test('generar: sin clave no se llama a nadie; con una clave mala el error no la repite; tras un 429 no se insiste', async () => {
  calls.length = 0;
  await assert.rejects(run(settings('cerebras')), /Cerebras API key missing/);
  assert.equal(calls.length, 0);

  setApiKey('groq', 'gsk_test_groq_key_0004');
  respond = () => new Response(JSON.stringify({ error: { message: 'Invalid API Key: gsk_test_groq_key_0004' } }), { status: 401 });
  const e = await run(settings('groq')).then(() => null, (x: Error) => x);
  assert.ok(e instanceof AiError);
  assert.match(e.message, /Groq API key is not valid/);
  assert.ok(!e.message.includes('gsk_test_groq_key_0004'));

  setApiKey('mistral', 'mistral-test-key-0005');
  calls.length = 0;
  respond = () => new Response('{"error":{"message":"slow down"}}', { status: 429, headers: { 'retry-after': '30' } });
  await assert.rejects(run(settings('mistral')), /Mistral: rate limit or quota reached \(available again in ~30 s\)/);
  assert.equal(calls.length, 1);
  await assert.rejects(run(settings('mistral')), /Available again in ~\d+ s/);
  assert.equal(calls.length, 1);   // sin red: se sabe que sigue bloqueado
});

test('comprobar la clave y listar modelos: Gemini filtra, Together devuelve una lista, y una clave mala se dice', async () => {
  calls.length = 0;
  respond = () => new Response(JSON.stringify({ models: [
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] },
  ] }), { status: 200 });
  const g = await probeProvider(providerInfo('gemini'), 'AIza-test-gemini-0003');
  assert.deepEqual(g, { ok: true, detail: '', models: ['gemini-3.5-flash-lite'] });
  assert.match(calls[0].url, /\/models\?pageSize=1000$/);

  respond = () => new Response(JSON.stringify([{ id: 'meta-llama/x' }, { id: 'openai/gpt-oss-20b' }]), { status: 200 });
  assert.deepEqual((await probeProvider(providerInfo('together'), 'k')).models, ['meta-llama/x', 'openai/gpt-oss-20b']);

  calls.length = 0;
  respond = () => new Response('{"data":[]}', { status: 200 });
  assert.equal((await probeProvider(providerInfo('openrouter'), 'k')).ok, true);
  assert.match(calls[0].url, /openrouter\.ai\/api\/v1\/key$/);   // OpenRouter lista modelos sin clave: se comprueba con otra ruta

  respond = () => new Response('{"error":{"message":"nope"}}', { status: 401 });
  assert.deepEqual(await probeProvider(providerInfo('openai'), 'bad'), { ok: false, detail: 'Invalid key', models: [] });
  assert.equal((await probeProvider(providerInfo('openai'), '')).detail, 'API key missing');

  // el modelo elegido debe estar en la lista de la cuenta
  respond = () => new Response(JSON.stringify({ data: [{ id: 'gpt-5.4-nano' }] }), { status: 200 });
  assert.deepEqual(await checkProvider(settings('openai', 'gpt-5.4-nano')), { ok: true, detail: '' });
  assert.deepEqual(await checkProvider(settings('openai', 'gpt-0')), { ok: false, detail: 'Model not available' });
});
