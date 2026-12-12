export type Source = 'other' | 'me';

export interface Settings {
  language: 'auto' | 'es' | 'en';     // idioma de la otra persona
  myLanguage: 'auto' | 'es' | 'en';   // idioma de tu voz (fijarlo mejora la precisión si siempre hablas el mismo)
  whisperModel: string;      // archivo dentro de resources/models
  whisperThreads: number;
  llmProvider: 'gemini' | 'ollama'; // IA de sugerencias y resúmenes: Google Gemini (API) o local (Ollama)
  geminiModel: string;       // modelo de Gemini
  localFallback: boolean;    // si Gemini falla (sin clave, cuota agotada, sin internet) usar Ollama
  llmModel: string;          // modelo de Ollama
  ollamaUrl: string;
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
  redactPII: boolean;        // ocultar correos, teléfonos y números largos antes de enviar texto a Gemini
  redactNames: boolean;      // ocultar también los nombres de los participantes (los que les pongas y los del calendario)
  redactTerms: string;       // palabras a ocultar siempre, separadas por comas (clientes, proyectos confidenciales…)
  geminiDailyLimit: number;  // peticiones diarias de tu plan (para el contador de cuota)
  pauseOnFullscreen: boolean; // con un juego o una app a pantalla completa: pausar el fondo de cristal y los subtítulos provisionales
  calendarNotify: boolean;   // avisar antes de cada reunión del calendario
  calendarLeadMin: number;   // cuántos minutos antes
  notionParent: string;      // página de Notion donde exportar (enlace o id)
  autoUpdate: boolean;       // buscar e instalar actualizaciones automáticamente
  uiLang: 'en' | 'es';     // idioma de la interfaz (y de los resúmenes y documentos); inglés por defecto
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  myLanguage: 'auto',
  whisperModel: 'ggml-large-v3-turbo-q5_0.bin',
  whisperThreads: 2,
  llmProvider: 'gemini',
  geminiModel: 'gemini-3.5-flash-lite', // medido: ~0.7 s hasta la primera respuesta completa (3.1 Flash-Lite: 1.1-2 s)
  localFallback: true,
  llmModel: 'llama3.2:3b',
  ollamaUrl: 'http://127.0.0.1:11434',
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
  geminiDailyLimit: 1000,
  pauseOnFullscreen: true,
  calendarNotify: true,
  calendarLeadMin: 5,
  notionParent: '',
  autoUpdate: true,
  uiLang: 'en',
};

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
export interface DocMeta { id: string; title: string; subject: string; kind: DocKind; addedAt: number; words: number }
export interface PrepDoc extends DocMeta { text: string }

export type Level = 1 | 2 | 3;                       // básico · intermedio · avanzado
export type Cat = 'intro' | 'behavioral' | 'situational' | 'thinking' | 'closing' | 'docs' | 'custom';
export interface Question {
  id: string; level: Level; cat: Cat;
  src: 'bank' | 'docs' | 'custom';
  text: string;                  // la pregunta, en el idioma de práctica
  tip: string;                   // qué evalúa quien entrevista (idioma de la interfaz)
  outline: string;               // estructura de una buena respuesta (o tu respuesta modelo, si la diste)
  keys: string[];                // ideas que una buena respuesta suele tocar: "english|español|otra raíz"
  star: boolean;                 // pregunta de comportamiento: se evalúa con el método STAR
  from?: string;                 // documento del que sale (preguntas generadas o propias)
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

export interface EngineStatus {
  whisperBinary: boolean;
  whisperBackend?: string;
  whisperModel: boolean;
  /** IA de sugerencias: nombre visible, si está lista y, si no, por qué */
  ai: { label: string; ok: boolean; detail?: string };
  /** IA local de respaldo (solo si el proveedor es Gemini y el respaldo está activado) */
  fallback?: { label: string; ok: boolean };
  hasGeminiKey: boolean;
  /** de dónde sale la clave: guardada en Ajustes o en el archivo .env */
  keySource: 'ajustes' | 'env' | '';
}
