export type Source = 'other' | 'me';

// ---------- Proveedores de IA ----------
// Todos funcionan por API con tu propia clave. Hay tres «dialectos»: Gemini (la API de Google), Claude (la API Messages
// de Anthropic) y el de OpenAI (chat/completions), que hablan también Groq, OpenRouter, Mistral, DeepSeek, xAI, Together
// y Cerebras. Los modelos cambian a menudo: los de aquí son solo sugerencias de partida; Ajustes lee la lista real de
// tu cuenta y también admite escribir cualquier otro.
export type ProviderId = 'gemini' | 'anthropic' | 'openai' | 'groq' | 'openrouter' | 'mistral' | 'deepseek' | 'xai' | 'together' | 'cerebras';
export interface ProviderInfo {
  id: ProviderId;
  name: string;
  kind: 'gemini' | 'anthropic' | 'openai';
  /** URL base de la API (sin barra final) */
  base: string;
  /** página donde se crea la clave */
  keyUrl: string;
  /** variable del archivo .env (la clave guardada en Ajustes tiene prioridad) */
  env: string;
  model: string;
  models: string[];
  /** tiene un plan gratuito (límites por minuto y por día) */
  free: boolean;
  /** ruta que comprueba la clave sin gastar cuota (por defecto, la lista de modelos) */
  check?: string;
}
export const PROVIDERS: ProviderInfo[] = [
  { id: 'gemini', name: 'Google Gemini', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', keyUrl: 'https://aistudio.google.com/apikey', env: 'GEMINI_API_KEY',
    model: 'gemini-3.5-flash-lite', models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash'], free: true },
  { id: 'anthropic', name: 'Anthropic Claude', kind: 'anthropic', base: 'https://api.anthropic.com/v1', keyUrl: 'https://platform.claude.com/settings/keys', env: 'ANTHROPIC_API_KEY',
    model: 'claude-haiku-5-5', models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2'], free: false },
  { id: 'openai', name: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', env: 'OPENAI_API_KEY',
    model: 'gpt-5.4-mini', models: ['gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-4.1-mini', 'gpt-4o-mini'], free: false },
  { id: 'groq', name: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', env: 'GROQ_API_KEY',
    model: 'openai/gpt-oss-20b', models: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile'], free: true },
  { id: 'openrouter', name: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', env: 'OPENROUTER_API_KEY',
    model: 'openrouter/auto', models: ['openrouter/auto', 'openai/gpt-oss-20b'], free: true, check: '/key' },
  { id: 'mistral', name: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', env: 'MISTRAL_API_KEY',
    model: 'mistral-small-latest', models: ['mistral-small-latest', 'ministral-8b-latest', 'mistral-large-latest'], free: true },
  { id: 'deepseek', name: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com', keyUrl: 'https://platform.deepseek.com/api_keys', env: 'DEEPSEEK_API_KEY',
    model: 'deepseek-v4-flash', models: ['deepseek-v4-flash', 'deepseek-chat'], free: false },
  { id: 'xai', name: 'xAI Grok', kind: 'openai', base: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai', env: 'XAI_API_KEY',
    model: 'grok-4-fast-non-reasoning', models: ['grok-4-fast-non-reasoning', 'grok-4-fast-reasoning'], free: false },
  { id: 'together', name: 'Together AI', kind: 'openai', base: 'https://api.together.xyz/v1', keyUrl: 'https://api.together.ai/settings/api-keys', env: 'TOGETHER_API_KEY',
    model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'openai/gpt-oss-20b'], free: false },
  { id: 'cerebras', name: 'Cerebras', kind: 'openai', base: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai', env: 'CEREBRAS_API_KEY',
    model: 'llama3.1-8b', models: ['llama3.1-8b', 'gpt-oss-120b'], free: true },
];
export const isProvider = (id: unknown): id is ProviderId => PROVIDERS.some((p) => p.id === id);
/** El proveedor de un id (Gemini si no se reconoce). */
export const providerInfo = (id: unknown): ProviderInfo => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];

export interface Settings {
  language: 'auto' | 'es' | 'en';     // idioma de la otra persona
  myLanguage: 'auto' | 'es' | 'en';   // idioma de tu voz (fijarlo mejora la precisión si siempre hablas el mismo)
  whisperModel: string;      // archivo dentro de resources/models
  whisperThreads: number;
  llmProvider: ProviderId;   // proveedor de IA para sugerencias, traducción y resúmenes
  llmModel: string;          // modelo de ese proveedor
  llmModels: Record<string, string>; // el modelo que elegiste en cada proveedor (al volver a uno se recuerda)
  userContext: string;       // quién eres / de qué trata la reunión (mejora las sugerencias)
  suggestionsEnabled: boolean;
  micEnabled: boolean;
  overlayEnabled: boolean;
  hideOverlayFromCapture: boolean; // el overlay no aparece al compartir pantalla
  glassOpacity: number;      // 0-100: cuánto se tiñe el cristal (0 = lo más transparente)
  lowPower: boolean;         // modo ahorro: sin subtítulos provisionales, sin fondo desenfocado ni animaciones
  autoSummary: boolean;      // generar el resumen (y la memoria para la próxima llamada) al terminar la reunión
  diarization: boolean;      // distinguir a cada participante por su voz (Persona 1, Persona 2…)
  translateTo: 'off' | 'es' | 'en'; // traducción en vivo de lo que dice la otra parte
  redactPII: boolean;        // ocultar correos, teléfonos y números largos antes de enviar texto a la IA
  redactNames: boolean;      // ocultar también los nombres de los participantes (los que les pongas y los del calendario)
  redactTerms: string;       // palabras a ocultar siempre, separadas por comas (clientes, proyectos confidenciales…)
  dailyLimit: number;        // peticiones diarias de tu plan (para el contador de cuota)
  pauseOnFullscreen: boolean; // con un juego o una app a pantalla completa: pausar el fondo de cristal y los subtítulos provisionales
  calendarNotify: boolean;   // avisar antes de cada reunión del calendario
  calendarLeadMin: number;   // cuántos minutos antes
  notionParent: string;      // página de Notion donde exportar (enlace o id)
  autoUpdate: boolean;       // buscar e instalar actualizaciones automáticamente
  prepReminders: boolean;    // aviso diario de repaso (tarjetas y preguntas pendientes, cuenta atrás del examen)
  uiLang: 'en' | 'es';     // idioma de la interfaz (y de los resúmenes y documentos); inglés por defecto
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  myLanguage: 'auto',
  whisperModel: 'ggml-large-v3-turbo-q5_0.bin',
  whisperThreads: 2,
  llmProvider: 'gemini',
  llmModel: PROVIDERS[0].model, // medido: ~0.7 s hasta la primera respuesta completa (3.1 Flash-Lite: 1.1-2 s)
  llmModels: {},
  userContext: '',
  suggestionsEnabled: true,
  micEnabled: true,
  overlayEnabled: true,
  hideOverlayFromCapture: true,
  glassOpacity: 30,
  lowPower: false,
  autoSummary: true,
  diarization: true,
  translateTo: 'off',
  redactPII: true,
  redactNames: false,
  redactTerms: '',
  dailyLimit: 1000,
  pauseOnFullscreen: true,
  calendarNotify: true,
  calendarLeadMin: 5,
  notionParent: '',
  autoUpdate: true,
  prepReminders: true,
  uiLang: 'en',
};

/** Ajustes guardados de versiones anteriores → ajustes actuales. Desde la v7 no hay IA local: quien usaba Ollama pasa a
 *  Gemini (hay que añadir una clave), y el modelo de Gemini que se eligió se conserva. */
export function migrateSettings(saved: Record<string, any>): Settings {
  const from = Number(saved.schema) || 0;
  const merged: Settings = { ...DEFAULT_SETTINGS, ...saved };
  if (from < 6) {
    merged.whisperModel = DEFAULT_SETTINGS.whisperModel;
    merged.whisperThreads = DEFAULT_SETTINGS.whisperThreads;
  }
  if (from < 7) {
    const wasGemini = saved.llmProvider === 'gemini';
    merged.llmProvider = 'gemini';
    merged.llmModel = wasGemini && typeof saved.geminiModel === 'string' && saved.geminiModel ? saved.geminiModel : DEFAULT_SETTINGS.llmModel;
    if (typeof saved.geminiDailyLimit === 'number') merged.dailyLimit = saved.geminiDailyLimit;
  }
  for (const k of ['geminiModel', 'localFallback', 'ollamaUrl', 'geminiDailyLimit', 'schema']) delete (merged as any)[k];
  if (!isProvider(merged.llmProvider)) merged.llmProvider = 'gemini';
  if (typeof merged.llmModel !== 'string' || !merged.llmModel.trim()) merged.llmModel = providerInfo(merged.llmProvider).model;
  const models: Record<string, string> = {};
  if (merged.llmModels && typeof merged.llmModels === 'object') {
    for (const [k, v] of Object.entries(merged.llmModels)) if (isProvider(k) && typeof v === 'string' && v.trim()) models[k] = v.trim();
  }
  models[merged.llmProvider] = merged.llmModel;
  merged.llmModels = models;
  return merged;
}

/** t: cuándo se guardó · start/end: inicio y fin de la voz (ms desde el inicio de la reunión), para detectar pausas */
export interface Segment {
  id: string; t: number; source: Source; text: string; start?: number; end?: number;
  /** participante de la otra parte (1, 2, 3…), si la identificación por voz está activada */
  speaker?: number;
  /** traducción en vivo */
  tr?: string;
}

export interface Attendee { name: string; email?: string }

export interface Meeting {
  id: string;
  title: string;
  startedAt: number;
  endedAt?: number;
  segments: Segment[];
  summary?: string;
  /** tema escrito por el usuario antes o durante la reunión */
  topic?: string;
  /** ficha de contexto que la IA fue manteniendo (tema, contexto, glosario) */
  brief?: string;
  /** memoria para las próximas llamadas, extraída al resumir */
  followup?: Followup;
  /** reuniones anteriores que se usaron como contexto del resumen */
  relatedIds?: string[];
  /** nombres que diste a cada participante: { "1": "Juan", "2": "María" } */
  speakers?: Record<string, string>;
  /** asistentes y título del evento del calendario (si la reunión coincidió con uno) */
  attendees?: Attendee[];
  event?: string;
}

/** Lo que una reunión deja para las siguientes: se reutiliza en la ficha en vivo y en el resumen de la próxima sesión. */
export interface Followup {
  pending: string[];    // tareas y temas que quedaron abiertos
  nextCall: string[];   // qué preparar o retomar en la próxima llamada
  lessons: string[];    // qué mejorar en tus intervenciones
  keywords: string[];   // palabras clave del tema (para relacionar reuniones)
}

export interface CaptionEvent { id: string; source: Source; text: string; final: boolean; speaker?: number }
export interface TranslationEvent { id: string; text: string }
/** Consumo de Gemini del día (el plan gratuito se reinicia a medianoche, hora del Pacífico) */
export interface Usage { day: string; requests: number; tokens: number; limit: number; hidden: number }
export interface UpcomingEvent { uid: string; title: string; start: number; end: number; attendees: Attendee[]; pending: string[] }
export interface SetupProgress { step: string; label: string; got?: number; total?: number; done?: boolean; error?: string }
/** items: lista (parcial o final) que reemplaza a la anterior · pending: se está generando una nueva (la anterior se atenúa, no se borra) · clear: vaciar */
export interface SuggestionsEvent { forId: string; items?: string[]; done: boolean; pending?: boolean; clear?: boolean }

// ---------- Preparación: entrevistas y estudio (sin IA: banco de preguntas, reglas y tus documentos) ----------
/** cv · job: tu CV y la oferta · iq: banco de preguntas de entrevista propio · notes · qa · assignment: material de estudio */
export type DocKind = 'notes' | 'qa' | 'assignment' | 'cv' | 'job' | 'iq';
/** Pestaña de práctica: cada una tiene su sesión (los documentos que añades en ella solo se usan en esa sesión). */
export type PrepTab = 'interview' | 'study' | 'teach' | 'coach';
export interface DocMeta {
  id: string; title: string; subject: string; kind: DocKind; addedAt: number; words: number;
  /** Pestaña y sesión en que se añadió. Sin ellas: documento de antes de las sesiones (vale en la primera sesión de cada pestaña). */
  tab?: PrepTab; session?: string;
}
export interface PrepDoc extends DocMeta { text: string }

export type Level = 1 | 2 | 3;                       // básico · intermedio · avanzado
export type Cat = 'intro' | 'behavioral' | 'situational' | 'thinking' | 'closing' | 'meeting' | 'docs' | 'custom';
export interface Question {
  id: string; level: Level; cat: Cat;
  src: 'bank' | 'docs' | 'custom';
  text: string;                  // la pregunta, en el idioma de práctica
  tip: string;                   // qué evalúa quien entrevista (idioma de la interfaz)
  outline: string;               // estructura de una buena respuesta (o tu respuesta modelo, si la diste)
  keys: string[];                // ideas que una buena respuesta suele tocar: "english|español|otra raíz"
  star: boolean;                 // pregunta de comportamiento: se evalúa con el método STAR
  from?: string;                 // documento del que sale (preguntas generadas o propias)
  ref?: string;                  // clave que no depende del idioma (preguntas generadas): sirve para volver a pedirla en el otro idioma
}
export interface Check { id: string; ok: boolean; points: number; max: number; msg: string }
export interface Feedback {
  score: number; words: number; sentences: number; numbers: number;
  checks: Check[];
  hits: string[]; misses: string[];      // ideas tocadas y por tocar
  hedges: string[];
  star?: { s: boolean; t: boolean; a: boolean; r: boolean };
}
export interface Attempt { t: number; qid: string; level: Level; cat: Cat; score: number; grade: 0 | 1 | 2 | 3 }
export interface InterviewStats {
  due: number; fresh: number; total: number; answered: number; streak: number;
  byLevel: Record<string, { n: number; avg: number }>;
  byCat: Record<string, { n: number; avg: number }>;
  recent: number[];
}
export interface SkillHit { name: string; n: number }
export interface GapReport { matched: SkillHit[]; missing: SkillHit[]; extra: string[]; keywords: { have: string[]; lack: string[] } }

export interface Card {
  id: string; type: 'def' | 'cloze' | 'qa' | 'topic';
  front: string; back: string;
  short?: string;                // respuesta corta (para los cuestionarios)
  hint?: string;
  docId: string; doc: string; subject: string; section: string;
  status?: 'new' | 'due' | 'later';
}
export interface QuizItem { id: string; cardId: string; kind: 'def' | 'cloze'; prompt: string; options: string[]; answer: number; source: string; explain: string }
export interface Passage { docId: string; doc: string; subject: string; heading: string; snippet: string; text: string; score: number }
export interface AssignItem { n: string; text: string; verb: string; shape: string[]; ideas: string[]; passages: Passage[] }
export interface Coverage { hit: string[]; miss: string[]; pct: number; words: number }
export interface StudyStats { due: number; fresh: number; total: number; subjects: string[] }

// ---------- Enseñar: plan de clase a partir de TUS apuntes (sin IA) ----------
export type Audience = 'beginners' | 'general' | 'advanced';
export interface LessonTopic { id: string; docId: string; doc: string; subject: string; heading: string; words: number }
export interface LessonStep { minutes: number; phase: string; points: string[] }
export interface LessonPlan {
  title: string; subject: string; minutes: number; audience: Audience;
  objectives: string[];
  steps: LessonStep[];
  vocabulary: { term: string; def: string }[];
  checks: { q: string; a: string }[];                                          // preguntas para hacer durante la clase, con su respuesta según tus apuntes
  exit: { q: string; options: string[]; answer: number; explain: string }[];   // ticket de salida
  studentQs: string[];                                                          // preguntas que suelen hacer los alumnos
  homework: string[];
  sources: string[];
  ideas: string[];                                                              // ideas clave para ensayar la explicación
  fit: { words: number; spoken: number; direct: number; verdict: 'ok' | 'long' | 'short' };
}

// ---------- Entrenador de reuniones: tus hábitos al hablar, medidos en tus propias transcripciones ----------
export interface CoachStats {
  minutes: number;                    // duración de la reunión
  words: number;                      // palabras tuyas
  talkShare: number;                  // % del tiempo de voz que fue tuyo (0-100)
  wpm: number;                        // palabras por minuto mientras hablabas
  turns: number;
  longest: number;                    // tu intervención más larga seguida, en segundos
  questions: number;                  // preguntas que hiciste
  fillers: number;                    // muletillas por cada 100 palabras
  fillerList: string[];
  hedges: number;                     // palabras que suavizan o restan seguridad, por cada 100 palabras
  interrupted: number;                // veces que empezaste a hablar antes de que terminara la otra persona
  commitments: number;                // compromisos que adquiriste ("yo lo hago", "I'll send")
  dated: number;                      // de ellos, cuántos con fecha o plazo
  closing: boolean;                   // cerraste con un resumen o próximos pasos
  others: boolean;                    // hablaron más personas además de ti
}
export interface CoachTips { good: string[]; work: string[] }
export interface CoachRow { id: string; title: string; startedAt: number; stats: CoachStats; tips: CoachTips }
export interface CoachOverview { meetings: CoachRow[]; habits: CoachTips; skipped: number }
export interface AgendaPlan {
  title: string; minutes: number;
  items: { minutes: number; title: string; note: string }[];
  opening: string[]; questions: string[]; roles: string[]; closing: string[];
}

export interface EngineStatus {
  whisperBinary: boolean;
  whisperBackend?: string;
  whisperModel: boolean;
  /** IA de sugerencias: nombre visible, si está lista y, si no, por qué */
  ai: { label: string; ok: boolean; detail?: string };
  /** hay una clave del proveedor elegido (guardada en Ajustes o en .env); la clave en sí nunca llega a la interfaz */
  hasKey: boolean;
  keySource: KeySource;
}
/** de dónde sale una clave: guardada en Ajustes (cifrada) o en el archivo .env */
export type KeySource = 'ajustes' | 'env' | '';
/** Estado de la clave de un proveedor y, si se pidió, si el proveedor la acepta. Nunca contiene la clave. */
export interface KeyState { has: boolean; source: KeySource; ok?: boolean; detail?: string; models?: string[]; suggested?: string }
