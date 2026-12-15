// Ayudas con IA de Entrevista y Estudio. Solo se usan cuando el usuario las pide con un botón: lo demás de esas pestañas
// funciona sin IA. Lo que se envía al proveedor pasa por la misma ocultación de datos sensibles que el resto de la app.
import type { Question, Settings } from '../shared';
import { generate, type GenReq } from './ai';

export interface Example { label: string; text: string }
type L = 'en' | 'es';

const EXAMPLES_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array', minItems: 3, maxItems: 3,
      items: { type: 'object', properties: { label: { type: 'string' }, text: { type: 'string' } }, required: ['label', 'text'] },
    },
  },
  required: ['answers'],
};

const EX = {
  en: {
    sys: 'You are a friendly interview coach. Write 3 different example answers the candidate could SAY out loud to the question.\n' +
      'Answers:\n' +
      '1. label "Short": 40-60 words, the key idea plus one concrete detail.\n' +
      '2. label "Complete": 90-150 words, following the structure given (STAR for behavioural questions), with one number or concrete result.\n' +
      '3. label "Little experience": 60-110 words, for a student or a first job: use studies, internships, projects or volunteering.\n' +
      'Rules: first person, natural spoken language, no clichés. Never invent facts about the candidate: use only facts from the CV if it is given; ' +
      'otherwise write placeholders in square brackets for what the candidate must fill in, e.g. [company], [number]. Always answer in English. Return JSON.',
    q: 'Question', tip: 'What the interviewer looks for', out: 'Structure of a strong answer', cv: 'Candidate CV (use only facts that appear here)', job: 'Job posting',
  },
  es: {
    sys: 'Eres un preparador de entrevistas cercano. Escribe 3 respuestas de ejemplo distintas que el candidato podría DECIR en voz alta a la pregunta.\n' +
      'Respuestas:\n' +
      '1. etiqueta "Breve": 40-60 palabras, la idea clave y un detalle concreto.\n' +
      '2. etiqueta "Completa": 90-150 palabras, con la estructura indicada (STAR si es de comportamiento) y una cifra o un resultado concreto.\n' +
      '3. etiqueta "Con poca experiencia": 60-110 palabras, para un estudiante o un primer empleo: usa estudios, prácticas, proyectos o voluntariado.\n' +
      'Reglas: primera persona, lenguaje hablado natural, sin frases hechas. Nunca inventes datos del candidato: usa solo hechos del CV si se da; ' +
      'si no, escribe entre corchetes lo que el candidato debe completar, p. ej. [empresa], [cifra]. Responde siempre en español. Devuelve JSON.',
    q: 'Pregunta', tip: 'Qué busca quien entrevista', out: 'Estructura de una buena respuesta', cv: 'CV del candidato (usa solo hechos que aparezcan aquí)', job: 'Oferta de trabajo',
  },
};

/** Lo que se envía para pedir respuestas de ejemplo (aparte, para poder probarlo sin red). */
export function examplesRequest(q: Question, lang: L, ctx: { cv?: string; job?: string } = {}): GenReq {
  const t = EX[lang];
  const parts = [`${t.q}: ${q.text}`, `${t.tip}: ${q.tip}`, `${t.out}: ${q.outline}`];
  if (ctx.job) parts.push(`${t.job}:\n${ctx.job.slice(0, 4000)}`);
  if (ctx.cv) parts.push(`${t.cv}:\n${ctx.cv.slice(0, 4000)}`);
  return { kind: 'tutor', system: t.sys, messages: [{ role: 'user', content: parts.join('\n\n') }], maxTokens: 1400, jsonSchema: EXAMPLES_SCHEMA };
}

/** Lee la respuesta del modelo: JSON {answers:[{label,text}]} (tolera texto alrededor). */
export function parseExamples(raw: string): Example[] {
  const tryParse = (s: string) => { try { return JSON.parse(s) as { answers?: unknown }; } catch { return null; } };
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  const obj = tryParse(raw) ?? (a >= 0 && b > a ? tryParse(raw.slice(a, b + 1)) : null);
  const list = Array.isArray(obj?.answers) ? obj!.answers as { label?: unknown; text?: unknown }[] : [];
  return list.map((x) => ({ label: String(x?.label ?? '').trim().slice(0, 40), text: String(x?.text ?? '').trim().slice(0, 2000) })).filter((x) => x.text).slice(0, 3);
}

export async function exampleAnswers(s: Settings, q: Question, lang: L, ctx: { cv?: string; job?: string } = {}): Promise<Example[]> {
  let out = '';
  for await (const tok of generate(s, examplesRequest(q, lang, ctx))) out += tok;
  return parseExamples(out);
}

// ---------- Estudio: explicar con palabras sencillas lo que dicen TUS apuntes ----------
const EXPLAIN = {
  en: 'You are a patient tutor. Explain the answer to the student\'s question in simple words, using ONLY the excerpts from their notes. ' +
    'Start with a one-sentence answer, then explain it in 2-4 short sentences, then give one everyday example or comparison. ' +
    'Cite the excerpt numbers in square brackets, e.g. [1]. If the excerpts do not answer the question, say so and do not invent. Answer in English.',
  es: 'Eres un tutor paciente. Explica la respuesta a la pregunta del estudiante con palabras sencillas, usando SOLO los fragmentos de sus apuntes. ' +
    'Empieza con una respuesta de una frase, luego explícala en 2-4 frases cortas y termina con un ejemplo o una comparación de la vida diaria. ' +
    'Cita los números de los fragmentos entre corchetes, p. ej. [1]. Si los fragmentos no responden la pregunta, dilo y no inventes. Responde en español.',
};

export function explainRequest(question: string, excerpts: string[], lang: L): GenReq {
  const label = lang === 'es' ? 'Fragmentos de mis apuntes' : 'Excerpts from my notes';
  const ask = lang === 'es' ? 'Pregunta' : 'Question';
  const user = `${label}:\n\n${excerpts.map((x, i) => `[${i + 1}] ${x.slice(0, 1500)}`).join('\n\n')}\n\n${ask}: ${question}`;
  return { kind: 'tutor', system: EXPLAIN[lang], messages: [{ role: 'user', content: user }], maxTokens: 700 };
}

export async function explainNotes(s: Settings, question: string, excerpts: string[], lang: L): Promise<string> {
  let out = '';
  for await (const tok of generate(s, explainRequest(question, excerpts, lang))) out += tok;
  return out.trim();
}
