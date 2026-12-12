import type { Attendee, Followup, Meeting, Settings } from '../shared';
import { generate, type Msg } from './ai';
import { currentTurn, detectLang, partialStrings, speakerName, type TurnSeg } from './text';
import { getLang } from '../i18n';

/** Cuánta transcripción cabe en una sola petición, según el proveedor (caracteres, con margen). Los modelos de Gemini, Claude y
 *  OpenAI admiten reuniones enteras; los demás tienen contextos más cortos o dependen del modelo elegido. */
const CTX_CHARS: Partial<Record<Settings['llmProvider'], number>> = {
  gemini: 400000, anthropic: 400000, openai: 400000, xai: 400000, mistral: 300000, deepseek: 250000, groq: 250000, together: 250000, openrouter: 120000, cerebras: 60000,
};

export { currentTurn };

const REPLIES_SCHEMA = {
  type: 'object',
  properties: { replies: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 } },
  required: ['replies'],
};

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

// ---------- Ficha de la reunión (memoria del contexto) ----------
export interface MeetingCtx {
  topic?: string;
  brief?: string;
  /** pendientes y notas de reuniones anteriores relacionadas */
  history?: string;
  /** nombres que el usuario dio a cada participante ("1" → "Juan") */
  names?: Record<string, string>;
  /** asistentes del evento del calendario */
  attendees?: Attendee[];
}

// La ficha, el resumen y las respuestas sobre tus reuniones se escriben en el idioma de la interfaz (getLang()).
const BRIEF_SYSTEM_EN =
  'You maintain the BRIEF of an ongoing meeting so another assistant understands what is being discussed and suggests replies consistent with the conversation.\n' +
  'Return ONLY the brief, in English, with this exact format:\n' +
  'TOPIC: <one line with the topic and domain>\n' +
  'CONTEXT: <2-3 sentences: what is being discussed now, the goal and the problems or decisions mentioned>\n' +
  'GLOSSARY:\n- <Correctly spelled term>: <what it is in THIS context, in a few words>\n' +
  'OPEN ITEMS: <open questions or topics, or "none">\n' +
  'Rules:\n' +
  '- Identify the domain (e.g., software development, sales, healthcare) and define proper nouns, products, tools, acronyms and jargon AS THEY ARE USED in the meeting.\n' +
  '- If a term matches a common word or is a name you do not know, interpret it according to the domain and verify it with search if you have it.\n' +
  '- Automatic transcription misspells proper nouns (split with hyphens, lowercase or similar-sounding): spell them correctly in the glossary.\n' +
  '- Keep what is useful from the previous brief and update it with what is new. At most 8 terms and 900 characters in total. Do not invent facts.';

const BRIEF_SYSTEM_ES =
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
export async function updateBrief(s: Settings, ctx: MeetingCtx, recent: TurnSeg[]): Promise<string> {
  const lines = recent.map((x) => `${speakerName(x, ctx.names)}: ${x.text}`).join('\n').slice(-4000);
  const en = getLang() === 'en';
  const user = en
    ? `Topic given by the user: ${ctx.topic || '(none)'}\n` +
      (ctx.attendees?.length ? `Attendees (calendar): ${ctx.attendees.map((a) => a.name).join(', ')}\n` : '') +
      (ctx.history ? `\nRelated earlier meetings (for continuity; include under OPEN ITEMS whatever is still open):\n${ctx.history}\n` : '') +
      (s.userContext ? `About the user: ${s.userContext}\n` : '') +
      `\nPrevious brief:\n${ctx.brief || '(none yet)'}\n\nRecent transcript:\n${lines || '(nothing said yet)'}\n\nReturn the updated brief.`
    : `Tema indicado por el usuario: ${ctx.topic || '(no indicado)'}\n` +
      (ctx.attendees?.length ? `Asistentes (calendario): ${ctx.attendees.map((a) => a.name).join(', ')}\n` : '') +
      (ctx.history ? `\nReuniones anteriores relacionadas (para dar continuidad; incluye en PENDIENTE lo que siga abierto):\n${ctx.history}\n` : '') +
      (s.userContext ? `Sobre el usuario: ${s.userContext}\n` : '') +
      `\nFicha anterior:\n${ctx.brief || '(ninguna todavía)'}\n\nTranscripción reciente:\n${lines || '(aún no se ha hablado)'}\n\nDevuelve la ficha actualizada.`;
  const system = en ? BRIEF_SYSTEM_EN : BRIEF_SYSTEM_ES;
  const run = async (search: boolean) => {
    let out = '';
    for await (const t of generate(s, { kind: 'brief', system, messages: [{ role: 'user', content: user }], maxTokens: 600, search })) out += t;
    return out.trim();
  };
  let out: string;
  try { out = await run(s.llmProvider === 'gemini'); }
  catch { out = await run(false); } // búsqueda sin cuota o no disponible: la ficha se hace igual, sin buscar
  return out.replace(/^```\w*\n?|```$/g, '').trim().slice(0, 1400);
}

/** Términos del glosario de la ficha (para enseñarle a Whisper cómo se escriben). */
export function briefTerms(brief: string): string[] {
  const g = brief.split(/\n\s*(?:GLOSARIO|GLOSSARY)\s*:/i)[1]?.split(/\n\s*(?:PENDIENTE|OPEN ITEMS)\s*:/i)[0] ?? '';
  return g.split('\n').map((l) => l.match(/^\s*[-*•]\s*\**([^:*]{2,40})\**\s*:/)?.[1]?.trim() ?? '').filter(Boolean).slice(0, 8);
}

/** Emite la lista parcial de sugerencias mientras el modelo escribe (streaming). */
export async function suggest(
  s: Settings,
  transcript: TurnSeg[],
  ctx: MeetingCtx,
  onUpdate: (items: string[]) => void,
  signal: AbortSignal,
) {
  const { texts: turn, start, speaker } = currentTurn(transcript);
  if (!turn.length) return;
  let said = turn.join(' ');
  if (said.length > 450) said = '…' + said.slice(-450);
  const t = T[detectLang(said)];
  // Más historial que antes (24 intervenciones, ~3000 caracteres): el hilo de la reunión importa para no salirse del tema
  const prior = transcript.slice(0, start).slice(-24);
  let convo = prior.map((x) => `${speakerName(x, ctx.names, t.me, t.other)}: ${x.text}`).join('\n');
  // con varios participantes, se indica quién hizo la pregunta (la respuesta se dirige a esa persona)
  const who = speaker ? speakerName({ source: 'other', speaker }, ctx.names, t.me, t.other) : '';
  if (convo.length > 3000) convo = '…' + convo.slice(-3000);
  const userMsg = (q: string, hist = '', by = '') => `${hist ? `${t.ctx}:\n${hist}\n\n` : ''}${t.said}${by ? ` (${by})` : ''}:\n"${q}"\n\n${t.ask}`;
  const system = t.sys + (s.userContext ? `\n${t.about}: ${s.userContext}` : '') +
    (ctx.topic ? `\n\n${t.topic}: ${ctx.topic}` : '') +
    (ctx.brief ? `\n\n${t.brief}:\n${ctx.brief}` : '') +
    `\n\n${t.rules}`;
  const messages: Msg[] = [
    { role: 'user', content: userMsg(t.shot.q) },
    { role: 'assistant', content: JSON.stringify({ replies: t.shot.a }) },
    { role: 'user', content: userMsg(said, convo, who) },
  ];
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const example = new Set(t.shot.a.map(norm));
  let text = '';
  // 220 tokens de margen: con menos, la segunda respuesta podía quedar cortada a mitad de frase.
  for await (const tok of generate(s, { kind: 'suggest', system, messages, maxTokens: 220, jsonSchema: REPLIES_SCHEMA }, signal)) {
    text += tok;
    // si el modelo copia el ejemplo del prompt en vez de contestar, esa respuesta se descarta
    onUpdate(partialStrings(text).filter((x) => !example.has(norm(x))));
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

// Las claves del JSON se quedan en español en los dos idiomas (es solo el formato interno).
const SUMMARY_SYSTEM_EN =
  'You are an assistant that writes meeting notes and prepares the user ("Me") for their next calls. ' +
  'Write in English (keep proper nouns and quotes as they were said). Do not invent facts: if something was not said, leave it out.\n' +
  'Return JSON with:\n' +
  '- "resumen": Markdown. Use EXACTLY these headings, in this order, without adding anything to them:\n' +
  '  ## Summary\n  ## Key points\n  ## Decisions\n  ## Open tasks\n  ## Follow-up on earlier sessions\n  ## For the next call\n  ## How to improve next time\n' +
  '  What goes in each: Summary = 3-5 sentences. Key points = bullets. Decisions = bullets, or "None". ' +
  'Open tasks = bullets with owner and date if they were mentioned. ' +
  'Follow-up on earlier sessions = ONLY if you are given earlier meetings (otherwise omit the whole section): which open items were resolved, which are still open and what changed. ' +
  'For the next call = concrete preparation: topics to pick up, questions worth asking, data or materials to bring. ' +
  'How to improve next time = 2-4 practical, kind and concrete tips about "Me"\'s contributions (clarity, commitments without a date, unanswered questions, missed opportunities).\n' +
  '- "pendientes": tasks or topics that remain open (short phrases).\n' +
  '- "proxima_llamada": what to prepare or pick up in the next call (short phrases).\n' +
  '- "aprendizajes": what the user should improve in their contributions (short phrases).\n' +
  '- "palabras_clave": 5-10 keywords for the topic (names of products, projects, clients, technologies).';

const SUMMARY_SYSTEM_ES =
  'Eres un asistente que redacta notas de reuniones y prepara al usuario ("Yo") para sus próximas llamadas. ' +
  'Escribe en español (conserva los nombres propios y las citas tal como se dijeron). No inventes datos: si algo no se dijo, no lo pongas.\n' +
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
  const en = getLang() === 'en';
  let tr = m.segments.map((x) => `${speakerName(x, m.speakers, en ? 'Me' : 'Yo', en ? 'Other' : 'Otro')}: ${x.text}`).join('\n');
  const limit = CTX_CHARS[s.llmProvider] ?? 120000; // cuánta transcripción cabe en el contexto del modelo (en caracteres; el resto se resume por los extremos)
  if (tr.length > limit) tr = tr.slice(0, limit * 0.4) + '\n[...]\n' + tr.slice(-limit * 0.6);
  const people = m.attendees?.map((a) => a.name).join(', ');
  const system = en
    ? SUMMARY_SYSTEM_EN +
      (m.topic ? `\nMeeting topic: ${m.topic}` : '') +
      (people ? `\nAttendees according to the calendar: ${people}. If the conversation makes it clear who each "Person N" is (e.g., someone calls them by name), use their name.` : '') +
      (m.brief ? `\nMeeting brief (use it to interpret terms correctly and spell proper nouns right):\n${m.brief}` : '') +
      (s.userContext ? `\nAbout the user: ${s.userContext}` : '')
    : SUMMARY_SYSTEM_ES +
      (m.topic ? `\nTema de la reunión: ${m.topic}` : '') +
      (people ? `\nAsistentes según el calendario: ${people}. Si la conversación deja claro quién es cada "Persona N" (p. ej., alguien la llama por su nombre), usa su nombre.` : '') +
      (m.brief ? `\nFicha de la reunión (úsala para interpretar bien los términos y escribir bien los nombres propios):\n${m.brief}` : '') +
      (s.userContext ? `\nSobre el usuario: ${s.userContext}` : '');
  const user = en
    ? (prior.length ? `Related earlier meetings (most to least related):\n${history}\n\n` : 'There are no related earlier meetings.\n\n') + `Transcript of this meeting:\n${tr}`
    : (prior.length ? `Reuniones anteriores relacionadas (de la más afín a la menos):\n${history}\n\n` : 'No hay reuniones anteriores relacionadas.\n\n') + `Transcripción de esta reunión:\n${tr}`;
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

// ---------- Traducción en vivo ----------
const TR_SCHEMA = { type: 'object', properties: { t: { type: 'array', items: { type: 'string' } } }, required: ['t'] };

/** Traduce varias frases de una vez (una sola petición para varias líneas: ahorra cuota). Mantiene nombres propios. */
export async function translate(s: Settings, texts: string[], to: 'es' | 'en', glossary: string[] = [], signal?: AbortSignal): Promise<string[]> {
  const lang = to === 'es' ? 'español' : 'inglés';
  const system =
    `Traduces subtítulos de una reunión en vivo al ${lang}. Traducción natural y fiel, como se habla; no resumas ni añadas nada. ` +
    'Conserva nombres propios, productos y términos técnicos tal cual' + (glossary.length ? ` (${glossary.join(', ')})` : '') + '. ' +
    'Devuelve JSON {"t": [...]} con una traducción por cada frase, en el mismo orden.';
  let out = '';
  const user = texts.map((x, i) => `${i + 1}. ${x}`).join('\n');
  for await (const tok of generate(s, { kind: 'translate', system, messages: [{ role: 'user', content: user }], maxTokens: 120 + texts.join(' ').length, jsonSchema: TR_SCHEMA }, signal)) out += tok;
  const arr = partialStrings(out, texts.length);
  return texts.map((_, i) => arr[i] ?? '');
}

// ---------- Preguntar a tus reuniones ----------
const ASK_SYSTEM_EN =
  'You answer the user\'s ("Me") questions about THEIR past meetings, using ONLY the excerpts you are given (transcripts, ' +
  'summaries and notes). Rules:\n' +
  '- Answer in the language of the question, directly and briefly (2-6 sentences or bullets).\n' +
  '- Cite sources with their number in square brackets, e.g. [2], right after each fact.\n' +
  '- If the excerpts do not contain the answer, say so clearly ("I can\'t find it in your meetings") and suggest what to search for. Do not invent.\n' +
  '- If meetings contradict each other, give the most recent one and mention the change.';

const ASK_SYSTEM_ES =
  'Respondes preguntas del usuario ("Yo") sobre SUS reuniones pasadas, usando SOLO los fragmentos que se te dan (transcripciones, ' +
  'resúmenes y notas). Reglas:\n' +
  '- Responde en el idioma de la pregunta, de forma directa y breve (2-6 frases o viñetas).\n' +
  '- Cita las fuentes con su número entre corchetes, p. ej. [2], justo después de cada dato.\n' +
  '- Si los fragmentos no contienen la respuesta, dilo claramente ("No lo encuentro en tus reuniones") y sugiere qué buscar. No inventes.\n' +
  '- Si hay datos contradictorios entre reuniones, indica el más reciente y menciona el cambio.';

export async function ask(s: Settings, question: string, context: string): Promise<string> {
  let out = '';
  const en = getLang() === 'en';
  const user = en ? `Excerpts from my meetings:\n\n${context}\nQuestion: ${question}` : `Fragmentos de mis reuniones:\n\n${context}\nPregunta: ${question}`;
  for await (const tok of generate(s, { kind: 'ask', system: en ? ASK_SYSTEM_EN : ASK_SYSTEM_ES, messages: [{ role: 'user', content: user }], maxTokens: 900 })) out += tok;
  return out.trim();
}
