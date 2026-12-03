import type { Followup, Meeting, Settings } from '../shared';
import { generate, type Msg } from './ai';

const REPLIES_SCHEMA = {
  type: 'object',
  properties: { replies: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 } },
  required: ['replies'],
};

const ES_WORDS = /\b(el|la|los|las|de|que|y|en|un|una|por|para|con|es|está|qué|cómo|cuándo|pero|como|si|muy|ya|me|te|se|lo|al|del|esto|eso|puedes|podrías|quería|gracias|hola)\b|[¿¡ñáéíóú]/gi;
const EN_WORDS = /\b(the|and|to|of|is|that|you|for|with|are|this|it|we|what|how|when|your|can|could|would|about|have|do|i|my|thanks|hi|hello|please)\b/gi;
/** Idioma (es/en) de un texto, por frecuencia de palabras comunes. */
export const detectLang = (t: string): 'es' | 'en' =>
  (t.match(ES_WORDS) ?? []).length >= (t.match(EN_WORDS) ?? []).length ? 'es' : 'en';

// El prompt se escribe en el idioma de la otra persona: así el modelo responde en ese mismo idioma.
// Cada idioma lleva un ejemplo (de un tema ajeno a la reunión) para fijar el formato; las reglas obligan a CONTESTAR lo que se preguntó.
const T = {
  es: {
    sys:
      'Eres el asistente de respuestas del usuario durante una reunión en vivo. Propones 2 respuestas que el usuario puede decir EN VOZ ALTA para contestar directamente a lo último que dijo la otra persona.\n' +
      'Reglas:\n' +
      '- Responde a lo que se preguntó o pidió: si es una pregunta, contéstala; si es una petición, acepta, negocia o pide un plazo; si es una opinión o una noticia, reacciona y da tu postura.\n' +
      '- Primera persona, tono natural y profesional, como se habla (no como se escribe).\n' +
      '- Cada respuesta es UNA oración COMPLETA de máximo 22 palabras.\n' +
      '- Las dos deben ser distintas: la 1 es directa y afirmativa; la 2 es una alternativa (con una condición, más cautelosa o con una pregunta aclaratoria).\n' +
      '- No inventes cifras, fechas ni datos que no conoces; si hace falta, di que lo confirmas ("déjame verificarlo y te aviso hoy").\n' +
      '- No repitas la pregunta. Habla solo del tema de la otra persona. Responde siempre en español.',
    shot: { q: '¿Podrías enviarme la propuesta antes del viernes?', a: ['Sí, te la envío antes del viernes sin problema.', 'Puedo enviártela el jueves; ¿te sirve ese día?'] },
    ctx: 'Conversación hasta ahora', said: 'Lo que dijo la otra persona', me: 'Yo', other: 'Otra persona', about: 'Contexto sobre el usuario',
    topic: 'Tema de la reunión (indicado por el usuario)', brief: 'Ficha de la reunión (contexto acumulado; úsala para entender de qué se habla)',
    rules: 'Reglas de contexto:\n- Mantente en el tema y el dominio de la reunión; tus respuestas deben seguir el curso de la conversación.\n- Interpreta cada término según la ficha y el glosario: un nombre de producto o herramienta NO es su significado literal (p. ej., en una charla de programación "Python" es el lenguaje, no la serpiente).\n- La transcripción automática puede escribir mal los nombres propios; si algo suena parecido a un término del glosario, es ese término.\n- Si lo último que se dijo es ambiguo, asume que continúa el tema de la reunión. Nunca cambies de tema.',
    ask: 'Devuelve JSON con las 2 respuestas.',
  },
  en: {
    sys:
      "You are the user's reply assistant during a live meeting. You propose 2 replies the user can say OUT LOUD to answer directly what the other person just said.\n" +
      'Rules:\n' +
      '- Answer what was asked: if it is a question, answer it; if it is a request, accept, negotiate or ask for a deadline; if it is an opinion or news, react and give your position.\n' +
      '- First person, natural spoken language, professional tone.\n' +
      '- Each reply is ONE COMPLETE sentence of at most 22 words.\n' +
      '- They must differ: #1 is direct and affirmative; #2 is an alternative (with a condition, more cautious, or with a clarifying question).\n' +
      '- Do not invent numbers, dates or facts you do not know; if needed say you will confirm ("let me check and get back to you today").\n' +
      '- Do not repeat the question. Talk only about the other person\'s topic. Always reply in English.',
    shot: { q: 'Do you think we can finish the migration this month?', a: ['Yes, I think we can finish it this month if nothing blocks us.', "It's tight, so let me check the remaining tasks and confirm today."] },
    ctx: 'Conversation so far', said: 'What the other person said', me: 'Me', other: 'Other person', about: 'Context about the user',
    topic: 'Meeting topic (given by the user)', brief: 'Meeting brief (accumulated context; use it to understand what is being discussed)',
    rules: 'Context rules:\n- Stay within the topic and domain of the meeting; your replies must follow the course of the conversation.\n- Interpret every term according to the brief and glossary: a product or tool name is NOT its literal meaning (e.g., in a programming talk "Python" is the language, not the snake).\n- Automatic transcription may misspell proper names; if something sounds like a glossary term, it is that term.\n- If the last thing said is ambiguous, assume it continues the meeting topic. Never change the subject.',
    ask: 'Return JSON with the 2 replies.',
  },
};

/** Extrae las respuestas de un JSON {"replies":[...]} aún incompleto (streaming), incluida la que se está escribiendo. */
function partialReplies(text: string): string[] {
  const out: string[] = [];
  let k = text.indexOf('[');
  if (k < 0) return out;
  k++;
  while (k < text.length) {
    const q = text.indexOf('"', k);
    if (q < 0) break;
    let j = q + 1, str = '', closed = false;
    while (j < text.length) {
      const c = text[j];
      if (c === '\\') {
        const n = text[j + 1];
        if (n === undefined) break;
        if (n === 'u') { str += String.fromCharCode(parseInt(text.slice(j + 2, j + 6), 16) || 63); j += 6; continue; }
        str += n === 'n' || n === 't' ? ' ' : n; j += 2; continue;
      }
      if (c === '"') { closed = true; break; }
      str += c; j++;
    }
    out.push(str.trim());
    if (!closed) break;
    k = j + 1;
  }
  return out.filter(Boolean).slice(0, 2);
}

/** Pausa que separa dos intervenciones de la otra persona: tras ella, lo anterior es contexto y no "lo que acaba de decir". */
const TURN_GAP_MS = 2500;

/** Turno actual de la otra persona: sus fragmentos seguidos (sin pausas largas) desde tu última intervención con
 *  contenido (4+ palabras). Un "sí", "ajá" o un ruido transcrito no cortan el turno; una pausa de más de 2.5 s, sí.
 *  Devuelve también dónde empieza, para pasar lo anterior como contexto. */
export function currentTurn(transcript: { source: string; text: string; start?: number; end?: number }[]): { texts: string[]; start: number } {
  const texts: string[] = [];
  let nextStart: number | undefined;
  let i = transcript.length - 1;
  for (; i >= 0; i--) {
    const x = transcript[i];
    if (x.source === 'me') { if (x.text.trim().split(/\s+/).length >= 4) break; continue; }
    if (texts.length && nextStart !== undefined && x.end !== undefined && nextStart - x.end > TURN_GAP_MS) break;
    texts.unshift(x.text);
    nextStart = x.start;
  }
  return { texts, start: i + 1 };
}

// ---------- Ficha de la reunión (memoria del contexto) ----------
export interface MeetingCtx { topic?: string; brief?: string; /** pendientes y notas de reuniones anteriores relacionadas */ history?: string }

const BRIEF_SYSTEM =
  'Mantienes la FICHA de una reunión en curso para que otro asistente entienda de qué se habla y sugiera respuestas coherentes con la conversación.\n' +
  'Devuelve SOLO la ficha, en español, con este formato exacto:\n' +
  'TEMA: <una línea con el tema y el dominio>\n' +
  'CONTEXTO: <2-3 frases: de qué se está hablando ahora, el objetivo y los problemas o decisiones mencionados>\n' +
  'GLOSARIO:\n- <Término bien escrito>: <qué es en ESTE contexto, en pocas palabras>\n' +
  'PENDIENTE: <preguntas o temas abiertos, o "ninguno">\n' +
  'Reglas:\n' +
  '- Identifica el dominio (p. ej., desarrollo de software, ventas, salud) y define nombres propios, productos, herramientas, siglas y jerga TAL COMO SE USAN en la reunión.\n' +
  '- Si un término coincide con una palabra común o es un nombre que no conoces, interprétalo según el dominio y verifícalo con la búsqueda si la tienes.\n' +
  '- La transcripción automática escribe mal los nombres propios (separados con guiones, en minúscula o parecidos): escríbelos bien en el glosario.\n' +
  '- Conserva lo útil de la ficha anterior y actualízala con lo nuevo. Máximo 8 términos y 900 caracteres en total. No inventes datos.';

/** Actualiza la ficha con lo dicho desde la última vez. Si la búsqueda en Google no está disponible, se hace sin ella. */
export async function updateBrief(s: Settings, ctx: MeetingCtx, recent: { source: string; text: string }[]): Promise<string> {
  const lines = recent.map((x) => `${x.source === 'me' ? 'Yo' : 'Otra persona'}: ${x.text}`).join('\n').slice(-4000);
  const user =
    `Tema indicado por el usuario: ${ctx.topic || '(no indicado)'}\n` +
    (ctx.history ? `\nReuniones anteriores relacionadas (para dar continuidad; incluye en PENDIENTE lo que siga abierto):\n${ctx.history}\n` : '') +
    (s.userContext ? `Sobre el usuario: ${s.userContext}\n` : '') +
    `\nFicha anterior:\n${ctx.brief || '(ninguna todavía)'}\n\nTranscripción reciente:\n${lines || '(aún no se ha hablado)'}\n\nDevuelve la ficha actualizada.`;
  const run = async (search: boolean) => {
    let out = '';
    for await (const t of generate(s, { kind: 'brief', system: BRIEF_SYSTEM, messages: [{ role: 'user', content: user }], maxTokens: 600, search, fallback: false })) out += t;
    return out.trim();
  };
  let out: string;
  try { out = await run(s.llmProvider === 'gemini'); }
  catch { out = await run(false); } // búsqueda sin cuota o no disponible: la ficha se hace igual, sin buscar
  return out.replace(/^```\w*\n?|```$/g, '').trim().slice(0, 1400);
}

/** Términos del glosario de la ficha (para enseñarle a Whisper cómo se escriben). */
export function briefTerms(brief: string): string[] {
  const g = brief.split(/\n\s*GLOSARIO\s*:/i)[1]?.split(/\n\s*PENDIENTE\s*:/i)[0] ?? '';
  return g.split('\n').map((l) => l.match(/^\s*[-*•]\s*\**([^:*]{2,40})\**\s*:/)?.[1]?.trim() ?? '').filter(Boolean).slice(0, 8);
}

/** Emite la lista parcial de sugerencias mientras el modelo escribe (streaming). */
export async function suggest(
  s: Settings,
  transcript: { source: string; text: string; start?: number; end?: number }[],
  ctx: MeetingCtx,
  onUpdate: (items: string[]) => void,
  signal: AbortSignal,
) {
  const { texts: turn, start } = currentTurn(transcript);
  if (!turn.length) return;
  let said = turn.join(' ');
  if (said.length > 450) said = '…' + said.slice(-450);
  const t = T[detectLang(said)];
  // Más historial que antes (24 intervenciones, ~3000 caracteres): el hilo de la reunión importa para no salirse del tema
  const prior = transcript.slice(0, start).slice(-24);
  let convo = prior.map((x) => `${x.source === 'me' ? t.me : t.other}: ${x.text}`).join('\n');
  if (convo.length > 3000) convo = '…' + convo.slice(-3000);
  const userMsg = (q: string, hist = '') => `${hist ? `${t.ctx}:\n${hist}\n\n` : ''}${t.said}:\n"${q}"\n\n${t.ask}`;
  const system = t.sys + (s.userContext ? `\n${t.about}: ${s.userContext}` : '') +
    (ctx.topic ? `\n\n${t.topic}: ${ctx.topic}` : '') +
    (ctx.brief ? `\n\n${t.brief}:\n${ctx.brief}` : '') +
    `\n\n${t.rules}`;
  const messages: Msg[] = [
    { role: 'user', content: userMsg(t.shot.q) },
    { role: 'assistant', content: JSON.stringify({ replies: t.shot.a }) },
    { role: 'user', content: userMsg(said, convo) },
  ];
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const example = new Set(t.shot.a.map(norm));
  let text = '';
  // 220 tokens de margen: con menos, la segunda respuesta podía quedar cortada a mitad de frase.
  for await (const tok of generate(s, { kind: 'suggest', system, messages, maxTokens: 220, jsonSchema: REPLIES_SCHEMA }, signal)) {
    text += tok;
    // si el modelo copia el ejemplo del prompt en vez de contestar, esa respuesta se descarta
    onUpdate(partialReplies(text).filter((x) => !example.has(norm(x))));
  }
}

// ---------- Resumen con memoria entre sesiones ----------
const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    resumen: { type: 'string' },
    pendientes: { type: 'array', items: { type: 'string' } },
    proxima_llamada: { type: 'array', items: { type: 'string' } },
    aprendizajes: { type: 'array', items: { type: 'string' } },
    palabras_clave: { type: 'array', items: { type: 'string' } },
  },
  required: ['resumen', 'pendientes', 'proxima_llamada', 'aprendizajes', 'palabras_clave'],
};

const SUMMARY_SYSTEM =
  'Eres un asistente que redacta notas de reuniones y prepara al usuario ("Yo") para sus próximas llamadas. ' +
  'Escribe en el idioma predominante de la transcripción. No inventes datos: si algo no se dijo, no lo pongas.\n' +
  'Devuelve JSON con:\n' +
  '- "resumen": Markdown. Usa EXACTAMENTE estos títulos, en este orden y sin añadirles nada:\n' +
  '  ## Resumen\n  ## Puntos clave\n  ## Decisiones\n  ## Tareas pendientes\n  ## Seguimiento de sesiones anteriores\n  ## Para la próxima llamada\n  ## Cómo mejorar la próxima vez\n' +
  '  Qué va en cada uno: Resumen = 3-5 frases. Puntos clave = viñetas. Decisiones = viñetas, o "Ninguna". ' +
  'Tareas pendientes = viñetas con responsable y fecha si se mencionaron. ' +
  'Seguimiento de sesiones anteriores = SOLO si se te dan reuniones anteriores (si no, omite esa sección entera): qué pendientes se resolvieron, cuáles siguen abiertos y qué cambió. ' +
  'Para la próxima llamada = preparación concreta: temas a retomar, preguntas que conviene hacer, datos o materiales a llevar. ' +
  'Cómo mejorar la próxima vez = 2-4 consejos prácticos, amables y concretos sobre las intervenciones de "Yo" (claridad, compromisos sin fecha, preguntas sin responder, oportunidades perdidas).\n' +
  '- "pendientes": tareas o temas que quedan abiertos (frases cortas).\n' +
  '- "proxima_llamada": qué preparar o retomar en la siguiente llamada (frases cortas).\n' +
  '- "aprendizajes": qué debe mejorar el usuario en sus intervenciones (frases cortas).\n' +
  '- "palabras_clave": 5-10 palabras clave del tema (nombres de productos, proyectos, clientes, tecnologías).';

/** Resume la reunión y extrae la memoria para las siguientes. `prior`: reuniones anteriores relacionadas, para dar continuidad. */
export async function summarize(s: Settings, m: Meeting, prior: Omit<Meeting, 'segments'>[] = [], history = ''): Promise<{ summary: string; followup?: Followup }> {
  let tr = m.segments.map((x) => `${x.source === 'me' ? 'Yo' : 'Otro'}: ${x.text}`).join('\n');
  const limit = s.llmProvider === 'gemini' ? 400000 : 14000; // Gemini admite reuniones enteras; la IA local, ~8k tokens
  if (tr.length > limit) tr = tr.slice(0, limit * 0.4) + '\n[...]\n' + tr.slice(-limit * 0.6);
  const system = SUMMARY_SYSTEM +
    (m.topic ? `\nTema de la reunión: ${m.topic}` : '') +
    (m.brief ? `\nFicha de la reunión (úsala para interpretar bien los términos y escribir bien los nombres propios):\n${m.brief}` : '') +
    (s.userContext ? `\nSobre el usuario: ${s.userContext}` : '');
  const user =
    (prior.length ? `Reuniones anteriores relacionadas (de la más afín a la menos):\n${history}\n\n` : 'No hay reuniones anteriores relacionadas.\n\n') +
    `Transcripción de esta reunión:\n${tr}`;
  let out = '';
  for await (const tok of generate(s, { kind: 'summary', system, messages: [{ role: 'user', content: user }], maxTokens: 3000, jsonSchema: SUMMARY_SCHEMA })) out += tok;
  const clean = (a: unknown) => (Array.isArray(a) ? a.map(String).map((x) => x.trim()).filter(Boolean).slice(0, 12) : []);
  try {
    const j = JSON.parse(out);
    return {
      summary: String(j.resumen ?? '').replace(/^(#{1,4}\s+[^(\n]+?)\s*\([^)\n]*\)\s*$/gm, '$1').trim(),
      followup: { pending: clean(j.pendientes), nextCall: clean(j.proxima_llamada), lessons: clean(j.aprendizajes), keywords: clean(j.palabras_clave) },
    };
  } catch {
    return { summary: out.trim() }; // el modelo no devolvió JSON válido: al menos se guarda el texto
  }
}
