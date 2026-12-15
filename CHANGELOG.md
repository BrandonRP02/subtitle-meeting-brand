# Changelog

## v0.8.0

- **Mock interview.** In Interview, «🎤 Mock interview» asks the questions one after another, from basic to advanced, like the real one: 2 minutes each with a countdown, no hints and no score until the end. Answer out loud (recommended) or by writing; when the time is up, what you have is saved and the next question comes. At the end you get a full report: overall score, a bar per question, your voice (pace, intonation, fillers), what to improve first with how to do it, what you already do well and your answers. «Save the report as PDF» creates a clean document to print or share.
- **«New session» can be undone.** The documents of the previous session now go to a trash on your PC instead of being deleted, and an «Undo» button brings them back (for 7 days; older ones are deleted for good).
- **Exam date and reminders.** In Study you can set the date of your exam: the app counts the days and tells you how many cards to review each day. An optional daily reminder (a Windows notification, once a day between 9:00 and 21:00) tells you when flashcards or interview questions are due and when the exam is close; clicking it opens the right tab. It can be turned off in Settings.
- **Your points are saved with your progress** (in the app data, not in the browser storage), so they are kept with the rest of your practice. Existing points are moved over automatically.
- **Voice pace by language:** the comfortable pace is 110–170 words per minute in English and 130–190 in Spanish, so Spanish answers are no longer marked as too fast.
- **The speech engine starts when you press the microphone,** and if it is the first time you see a notice while it loads, instead of a long wait with no explanation.
- Under the hood: the practice tabs are split into one module per tab; the build uses the latest GitHub Actions; and the release workflow can sign the Windows installer (Azure Trusted Signing or a .pfx certificate) when the maintainer configures one (see the README).

### Español

- **Entrevista simulada.** En Entrevista, «🎤 Entrevista simulada» hace las preguntas una tras otra, de básicas a avanzadas, como en la real: 2 minutos cada una con cuenta atrás, sin ayudas y sin nota hasta el final. Responde en voz alta (recomendado) o por escrito; cuando se acaba el tiempo, se guarda lo que tengas y llega la siguiente pregunta. Al final recibes un informe completo: nota global, una barra por pregunta, tu voz (ritmo, entonación, muletillas), qué mejorar primero y cómo hacerlo, lo que ya haces bien y tus respuestas. «Guardar el informe en PDF» crea un documento limpio para imprimir o compartir.
- **«Nueva sesión» se puede deshacer.** Los documentos de la sesión anterior ahora van a una papelera en tu PC en lugar de borrarse, y un botón «Deshacer» los recupera (durante 7 días; los más antiguos se borran definitivamente).
- **Fecha del examen y recordatorios.** En Estudio puedes poner la fecha de tu examen: la app cuenta los días y te dice cuántas tarjetas repasar cada día. Un recordatorio diario opcional (un aviso de Windows, una vez al día entre las 9:00 y las 21:00) te avisa cuando tienes tarjetas o preguntas de entrevista pendientes y cuando el examen está cerca; al pulsarlo se abre la pestaña correspondiente. Se puede desactivar en Ajustes.
- **Tus puntos se guardan con tu progreso** (en los datos de la app, no en el almacenamiento del navegador), así que se conservan junto con el resto de tu práctica. Los puntos que ya tenías se pasan solos.
- **Ritmo de voz según el idioma:** el ritmo cómodo es de 110–170 palabras por minuto en inglés y 130–190 en español, así que las respuestas en español ya no salen como demasiado rápidas.
- **El motor de voz arranca al pulsar el micrófono** y, si es la primera vez, verás un aviso mientras se carga en lugar de una espera larga sin explicación.
- Por dentro: las pestañas de práctica están divididas en un módulo por pestaña; la compilación usa las últimas GitHub Actions; y el flujo de publicación puede firmar el instalador de Windows (Azure Trusted Signing o un certificado .pfx) cuando el mantenedor configura uno (ver el README).

## v0.7.0

- **Answer by voice, and get feedback on your tone.** A microphone button in the chat records your answer; it is turned into text on your PC (the same Whisper engine as the captions, no internet) and evaluated as usual, plus a «Your voice and tone» card: pace (words per minute), pauses, intonation (lively or monotone), volume and fillers, each with a gauge, what it means and a tip. Works in Interview, Coach rehearsals and Teach (explanation and student questions); elsewhere it dictates into the box.
- **Pictures that explain, already included.** Every question shows its structure as a simple picture (for example 📍 Situation → 🎯 Task → 🛠️ Action → 🏆 Result) with a short example in each step; your evaluation shows the same map in green and red, a score ring and bars per point; lesson plans and agendas get a coloured timeline.
- **A much more complete evaluation.** Besides the score: a summary paragraph, what already works, what to improve explained one by one (why it matters, how to do it and an example), how an interviewer would hear your answer, and «A stronger version to practice»: your own answer plus what was missing as [blanks], ready to practice with one click.
- **Sessions.** Each tab starts with a short form: paste the job posting and your CV (or your notes, or the goal of the meeting) and press «Start session»; that data is used only in that session. «New session» (top right) starts from zero: the chat is cleared and the documents of the previous session are deleted from your PC (points and review progress stay).
- **Spelling.** The key ideas listed in the offline evaluation now show proper words with accents («comunicación», «retroalimentación», «tu propuesta»…) instead of the internal search stems, and «1 minutos» no longer appears in lesson plans.
- New README screenshots of these changes: the session form, a question with its picture and help, the evaluation, the voice and tone report and a lesson plan with its timeline.

### Español

- **Responde por voz y recibe una valoración de tu tono.** Un botón de micrófono en el chat graba tu respuesta; se pasa a texto en tu PC (el mismo motor Whisper de los subtítulos, sin internet) y se evalúa como siempre, más una tarjeta «Tu voz y tu tono»: ritmo (palabras por minuto), pausas, entonación (viva o monótona), volumen y muletillas, cada uno con un medidor, qué significa y un consejo. Funciona en Entrevista, en los ensayos de Entrenador y en Enseñar (explicación y preguntas de alumnos); en el resto dicta en la caja.
- **Imágenes que explican, ya incluidas.** Cada pregunta muestra su estructura como un dibujo sencillo (por ejemplo 📍 Situación → 🎯 Tarea → 🛠️ Acción → 🏆 Resultado) con un ejemplo corto en cada paso; tu evaluación muestra el mismo mapa en verde y rojo, un anillo con la nota y barras por punto; los planes de clase y las agendas llevan una línea de tiempo de colores.
- **Una evaluación mucho más completa.** Además de la nota: un párrafo de resumen, lo que ya funciona, qué mejorar explicado punto por punto (por qué importa, cómo hacerlo y un ejemplo), cómo oiría tu respuesta quien te entrevista y «Una versión más fuerte para practicar»: tu propia respuesta más lo que faltaba como [huecos], lista para practicar con un clic.
- **Sesiones.** Cada pestaña empieza con un formulario breve: pega la oferta y tu CV (o tus apuntes, o el objetivo de la reunión) y pulsa «Empezar sesión»; esos datos se usan solo en esa sesión. «Nueva sesión» (arriba a la derecha) empieza de cero: se vacía el chat y se borran de tu PC los documentos de la sesión anterior (los puntos y el progreso de repaso se quedan).
- **Ortografía.** Las ideas clave de la evaluación sin IA ahora se muestran como palabras bien escritas y con tildes («comunicación», «retroalimentación», «tu propuesta»…) en lugar de las raíces internas de búsqueda, y ya no aparece «1 minutos» en los planes de clase.
- Capturas nuevas en el README con estos cambios: el formulario de sesión, una pregunta con su dibujo y sus ayudas, la evaluación, el informe de voz y tono y un plan de clase con su línea de tiempo.

## v0.6.0

- **Help to answer, so you never start from a blank page.** Under each interview (and Coach rehearsal) question there are three hints that open one by one (the structure, the ideas worth mentioning, how to start), an answer template with [blanks] in the language of the practice, and a step-by-step builder that asks you for each part (for example Situation → Task → Action → Result) and joins your sentences into one answer you can check or edit.
- **Example answers with AI, only if you ask.** «Example answers (AI)» writes three versions (short, complete and for little experience) with your AI provider, using [blanks] for what only you know; «Use as a starting point» puts one in the box to edit. Only the question and its tips are sent, plus your CV and the job posting if you turn on that option in the side panel.
- **Study is more of a game.** Flashcards have two hints and, if you type what you remember before flipping, say how much of it you got; the quiz has a 50/50 lifeline and bonus points for three right answers in a row; «Explain it simply (AI)» explains your notes in plain words, citing them.
- **Teach: practice the class.** Each step of the lesson plan comes with phrases you could say, and «Practice student questions» plays a student who asks you questions about the class; after each answer you see a good answer from your notes and how many of its key ideas you covered.
- **Points, levels and celebrations.** Practicing earns experience points, shown as a level bar in the sidebar, with a small confetti when you do well (not in power-saving mode).
- Fixed: after «Try again», the help buttons came back for the same question.

### Español

- **Ayuda para responder, para no empezar nunca en blanco.** Debajo de cada pregunta de entrevista (y de los ensayos de Coach) hay tres pistas que se abren una a una (la estructura, las ideas que conviene mencionar, cómo empezar), una plantilla de respuesta con [huecos] en el idioma de la práctica y una construcción paso a paso que te pide cada parte (por ejemplo Situación → Tarea → Acción → Resultado) y une tus frases en una respuesta que puedes revisar o editar.
- **Respuestas de ejemplo con IA, solo si las pides.** «Respuestas de ejemplo (IA)» escribe tres versiones (breve, completa y con poca experiencia) con tu proveedor de IA, con [huecos] para lo que solo tú sabes; «Usar como punto de partida» pone una en la caja para editarla. Solo se envían la pregunta y sus consejos, y tu CV y la oferta si activas esa opción en el panel lateral.
- **Estudio es más un juego.** Las tarjetas tienen dos pistas y, si escribes lo que recuerdas antes de girarlas, te dicen cuánto acertaste; el cuestionario tiene un comodín 50/50 y puntos extra por tres aciertos seguidos; «Explícamelo fácil (IA)» explica tus apuntes con palabras sencillas, citándolos.
- **Enseñar: ensaya la clase.** Cada paso del plan de clase trae frases que podrías decir, y «Practicar preguntas de alumnos» hace de alumno y te pregunta sobre la clase; tras cada respuesta ves una buena respuesta sacada de tus apuntes y cuántas de sus ideas clave cubriste.
- **Puntos, niveles y celebraciones.** Practicar da puntos de experiencia, con una barra de nivel en la barra lateral y un pequeño confeti cuando lo haces bien (no en el modo ahorro).
- Arreglado: tras «Intentarlo de nuevo», vuelven los botones de ayuda en la misma pregunta.

## v0.5.1

- **New README screenshots** with the minimalist design: Live, mini mode, Meetings, Ask your meetings, Settings and the Interview chat (a practice answer with its score, and your CV against a job posting). They use made-up example data and the images are about six times lighter.
- No changes to how the app works: if you already have v0.5.0, this update only brings the new version number.

### Español

- **Capturas nuevas en el README** con el diseño minimalista: En vivo, modo mini, Reuniones, Preguntar a tus reuniones, Ajustes y el chat de Entrevista (una respuesta de práctica con su nota y tu CV frente a una oferta). Usan datos de ejemplo inventados y las imágenes pesan unas seis veces menos.
- La app funciona igual que antes: si ya tienes la v0.5.0, esta actualización solo trae el número de versión nuevo.

## v0.5.0

- **A cleaner, minimalist look across the whole app.** Flat surfaces, one accent colour, thin borders and normal-sized text instead of the glass effects, glowing gradients and the extra 14% zoom. Live, Meetings and Settings keep their layout with the new style.
- **Interview, Study, Teach and Coach are now conversations.** Each tab is a chat: the assistant asks the question, shows the flashcard, the quiz, the lesson plan or the agenda as a message, and you answer in the box at the bottom (Enter to send, Shift+Enter for a new line). Quick-action buttons sit above the box, and the options and your documents live in a side panel you can hide (it floats over the chat in narrow windows). Everything still runs offline, without AI.
  - Interview: answer each question in the chat and get the score, the checklist and the structure of a strong answer as a reply; rate it with the buttons or the keys 1–4. Type «start», «progress» or «compare», or paste a CV or a job posting to save it.
  - Study: ask your notes anything in the chat; flashcards flip with Enter (type what you remember first if you like) and are rated with 1–4; the quiz accepts A–D; paste an assignment to break it down.
  - Teach: type a topic from your notes to get a lesson plan, then explain it in the chat to check it against your notes.
  - Coach: write the goal of your next meeting (topics on new lines or after a colon) to get a timed agenda; your habits and the rehearsals are one click away.
- **Language fixes.** Switching between English and Spanish repaints every message of the four chats, including the feedback on an answer (the key ideas used to stay in the previous language). The tabs no longer open in English for a moment when the app is in Spanish, the open meeting is redrawn in the new language, "1 days" now reads "1 day", the Coach tab is called "Entrenador" in Spanish and the tip about the Live tab uses its Spanish name.

### Español

- **Un aspecto más limpio y minimalista en toda la app.** Superficies planas, un solo color de acento, bordes finos y texto de tamaño normal en lugar de los efectos de cristal, los degradados brillantes y el zoom extra del 14 %. En vivo, Reuniones y Ajustes conservan su distribución con el estilo nuevo.
- **Entrevista, Estudio, Enseñar y Coach ahora son conversaciones.** Cada pestaña es un chat: el asistente hace la pregunta y muestra la tarjeta, el cuestionario, el plan de clase o la agenda como un mensaje, y tú respondes en la caja de abajo (Intro para enviar, Mayús+Intro para una línea nueva). Encima de la caja hay botones de acción rápida, y las opciones y tus documentos están en un panel lateral que puedes ocultar (en ventanas estrechas flota sobre el chat). Todo sigue funcionando sin conexión y sin IA.
  - Entrevista: responde cada pregunta en el chat y recibe como respuesta la nota, la lista de comprobación y la estructura de una buena respuesta; valórala con los botones o con las teclas 1–4. Escribe «empezar», «progreso» o «comparar», o pega un CV o una oferta para guardarlo.
  - Estudio: pregunta lo que quieras a tus apuntes en el chat; las tarjetas se giran con Intro (si quieres, escribe antes lo que recuerdes) y se valoran con 1–4; el cuestionario acepta A–D; pega una tarea para desglosarla.
  - Enseñar: escribe un tema de tus apuntes para recibir un plan de clase y luego explícalo en el chat para compararlo con tus apuntes.
  - Coach: escribe el objetivo de tu próxima reunión (los temas en líneas nuevas o tras dos puntos) para recibir una agenda con tiempos; tus hábitos y los ensayos están a un clic.
- **Arreglos de idioma.** Al cambiar entre inglés y español se repintan todos los mensajes de los cuatro chats, también la valoración de una respuesta (las ideas clave se quedaban en el idioma anterior). Las pestañas ya no se abren un momento en inglés con la app en español, la reunión abierta se vuelve a pintar en el idioma nuevo, «1 días» ahora dice «1 día», la pestaña Coach se llama «Entrenador» en español y el consejo sobre la pestaña En vivo usa su nombre en español.

## v0.4.4

- **Switching between English and Spanish now changes everything.** The Interview, Study, Teach and Coach tabs used to keep what they had already drawn in the old language (the question you were practicing, its "How to answer" help, flashcards, the quiz, the lesson plan, the meeting agenda…). Now all of it follows the language you pick, without losing your place: a practice in progress keeps what you typed, the timer and the questions already answered, and the same questions are shown again in the new language (the "Language of the questions" setting is respected); the lesson plan and the agenda are rebuilt in the new language and the text you wrote to rehearse stays.

### Español

- **Cambiar entre inglés y español ahora cambia todo.** Las pestañas Entrevista, Estudio, Enseñar y Coach dejaban en el idioma anterior lo que ya habían dibujado (la pregunta que estabas practicando, su ayuda «Cómo responder», las tarjetas, el cuestionario, el plan de clase, la agenda de la reunión…). Ahora todo sigue el idioma que elijas, sin perder tu sitio: una práctica en curso conserva lo que escribiste, el cronómetro y las preguntas ya respondidas, y las mismas preguntas se muestran de nuevo en el idioma nuevo (se respeta el ajuste «Idioma de las preguntas»); el plan de clase y la agenda se rehacen en el idioma nuevo y el texto que escribiste para ensayar se queda.

## v0.4.3

- **What's new, right in the app.** Every time an update arrives, a card lists what is new and what improved (it reads the release notes) with "Restart and update" and "Later". It appears on its own once per version, never on top of a live meeting (it waits until you stop), and the button in the title bar opens it again. After the app restarts on the new version, the same list is shown once more ("Updated to version…"). It is part of this version, so it shows for the update that comes after it.
- **A maximized window no longer looks oversized.** The four tabs Interview, Study, Teach and Coach were enlarged by a fixed 14%, which was right for a small window but too much on a big one. The scale now follows the window: 14% when small, normal size from about 1500 px wide, and a little larger only on very large screens.

### Español

- **Novedades dentro de la app.** Cada vez que llega una actualización, una tarjeta cuenta qué hay de nuevo y qué mejora (lee las notas de la versión), con «Reiniciar y actualizar» y «Más tarde». Sale sola una vez por versión, nunca encima de una reunión en directo (espera a que la termines), y el botón de la barra de título la vuelve a abrir. Al reiniciar la app ya en la versión nueva, se muestra otra vez la misma lista («Actualizada a la versión…»). Forma parte de esta versión, así que se verá en la actualización siguiente.
- **Maximizada, la ventana ya no se ve enorme.** Las pestañas Entrevista, Estudio, Enseñar y Coach se ampliaban siempre un 14 %, bien para una ventana pequeña pero demasiado en una grande. Ahora la escala sigue a la ventana: 14 % si es pequeña, tamaño normal desde unos 1500 px de ancho y algo mayor solo en pantallas muy grandes.

## v0.4.2

- **Interview, Study, Teach and Coach are now one screen each.** The inner tabs are gone: everything a tab does is on the same screen and connected. *Interview:* your documents (CV, job posting, question banks) with the CV-vs-posting analysis on the left, practice and progress on the right; adding a document or answering a question updates all three at once. *Study:* your library on the left; flashcards, quiz, search in your notes and assignment breakdown on the right, all following the subject you pick. *Teach:* your class settings and your notes (add, import or drop files there) on the left, the lesson plan on the right, so you no longer have to go to Study to add notes. *Coach:* plan a meeting on the left; your habits and the work-meeting rehearsal on the right, with the practice running in the same screen.
- Starting a practice in one tab no longer discards the questions of another one that is still open.
- **Clearer, roomier design for those four tabs:** larger type and spacing, every card now opens with an icon, a short title and one line saying what it is for, full-width main buttons, bigger questions, flashcards and answer options, and an empty state with a button that jumps to where you add your notes. On a normal-size window the cards go in one wide column in the order you use them (Interview: Practice, your documents, progress); on a wide window it is two columns.
- **Bigger and easier to learn from:** the four tabs are 14% larger. Each starts with a step-by-step path (e.g. add your documents, practice, review your progress) that ticks itself off and highlights the next step; clicking a step jumps to its card. Practice questions now show how to answer (the STAR steps for behavioral questions, present-past-future for "about you", and so on; open at Basic and Intermediate, folded at Advanced), a live word counter, a one-line verdict with your score, a "Try again" button, and rating buttons that say when the question or card will come back. The end-of-practice summary gives advice and can move you to a harder or easier level; flashcards remind you to recall before flipping and lead on to the quiz; the habits card explains what a good number is.
- **Fix: the whole window could end up shifted upwards** (title bar and part of the menu out of view) after pressing a step of the guide or starting a practice in Interview, Study, Teach or Coach. The colour glows behind the window made the page scrollable by a few hundred pixels and every jump to a card dragged the whole window with it. The glows are now fixed in place and the jumps scroll only the panel that holds the card.
- **Smoother interface:** the interview question bank and the CV-vs-posting analysis are only recomputed when your documents change (they were rebuilt on every tab visit and after every answer); the data of a tab loads in parallel instead of one request after another; the soft text shadow is kept on titles only (it slowed down scrolling on screens full of text); tab changes fade without moving the page; and coming back to the window no longer re-captures the desktop for the glass effect each time (at most once every 15 s), using a smaller capture.
- **Nicer installer:** a welcome page with its own text (English or Spanish, following your Windows language), a side banner and a header image in the colours of the app, and only the two languages the app speaks.

## v0.4.1

**Download:** `Subtitle-Copilot-Setup-0.4.1.exe`. If you already have v0.4.0 installed, the app offers the update on its own. Your settings carry over, and the speech model you already use is kept (the app only moves to a lighter one if captions fall behind).

- **Speech engine that works on any PC:** the model is now chosen from your hardware: the large model only with a capable NVIDIA graphics card (4 GB or more, up-to-date driver), a smaller one on the processor (measured: the large model takes about 1 s per sentence on a 4 GB graphics card but over 30 s on the processor alone). If the graphics card cannot start the engine, or the engine stops half-way, it restarts on the processor by itself and moves to a lighter model; if captions keep arriving more than 3 s late during a call, the next call uses a lighter model (it downloads once).
- **Fewer made-up words:** silence and near-silent clips are no longer sent to Whisper (faster, and nothing to invent); every segment is judged on its own confidence; sound tags (`[Music]`, `♪`), video credits ("Subtitles by the Amara.org community", "Thanks for watching", "Suscríbete"), text in other alphabets, a phrase repeated in a loop, an echo of the context given to Whisper and stray fillers ("um", "you") are removed, and short polite phrases ("Thank you") are dropped only when Whisper is not sure. Real speech is left untouched.
- **Clearer start-up errors:** if the speech engine closes at start, the message says so (with the exit code and the Visual C++ runtime hint) instead of waiting a minute for a timeout.
- 20 new tests (142 in total).

## v0.4.0

**Download:** `Subtitle-Copilot-Setup-0.4.0.exe`. If you already have v0.3.x installed, the app offers the update on its own. Your settings carry over: if you used the local AI (Ollama), the app switches to Google Gemini and asks for an API key.

- **Bring your own AI provider:** besides Google Gemini you can now use **Anthropic Claude, OpenAI, Groq, OpenRouter, Mistral, DeepSeek, xAI Grok, Together AI and Cerebras**. Choose the provider and model in *Settings › Artificial intelligence*; every provider keeps its own key (stored encrypted), the key is checked when you save it and the models of your account are listed. Existing settings move to Gemini automatically.
- **Removed the local AI (Ollama):** there is no local fallback or local provider any more, and the setup step and the `ollama` dependency are gone. Speech-to-text (Whisper) still runs on your PC.
- **Keys stay hidden:** API keys, the calendar link and the Notion token use masked fields, are never sent back to the interface, and are removed from error messages. `.env` accepts one variable per provider (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, …); a quoted value followed by a comment is now read correctly.
- **README rewritten** to describe what the app is for, with new English screenshots.
- **New Interview tab (no AI):** practice with 46 bilingual questions from basic to advanced (about you, behavioral/STAR, situational, problem solving, closing, work meetings). A rule-based checker scores each answer on STAR cues, figures, key ideas, filler words and length, and says what to add; spaced repetition brings back what you rated *Again* or *Hard*; a *Progress* view shows your streak and your average by level and type.
- **Your documents for interviews:** add your CV and a job posting (paste, or import or drop `.txt`, `.md`, `.docx`, `.pdf`) to get generated questions and a skills comparison, or load your own `Q:` / `A:` question bank.
- **New Study tab (no AI):** turn your notes into flashcards (spaced repetition) and multiple-choice quizzes, search them (*Ask my notes*), and break down an assignment: structure of the answer, ideas from your notes and where to find them, plus a check of your draft against those ideas.
- **PDF and Word files:** the Library and *My documents* now read `.pdf` (own reader with no dependencies: compressed streams, object streams, ToUnicode fonts, Chrome/Word/LibreOffice-style positioning) as well as `.docx` and text files, and you can **drag and drop** files onto the form. Scanned (image-only) and password-protected PDFs are reported clearly: there is no OCR.
- **New Teach tab (no AI):** turns your notes into a lesson plan: objectives, a minute-by-minute timeline, vocabulary, questions with answers, an exit ticket with key, likely student questions and follow-up tasks. Checks whether your notes fit the time, exports to Markdown and lets you rehearse the explanation against your own notes.
- **New Coach tab (no AI):** measures your habits in your saved meetings (talking time, pace, longest turn, questions, fillers and hedging, talking over others, commitments with a date, closing recap) with tips and a trend; builds a timed agenda with opening lines, roles and a closing checklist; and adds 12 work-meeting situations (a new *Work meetings* type) to the interview practice.
- Definitions in notes are now detected sentence by sentence, so «X stands for…» no longer swallows the sentence that follows.
- Practice language is independent of the interface language; everything is stored locally and works offline.
- Search refactored so the BM25 ranking is reusable (no change in behavior).
- 90 new tests (122 in total): the interview checker, spaced repetition, study engine, progress, the PDF reader, lesson plans, the meeting coach and the whole library → practice → review → teach → coach flow through the IPC channels, plus the check that every new text has its Spanish translation.

## v0.3.1

**Download:** `Subtitle-Copilot-Setup-0.3.1.exe`. If you already have v0.3.0 installed, the app offers the update on its own.

- **Right-click menu:** cut, copy, paste and select all in text fields, and copy any selected text (captions, suggestions, summaries).
- **Local AI step by step:** *Settings › Local AI (Ollama)* shows whether Ollama is installed, running and has the model, links to the download page, starts Ollama if it's closed and downloads the model with a progress bar.
- Ollama is now found at its default install path even when it isn't on the `PATH`.

## v0.3.0

**Download:** `Subtitle-Copilot-Setup-0.3.0.exe`. If you already have v0.2.x installed, the app offers the update on its own. After updating, the interface is in English: to keep it in Spanish, choose *Español* under *Settings › Interface language*.

- **English or Spanish interface:** the app is now in English by default; pick Spanish under *Settings › Interface language*. Summaries, the live meeting brief, answers to *Ask*, exported documents (Markdown, PDF, email, Notion) and notifications follow the chosen language. Reply suggestions still use the other person's language. Switching languages takes effect right away, even mid-meeting.
- Meetings saved with the Spanish brief format keep working (topic and glossary are read in both languages).
- Documentation, release notes and CI in English; README screenshots with the English interface.
- New test that fails if any interface text is missing its Spanish translation.

## v0.2.1

**Download:** `Subtitle-Copilot-Setup-0.2.1.exe`. If you already have v0.2.0 installed, the app offers the update on its own (it only downloads what changed).

- **Fixed:** the recording clock ("00:00") showed in the title bar with no meeting running, and the speech-engine download bar and the participants row could stay visible while empty: those elements' styles overrode the `hidden` attribute.
- README with new screenshots: participants, translation, asking your meetings, export, calendar, first run and privacy.

## v0.2.0

**Download:** `Subtitle-Copilot-Setup-0.2.0.exe` (≈109 MB). On first run it downloads the speech engine (GPU build with NVIDIA, CPU build without). Windows SmartScreen may warn you because the installer isn't signed: *More info › Run anyway*.

- **Participants:** each voice on the other side is identified as Person 1, 2… (local voiceprint) and you can name them. Suggestions reply to whoever asked the question.
- **Ask your meetings:** search across transcripts, translations, summaries and memory, with AI answers that cite the meeting they came from.
- **Calendar** (Google Calendar or Outlook through a private iCal link): the next meeting as the topic with one click, its attendees, and a heads-up notification with what was left pending last time.
- **Export** to Markdown, PDF, email or Notion.
- **Privacy with Gemini:** emails, phone numbers, long numbers, words you choose and (optionally) names are hidden before the text is sent to Google and restored in the reply. Daily quota counter.
- **Live translation** ES↔EN and `Ctrl+Alt+1` / `Ctrl+Alt+2` **shortcuts** to copy suggestions from any app.
- **Full-screen games and apps:** the glass background and provisional captions pause.
- **109 MB installer** (previously 919 MB) and **automatic updates**.
- Fixed: without Ollama installed, the app could hang with an error when starting a meeting.

## v0.1.0

First release: live ES/EN captions transcribed on your PC, two reply suggestions, summaries with cross-session memory, mini mode and overlay.
