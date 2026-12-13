// Idioma de la interfaz: inglés (por defecto) o español. El texto en inglés del código ES la clave: T('Start meeting')
// devuelve "Iniciar reunión" con la interfaz en español y el propio texto en inglés si no. Las variables van entre llaves:
// T('In {n} min: {title}', { n: 5, title }). Lo usan el proceso principal y la interfaz (cada uno fija su idioma).

import { PREP_ES } from './i18n-prep';

export type Lang = 'en' | 'es';
let lang: Lang = 'en';

export const setLang = (l: string | undefined) => { lang = l === 'es' ? 'es' : 'en'; };
export const getLang = (): Lang => lang;
/** Idioma para fechas (toLocaleString) según la interfaz. */
export const locale = () => (lang === 'es' ? 'es' : 'en');

export function T(en: string, vars?: Record<string, string | number>): string {
  const s = lang === 'es' ? ES[en] ?? en : en;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** ¿Hay traducción para este texto? (lo usa la prueba que comprueba que no falte ninguna). */
export const hasSpanish = (en: string) => en in ES;

// ---------- Traducir lo que ya está pintado ----------
// Al cambiar el idioma, lo que la interfaz pintó antes (tarjetas, chips, botones, mensajes…) sigue en el idioma anterior.
// translateRendered() devuelve ese mismo texto en el idioma nuevo si es una frase del diccionario (también con huecos {n}),
// o null si no lo es (contenido del usuario, números…). Sirve en los dos sentidos: inglés → español y español → inglés.
interface Tpl { re: RegExp; fill: (m: RegExpExecArray) => string }
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
let back: Map<string, string> | null = null;       // español → inglés (solo las que no son ambiguas)
let templates: { es: Tpl[]; en: Tpl[] } | null = null;

function compile(src: string, dst: string): Tpl {
  const names: string[] = [];
  const re = new RegExp('^' + src.split(/\{(\w+)\}/).map((p, i) => (i % 2 ? (names.push(p), '(.+?)') : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('') + '$', 's');
  return { re, fill: (m) => dst.replace(/\{(\w+)\}/g, (x, k: string) => { const i = names.indexOf(k); return i < 0 ? x : m[i + 1]; }) };
}

function buildRendered() {
  back = new Map();
  const ambiguous = new Set<string>();
  const es: [number, Tpl][] = [], en: [number, Tpl][] = [];
  for (const [k, v] of Object.entries(ES)) {
    if (k.includes('<') || v.includes('<')) continue;                    // frases con HTML: se pintan enteras, no por nodos de texto
    if (/\{\w+\}/.test(k)) {
      const w = k.replace(/\{\w+\}/g, '').trim().length;                  // más texto fijo = más específica: se prueba antes
      if (w < 3) continue;                                                // «{n}» casi solo: encajaría con cualquier cosa
      es.push([w, compile(squash(k), squash(v))]);
      if (/\{\w+\}/.test(v)) en.push([v.replace(/\{\w+\}/g, '').length, compile(squash(v), squash(k))]);
    } else {
      const sv = squash(v);
      if (back.has(sv) && back.get(sv) !== squash(k)) ambiguous.add(sv); else back.set(sv, squash(k));
    }
  }
  for (const a of ambiguous) back.delete(a);
  const sorted = (a: [number, Tpl][]) => a.sort((x, y) => y[0] - x[0]).map((x) => x[1]);
  templates = { es: sorted(es), en: sorted(en) };
}

export function translateRendered(text: string, to: Lang): string | null {
  const t = squash(text);
  if (!t || !/\p{L}/u.test(t)) return null;
  if (!back || !templates) buildRendered();
  const exact = to === 'es' ? (own(ES, t) ? squash(ES[t]) : undefined) : back!.get(t);
  if (exact !== undefined) return exact === t ? null : exact;
  for (const x of templates![to]) {
    const m = x.re.exec(t);
    if (m) { const r = x.fill(m); return r === t ? null : r; }
  }
  return null;
}

export const ES: Record<string, string> = {
  ...PREP_ES,
  // ---------- Ventana y navegación ----------
  'Keep on top': 'Mantener siempre visible',
  'Mini mode (Ctrl+Shift+M)': 'Modo mini (Ctrl+Shift+M)',
  'Back to full view (Ctrl+Shift+M)': 'Volver a la vista completa (Ctrl+Shift+M)',
  'Minimize': 'Minimizar',
  'Maximize': 'Maximizar',
  'Close': 'Cerrar',
  'Live': 'En vivo',
  'Meetings': 'Reuniones',
  'Settings': 'Ajustes',
  'Engines': 'Motores',
  'Subtitle Copilot · drag to move': 'Subtitle Copilot · arrastra para mover',

  // ---------- En vivo ----------
  'Live meeting': 'Reunión en vivo',
  'Ready to listen. Press start and speak or play a call.': 'Lista para escuchar. Pulsa iniciar y habla o reproduce una llamada.',
  'Meeting topic (optional): e.g. Antigravity, programming with AI agents': 'Tema de la reunión (opcional): p. ej. Antigravity, programar con agentes de IA',
  'Start meeting': 'Iniciar reunión',
  'Stop and save': 'Detener y guardar',
  'Retry': 'Reintentar',
  'Retrying…': 'Reintentando…',
  'Live captions': 'Subtítulos en vivo',
  'Captions will appear here': 'Los subtítulos aparecerán aquí',
  'Reply suggestions': 'Sugerencias de respuesta',
  'Copy suggestion 1 or 2 from any app (also Ctrl+1 / Ctrl+2 inside this window)': 'Copiar la sugerencia 1 o 2 desde cualquier app (también Ctrl+1 / Ctrl+2 dentro de esta ventana)',
  'AI': 'IA',
  "When the other person speaks, I'll suggest what to reply": 'Cuando la otra persona hable, te sugeriré qué responder',
  'Starting engines…': 'Iniciando motores…',
  'Listening… captions appear as people speak.': 'Escuchando… los subtítulos aparecen mientras se habla.',
  'Meeting saved. Generating the summary and notes for the next call…': 'Reunión guardada. Generando el resumen y las notas para la próxima llamada…',
  'Stopped.': 'Detenida.',
  'Summary ready, with notes for the next call (Meetings tab).': 'Resumen listo, con notas para la próxima llamada (pestaña Reuniones).',
  'Participants:': 'Participantes:',
  'Type their name: it will be used in captions, suggestions and the summary': 'Escribe su nombre: se usará en los subtítulos, las sugerencias y el resumen',
  'Done. Waiting for the other person…': 'Listo. Esperando a la otra persona…',
  'COPY': 'COPIAR',
  'COPIED!': '¡COPIADO!',
  'Thinking…': 'Pensando…',
  'You': 'Tú',
  'Me': 'Yo',
  'Other person': 'Otra persona',
  'Person {n}': 'Persona {n}',
  'AI unavailable': 'IA no disponible',
  'The speech engine is missing: it downloads on first run (progress on «Live»).': 'Falta el motor de voz: se descarga solo la primera vez (progreso en «En vivo»).',
  '⬆ v{v} ready · Restart': '⬆ v{v} lista · Reiniciar',
  '⬆ New version v{v}': '⬆ Nueva versión v{v}',
  '⬇ Downloading v{v}…': '⬇ Descargando v{v}…',
  'Version {v} is ready': 'La versión {v} está lista',
  'Version {v} is available': 'Hay una versión nueva: {v}',
  'Updated to version {v}': 'Actualizada a la versión {v}',
  'It installs when you close the app, or now if you restart.': 'Se instala al cerrar la app, o ahora mismo si la reinicias.',
  'Download it from GitHub to update this copy.': 'Descárgala desde GitHub para actualizar esta copia.',
  'Here is what changed.': 'Esto es lo que ha cambiado.',
  "What's new": 'Novedades',
  'Restart and update': 'Reiniciar y actualizar',
  'Later': 'Más tarde',
  'Got it': 'Entendido',
  'Download': 'Descargar',
  '{n} hidden items': '{n} datos ocultados',
  'now': 'ahora',
  'in {n} min': 'en {n} min',
  '{n} attendees': '{n} asistentes',
  'Use as topic': 'Usar como tema',
  'Pending from last time:': 'Pendiente de la última vez:',

  // ---------- Reuniones ----------
  'Transcripts, summaries and tasks saved on your PC.': 'Transcripciones, resúmenes y tareas guardadas en tu PC.',
  'Search or ask: what did I promise Juan about the budget?': 'Busca o pregunta: ¿qué le prometí a Juan sobre el presupuesto?',
  'Search': 'Buscar',
  '✨ Ask': '✨ Preguntar',
  'Select a meeting': 'Selecciona una reunión',
  'No saved meetings yet': 'Aún no hay reuniones guardadas',
  'No saved meetings yet.': 'Aún no hay reuniones guardadas.',
  'summarizing…': 'resumiendo…',
  'summary': 'resumen',
  'memory': 'memoria',
  'transcript': 'transcripción',
  '🧠 Memory for the next call': '🧠 Memoria para la próxima llamada',
  'Memory for the next call': 'Memoria para la próxima llamada',
  'Prepare / follow up': 'Preparar / retomar',
  'Pending': 'Pendiente',
  'To improve': 'Para mejorar',
  'It will be used as context in upcoming meetings on the same topic.': 'Se usará como contexto en las próximas reuniones del mismo tema.',
  'Topic: {t}': 'Tema: {t}',
  'Generating summary…': 'Generando resumen…',
  '✨ Regenerate summary': '✨ Regenerar resumen',
  '✨ Generate summary': '✨ Generar resumen',
  'Copy transcript': 'Copiar transcripción',
  'Copy summary': 'Copiar resumen',
  'Delete': 'Eliminar',
  'Export:': 'Exportar:',
  'Email': 'Correo',
  'Opens a draft in your email app, addressed to the calendar attendees': 'Abre un borrador en tu programa de correo, dirigido a los asistentes del calendario',
  'Calendar': 'Calendario',
  'Continues:': 'Continúa:',
  'Transcript': 'Transcripción',
  'No transcript.': 'Sin transcripción.',
  'Sending to Notion…': 'Enviando a Notion…',
  'Email draft opened.': 'Borrador de correo abierto.',
  'Page created in Notion ✓': 'Página creada en Notion ✓',
  'Saved ✓ {path}': 'Guardado ✓ {path}',
  'Saved ✓': 'Guardado ✓',
  "Delete this meeting and its transcript? This can't be undone.": '¿Eliminar esta reunión y su transcripción? No se puede deshacer.',
  'Results for «{q}»': 'Resultados para «{q}»',
  'No results. Try other words or press ✨ Ask.': 'Sin resultados. Prueba con otras palabras o pulsa ✨ Preguntar.',
  'Searching your meetings…': 'Buscando en tus reuniones…',
  'Sources': 'Fuentes',

  // ---------- Ajustes ----------
  'Interface language': 'Idioma de la interfaz',
  '(also summaries and exported documents)': '(también los resúmenes y documentos exportados)',
  'Artificial intelligence': 'Inteligencia artificial',
  'Provider': 'Proveedor',
  '(suggestions, translation and summaries)': '(sugerencias, traducción y resúmenes)',
  'Model': 'Modelo',
  'API key': 'Clave de API',
  'Open the key page of the selected provider': 'Abre la página de claves del proveedor elegido',
  ', create an API key and paste it here. Each provider keeps its own key. It is stored encrypted on your PC and is never shown again.': ', crea una clave de API y pégala aquí. Cada proveedor guarda la suya. Se guarda cifrada en tu PC y no se vuelve a mostrar.',
  'audio is always transcribed on your PC; only the meeting text (with the sensitive data you choose to hide) is sent to the provider. On some free plans, the provider may use what it receives to improve its products: check its terms.': 'la voz siempre se transcribe en tu PC; al proveedor solo llega el texto de la reunión (con los datos sensibles que elijas ocultar). En algunos planes gratuitos, el proveedor puede usar lo que recibe para mejorar sus productos: revisa sus condiciones.',
  'Privacy and quota': 'Privacidad y cuota',
  'Hide emails, phone numbers and long numbers (accounts, cards, IDs) from the AI provider': 'Ocultar al proveedor de IA correos, teléfonos y números largos (cuentas, tarjetas, documentos)',
  ") before it leaves your PC, and the real data is put back in the replies. Check your plan's limit on the provider's website.": ') antes de salir de tu PC, y en las respuestas se vuelven a poner los reales. Consulta el límite de tu plan en la web del proveedor.',
  'Key {where}.': 'Clave {where}.',
  'A key is saved. Paste a new one to replace it.': 'Hay una clave guardada. Pega otra para sustituirla.',
  'The default model «{model}» is not on your account, so «{suggested}» was chosen. Press «Save changes» to keep it.': 'El modelo por defecto «{model}» no está en tu cuenta, así que se eligió «{suggested}». Pulsa «Guardar cambios» para conservarlo.',
  'The model «{model}» is not on your account. Suggested: «{suggested}».': 'El modelo «{model}» no está en tu cuenta. Sugerido: «{suggested}».',
  '{name} has a free plan with rate limits: handy to try it out. Create the key on its website.': '{name} tiene un plan gratuito con límites de uso: sirve para probar. Crea la clave en su web.',
  'Audio is transcribed on your machine. For suggestions and summaries, the text is sent to {name}.': 'La voz se transcribe en tu equipo. Para las sugerencias y los resúmenes, el texto se envía a {name}.',
  'AI requests today: <b>{n}</b> / {limit}': 'Peticiones a la IA hoy: <b>{n}</b> / {limit}',
  'Requests to the AI provider since midnight (Pacific time), when free quotas usually reset. Adjust the limit in Settings.': 'Peticiones al proveedor de IA desde la medianoche (hora del Pacífico), cuando suelen reiniciarse las cuotas gratuitas. Ajusta el límite en Ajustes.',
  '{name}: rate limit or quota reached (available again in ~{s} s).': '{name}: se alcanzó el límite de uso o la cuota (vuelve a estar disponible en ~{s} s).',
  '{name}: rate limit or quota reached.': '{name}: se alcanzó el límite de uso o la cuota.',
  '{name}: rate limit or quota reached. Available again in ~{s} s.': '{name}: se alcanzó el límite de uso o la cuota. Vuelve a estar disponible en ~{s} s.',
  'The {name} API key is not valid. Check it in Settings.': 'La clave de API de {name} no es válida. Revísala en Ajustes.',
  '{name} needs credit on your account (payment required).': '{name} necesita saldo en tu cuenta (pago requerido).',
  '{name} rejected the request (permission): {msg}': '{name} rechazó la petición (permiso): {msg}',
  'The {name} model does not exist or is not available for your key: {msg}': 'El modelo de {name} no existe o no está disponible para tu clave: {msg}',
  '{name} is not available right now ({status}).': '{name} no está disponible ahora ({status}).',
  '{name} blocked the request ({reason}).': '{name} bloqueó la petición ({reason}).',
  '{name} declined this request.': '{name} rechazó esta petición.',
  '{name} API key missing. Add it in Settings or in the .env file.': 'Falta la clave de API de {name}. Añádela en Ajustes o en el archivo .env.',
  'Could not connect to {name} (no internet?).': 'No se pudo conectar con {name} (¿sin internet?).',
  'Paste your key here': 'Pega aquí tu clave',
  'Save key': 'Guardar clave',
  'Remove': 'Quitar',
  'No key yet?': '¿No tienes clave?',
  'Privacy:': 'Privacidad:',
  'Participants and translation': 'Participantes y traducción',
  'Translate what the other side says, live': 'Traducir en vivo lo que dice la otra parte',
  "Don't translate": 'No traducir',
  'To Spanish': 'Al español',
  'To English': 'Al inglés',
  'Tell each participant apart by their voice (Person 1, Person 2… you can name them)': 'Distinguir a cada participante por su voz (Persona 1, Persona 2… puedes ponerles nombre)',
  'Translation uses the AI (one request per group of sentences). Voice identification is local and approximate: it separates different voices well, but may mix up two very similar ones.': 'La traducción usa la IA (una petición por cada grupo de frases). La identificación por voz es local y aproximada: distingue bien voces distintas, pero puede confundir dos muy parecidas.',
  'Also hide participant names': 'Ocultar también los nombres de los participantes',
  'Words that are never sent': 'Palabras que nunca se envían',
  '(comma-separated)': '(separadas por comas)',
  'E.g. Acme Client, Project Phoenix': 'Ej: Cliente Acme, Proyecto Fénix',
  'Daily requests on your plan': 'Peticiones diarias de tu plan',
  '(for the counter)': '(para el contador)',
  'Hidden data is swapped for placeholders (e.g.': 'Los datos ocultos se cambian por marcadores (p. ej.',
  'Private calendar link': 'Enlace privado del calendario',
  'Save': 'Guardar',
  'Notify me before each meeting': 'Avisarme antes de cada reunión',
  'Minutes before': 'Minutos de antelación',
  'Settings › your calendar › «Secret address in iCal format».': 'Configuración › tu calendario › «Dirección secreta en formato iCal».',
  'Settings › Calendar › Shared calendars › Publish a calendar › ICS link. The link is stored encrypted; the meeting topic and attendees fill in on their own.': 'Configuración › Calendario › Calendarios compartidos › Publicar un calendario › enlace ICS. El enlace se guarda cifrado; el tema y los asistentes de la reunión se rellenan solos.',
  'Export to Notion': 'Exportar a Notion',
  'Your Notion integration token': 'Token de tu integración de Notion',
  'Page to save meetings to': 'Página donde guardar las reuniones',
  '(page link)': '(enlace de la página)',
  'https://www.notion.so/Meetings-…': 'https://www.notion.so/Reuniones-…',
  'Create an integration at notion.so/my-integrations, copy its token and share the page with it (… › Connections). Markdown, PDF and email work with no setup.': 'Crea una integración en notion.so/my-integrations, copia su token y comparte la página con ella (… › Conexiones). Markdown, PDF y correo funcionan sin configurar nada.',
  "Other person's language": 'Idioma de la otra persona',
  "My voice's language": 'Idioma de mi voz',
  'Automatic (ES/EN)': 'Automático (ES/EN)',
  'Spanish': 'Español',
  'English': 'Inglés',
  'CPU threads for Whisper': 'Hilos de CPU para Whisper',
  'Whisper model': 'Modelo Whisper',
  '(file in resources/models)': '(archivo en resources/models)',
  'About you': 'Contexto sobre ti',
  '(role, tone, meeting topic)': '(rol, tono, tema de la reunión)',
  "E.g. I'm a backend developer at a startup; I speak in a friendly, professional way.": 'Ej: Soy desarrollador backend en una startup; hablo de forma cordial y profesional.',
  'Glass transparency': 'Transparencia del cristal',
  'More transparent': 'Más transparente',
  'More opaque': 'Más opaco',
  'Also transcribe my microphone': 'Transcribir también mi micrófono',
  'Floating captions over other windows': 'Subtítulos flotantes sobre otras ventanas',
  'Summarize when it ends (with notes and memory for the next call)': 'Resumir al terminar (con notas y memoria para la próxima llamada)',
  'Power-saving mode (no blurred background or provisional captions)': 'Modo ahorro (sin fondo desenfocado ni subtítulos provisionales)',
  'Hide overlay and mini mode while screen sharing': 'Ocultar overlay y modo mini al compartir pantalla',
  'With a full-screen game or app, pause the glass background and provisional captions': 'Con un juego o app a pantalla completa, pausar el fondo de cristal y los subtítulos provisionales',
  'Check for updates automatically': 'Buscar actualizaciones automáticamente',
  'Save changes': 'Guardar cambios',
  'in the .env file': 'en el archivo .env',
  'in Settings (encrypted)': 'en Ajustes (cifrada)',
  '✓ Key {where}, verified.': '✓ Clave {where}, verificada.',
  'Key {where}, but: {detail}.': 'Clave {where}, pero: {detail}.',
  'could not be verified': 'no se pudo verificar',
  'No key found (neither in Settings nor in the .env file).': 'No hay ninguna clave (ni en Ajustes ni en el archivo .env).',
  'Checking the key…': 'Verificando la clave…',
  '✓ Calendar connected (link stored encrypted).': '✓ Calendario conectado (enlace guardado cifrado).',
  'No calendar connected.': 'Sin calendario conectado.',
  '✓ Notion token saved (encrypted).': '✓ Token de Notion guardado (cifrado).',
  'No Notion token.': 'Sin token de Notion.',
  'Checking the calendar…': 'Comprobando el calendario…',

  // ---------- Menú del clic derecho ----------
  'Cut': 'Cortar',
  'Copy': 'Copiar',
  'Paste': 'Pegar',
  'Select all': 'Seleccionar todo',

  // ---------- Captura de audio ----------
  'Could not capture system audio ({name}: {msg}).': 'No se pudo capturar el audio del sistema ({name}: {msg}).',
  'Could not capture system audio': 'No se pudo capturar el audio del sistema',
  'Windows is blocking the microphone for this app: turn it on in Settings › Privacy & security › Microphone (allow desktop apps). Until then, only system audio is transcribed.': 'Windows bloquea el micrófono para esta app: actívalo en Configuración › Privacidad y seguridad › Micrófono (permitir apps de escritorio). Mientras tanto solo se transcribe el audio del sistema.',
  'Could not use the microphone ({msg}). Only system audio is transcribed.': 'No se pudo usar el micrófono ({msg}). Solo se transcribe el audio del sistema.',

  // ---------- Proceso principal ----------
  'Could not download the speech engine: {e}': 'No se pudo descargar el motor de voz: {e}',
  "The speech engine is still downloading (first run only). You'll see the progress above; try again when it finishes.": 'El motor de voz aún se está descargando (solo la primera vez). Verás el progreso arriba; inténtalo cuando termine.',
  'Meeting {date}': 'Reunión {date}',
  'Could not generate the summary: {e}': 'No se pudo generar el resumen: {e}',
  'Meeting not found': 'Reunión no encontrada',
  'In {n} min: {title}': 'En {n} min: {title}',
  'Starting now: {title}': 'Empieza ahora: {title}',
  'Click to prepare the meeting in Subtitle Copilot.': 'Pulsa para preparar la reunión en Subtitle Copilot.',
  'a full-screen game': 'un juego a pantalla completa',
  'a full-screen app': 'una app a pantalla completa',
  "Detected {what}: pausing the glass background and provisional captions so they don't slow it down (transcription continues).": 'Detecté {what}: pauso el fondo de cristal y los subtítulos provisionales para no restarle rendimiento (la transcripción sigue).',
  "Detected {what}: Subtitle Copilot is idling so it doesn't slow it down.": 'Detecté {what}: Subtitle Copilot queda en reposo para no restarle rendimiento.',
  'Invalid meeting ID': 'Identificador de reunión no válido',
  '(untitled)': '(sin título)',
  'Open items': 'Pendientes',
  'For the next call': 'Para la próxima llamada',
  'Next call': 'Próxima llamada',

  // ---------- IA ----------
  'API key missing': 'Falta la clave de API',
  'Model not available': 'Modelo no disponible',
  'Invalid key': 'Clave no válida',
  'No connection': 'Sin conexión',
  '{who} took too long to respond.': '{who} tardó demasiado en responder.',

  // ---------- Motor de voz ----------
  'whisper-server.exe is missing. Run: npm run setup': 'Falta whisper-server.exe. Ejecuta: npm run setup',
  'Model {m} is missing. Run: npm run setup': 'Falta el modelo {m}. Ejecuta: npm run setup',
  'whisper-server did not start in time': 'whisper-server no arrancó a tiempo',
  'The speech engine stopped when it started (code {c}). If it keeps happening, install the Microsoft Visual C++ Redistributable (x64) and try again.': 'El motor de voz se cerró al arrancar (código {c}). Si se repite, instala el Microsoft Visual C++ Redistributable (x64) e inténtalo de nuevo.',
  'This PC cannot use its graphics card for speech, so the speech engine will run on the processor with a lighter model. It is downloading now (first time only); try again when it finishes.': 'Este PC no puede usar su tarjeta gráfica para la voz, así que el motor de voz irá por el procesador con un modelo más ligero. Se está descargando ahora (solo la primera vez); inténtalo de nuevo cuando termine.',
  'The graphics card could not be used, so captions now run on the processor and may lag. The next call will use a lighter speech model.': 'No se pudo usar la tarjeta gráfica, así que los subtítulos van ahora por el procesador y pueden ir con retraso. La próxima llamada usará un modelo de voz más ligero.',
  'Captions were running behind on this PC, so the next call will use a lighter speech model ({m}). It downloads once.': 'Los subtítulos iban con retraso en este PC, así que la próxima llamada usará un modelo de voz más ligero ({m}). Se descarga una sola vez.',
  'Could not unzip the speech engine': 'No se pudo descomprimir el motor de voz',
  'Looking for the latest speech engine…': 'Buscando la última versión del motor de voz…',
  'Speech engine for Windows not found on GitHub (whisper.cpp). Try again later.': 'No se encontró el motor de voz para Windows en GitHub (whisper.cpp). Inténtalo más tarde.',
  'Downloading the speech engine{gpu}… {got} / {total} MB': 'Descargando el motor de voz{gpu}… {got} / {total} MB',
  'Unzipping the speech engine…': 'Descomprimiendo el motor de voz…',
  'The downloaded package does not contain whisper-server.exe.': 'El paquete descargado no contiene whisper-server.exe.',
  'Downloading the voice detector… {got} / {total} MB': 'Descargando el detector de voz… {got} / {total} MB',
  'Downloading the speech model… {got} / {total} MB': 'Descargando el modelo de voz… {got} / {total} MB',
  'Done: speech engine installed.': 'Listo: motor de voz instalado.',

  // ---------- Calendario y exportación ----------
  'The calendar link must start with https:// or webcal://': 'El enlace del calendario debe empezar por https:// o webcal://',
  'The calendar responded {status}. Check the link.': 'El calendario respondió {status}. Revisa el enlace.',
  'The link is not an iCal calendar (.ics).': 'El enlace no es un calendario iCal (.ics).',
  'Could not download the calendar (no internet?).': 'No se pudo descargar el calendario (¿sin internet?).',
  'Summary: {t}': 'Resumen: {t}',
  '(full summary exported from Subtitle Copilot)': '(resumen completo exportado desde Subtitle Copilot)',
  'Notion token missing (Settings › Export to Notion).': 'Falta el token de Notion (Ajustes › Exportar a Notion).',
  'The Notion page to save to is missing (paste its link in Settings › Export to Notion).': 'Falta la página de Notion donde guardar (pega su enlace en Ajustes › Exportar a Notion).',
  'Notion rejected the token. Check it in Settings › Export to Notion.': 'Notion rechazó el token. Revísalo en Ajustes › Exportar a Notion.',
  "Notion can't find the page: share it with your integration (… › Connections › your integration).": 'Notion no encuentra la página: compártela con tu integración (… › Conexiones › tu integración).',
  'Date': 'Fecha',
  'Participants': 'Participantes',
  'Calendar event': 'Evento del calendario',
};
