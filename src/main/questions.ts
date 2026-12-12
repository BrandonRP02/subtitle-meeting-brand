// Banco de preguntas de entrevista: contenido escrito a mano (no lo genera ninguna IA), de básico a avanzado, en español e inglés.
// Cada pregunta trae qué evalúa quien entrevista, la estructura de una buena respuesta y las ideas que suele tocar
// ("english|español|otra raíz": la primera forma es la etiqueta en inglés, la segunda en español; todas sirven para detectarla).
import type { Cat, Level, Question } from '../shared';
import type { Review } from './srs';
import { isDue } from './srs';
import { shuffle } from './util';

interface Raw {
  id: string; level: Level; cat: Cat; star?: boolean;
  q: [string, string];        // pregunta: [en, es]
  tip: [string, string];      // qué evalúan
  out: [string, string];      // estructura de una buena respuesta
  keys: string[];
}

export const BANK: Raw[] = [
  // ───────────────────────── Nivel 1 · básico ─────────────────────────
  {
    id: 'b01', level: 1, cat: 'intro',
    q: ['Tell me about yourself.', 'Háblame de ti.'],
    tip: ['They want a 60–90 second professional pitch, not your life story. They check that you communicate clearly and that your path fits the role.',
      'Quieren un resumen profesional de 60 a 90 segundos, no tu biografía. Comprueban que te comunicas con claridad y que tu trayectoria encaja con el puesto.'],
    out: ['Present → past → future. Who you are professionally today; two or three experiences or achievements most relevant to this job; why this role interests you now.',
      'Presente → pasado → futuro. Quién eres hoy profesionalmente; dos o tres experiencias o logros relevantes para este puesto; por qué te interesa ahora.'],
    keys: ['experience|experiencia|trabaj|worked', 'skills|habilidades|skill|destreza', 'role|puesto|rol|position|cargo', 'goal|objetivo|meta|motivo|interest'],
  },
  {
    id: 'b02', level: 1, cat: 'intro',
    q: ['What are your greatest strengths?', '¿Cuáles son tus mayores fortalezas?'],
    tip: ['Pick two or three strengths that matter for THIS job and prove each with a short example. Generic adjectives with no evidence sound empty.',
      'Elige dos o tres fortalezas que importen para ESTE puesto y demuestra cada una con un ejemplo breve. Los adjetivos genéricos sin pruebas suenan vacíos.'],
    out: ['Strength → a concrete situation where you used it → the result → why it helps in this role.',
      'Fortaleza → una situación concreta en la que la usaste → el resultado → por qué ayuda en este puesto.'],
    keys: ['strength|fortaleza|fuerte', 'example|ejemplo|caso', 'result|resultado|logro|achieved', 'team|equipo|company|empresa'],
  },
  {
    id: 'b03', level: 1, cat: 'intro',
    q: ['What is your biggest weakness?', '¿Cuál es tu mayor debilidad?'],
    tip: ['They look for self-awareness and growth, not perfection. Avoid disguised strengths ("I work too hard") and anything that disqualifies you for the job.',
      'Buscan autoconocimiento y ganas de mejorar, no perfección. Evita las fortalezas disfrazadas («trabajo demasiado») y cualquier cosa que te descalifique para el puesto.'],
    out: ['A real, non-critical weakness → how it showed up → what you are doing to improve it → the progress you have made.',
      'Una debilidad real y no crítica → cómo se ha notado → qué haces para mejorarla → el progreso que has logrado.'],
    keys: ['weakness|debilidad|difficulty|dificultad', 'improve|mejorar|mejora|better', 'learn|aprender|aprendo|curso|course', 'progress|progreso|avance|avanzado'],
  },
  {
    id: 'b04', level: 1, cat: 'intro',
    q: ['Why do you want this job?', '¿Por qué quieres este puesto?'],
    tip: ['They check motivation and fit. Connect what the role needs with what you do well and what you want to learn.',
      'Comprueban tu motivación y si encajas. Conecta lo que necesita el puesto con lo que haces bien y con lo que quieres aprender.'],
    out: ['What attracts you about the role → how your skills match it → what you hope to contribute and learn.',
      'Qué te atrae del puesto → cómo encajan tus habilidades → qué esperas aportar y aprender.'],
    keys: ['role|puesto|rol|position|cargo', 'skills|habilidades|skill|experience|experiencia', 'grow|crecer|crecimiento|aprender|learn', 'contribute|aportar|aporte|value|valor'],
  },
  {
    id: 'b05', level: 1, cat: 'intro',
    q: ['What do you know about our company?', '¿Qué sabes de nuestra empresa?'],
    tip: ['It shows preparation and genuine interest. Mention what they do, who they serve and something recent (a product, news, their values) that you can link to yourself.',
      'Demuestra que te has preparado y que tienes interés real. Menciona qué hacen, a quién sirven y algo reciente (un producto, una noticia, sus valores) que puedas relacionar contigo.'],
    out: ['What they do and for whom → one recent or distinctive thing → why it resonates with you.',
      'Qué hacen y para quién → algo reciente o distintivo → por qué conecta contigo.'],
    keys: ['company|empresa|organization|organizacion', 'product|producto|service|servicio', 'mission|mision|values|valores|culture|cultura', 'customers|clientes|market|mercado'],
  },
  {
    id: 'b06', level: 1, cat: 'intro',
    q: ['Where do you see yourself in five years?', '¿Dónde te ves dentro de cinco años?'],
    tip: ['They test ambition and realism, and whether your plans fit what the company can offer. Do not promise loyalty you cannot keep, and do not dodge the question.',
      'Evalúan tu ambición y tu realismo, y si tus planes encajan con lo que la empresa puede ofrecer. No prometas una lealtad que no puedas cumplir ni esquives la pregunta.'],
    out: ['The skills and responsibilities you want to have → how this role helps you get there → what you will contribute along the way.',
      'Las habilidades y responsabilidades que quieres tener → cómo te ayuda este puesto a lograrlo → qué aportarás por el camino.'],
    keys: ['grow|crecer|crecimiento|develop|desarrollar', 'learn|aprender|aprendizaje', 'goal|objetivo|meta', 'lead|liderar|lider|responsibility|responsabilidad', 'contribute|aportar|aporte'],
  },
  {
    id: 'b07', level: 1, cat: 'intro',
    q: ['What are your salary expectations?', '¿Cuáles son tus expectativas salariales?'],
    tip: ['Do your homework: know the market range for the role and the city. Give a range based on it, show flexibility and keep the whole package in mind.',
      'Haz la tarea: conoce el rango de mercado para el puesto y la ciudad. Da un rango basado en eso, muestra flexibilidad y ten en cuenta el paquete completo.'],
    out: ['Say you researched the market → give a range, not a single number → mention your experience → show you are open to discuss the full package.',
      'Di que investigaste el mercado → da un rango, no una sola cifra → menciona tu experiencia → muestra que estás abierto a hablar del paquete completo.'],
    keys: ['range|rango', 'market|mercado|research|investigar', 'experience|experiencia', 'flexible|flexibilidad|negotiate|negociar|package|paquete'],
  },
  {
    id: 'b08', level: 1, cat: 'intro',
    q: ['Why did you leave your last job (or why are you looking to leave your current one)?', '¿Por qué dejaste tu último trabajo (o por qué quieres dejar el actual)?'],
    tip: ['Stay positive and forward-looking. Never speak badly about a former employer: they hear how you will talk about them.',
      'Mantén un tono positivo y mirando al futuro. Nunca hables mal de un empleador anterior: lo interpretan como cómo hablarás de ellos.'],
    out: ['A neutral, true reason (growth, change, a new challenge) → what you learned there → what you are looking for now.',
      'Un motivo neutral y verdadero (crecimiento, cambio, un nuevo reto) → qué aprendiste allí → qué buscas ahora.'],
    keys: ['opportunity|oportunidad', 'grow|crecer|crecimiento|growth', 'learn|aprender|aprendi', 'looking|busco|buscar|challenge|reto|desafio'],
  },
  {
    id: 'b09', level: 1, cat: 'behavioral', star: true,
    q: ['Tell me about a time you worked well in a team.', 'Cuéntame una ocasión en la que trabajaste bien en equipo.'],
    tip: ['They look at your role in a group, how you communicate and whether you share the credit. Use a real situation with a shared goal.',
      'Observan tu papel en el grupo, cómo te comunicas y si compartes el mérito. Usa una situación real con un objetivo compartido.'],
    out: ['Situation and shared goal → your specific part → what you did to help the team work (communicate, unblock, support) → the result and what you learned.',
      'Situación y objetivo común → tu parte concreta → qué hiciste para que el equipo funcionara (comunicar, desbloquear, apoyar) → el resultado y lo que aprendiste.'],
    keys: ['team|equipo', 'goal|objetivo|meta', 'communicate|comunicar|comunicacion|communication', 'role|rol|parte|responsibility|responsabilidad', 'result|resultado|logro'],
  },
  {
    id: 'b10', level: 1, cat: 'situational',
    q: ['How do you prioritize when you have many tasks at once?', '¿Cómo priorizas cuando tienes muchas tareas a la vez?'],
    tip: ['They look for a repeatable method, not "I just work hard". Mention criteria (urgency, impact), planning tools and how you communicate when something has to wait.',
      'Buscan un método repetible, no «trabajo mucho». Menciona criterios (urgencia, impacto), herramientas de planificación y cómo avisas cuando algo tiene que esperar.'],
    out: ['List everything → rank by urgency and impact → plan the day or the week → communicate what is postponed → review and adjust. Add a short real example.',
      'Listar todo → ordenar por urgencia e impacto → planificar el día o la semana → comunicar lo que se pospone → revisar y ajustar. Añade un ejemplo real breve.'],
    keys: ['priority|prioridad|priorizar|prioritize', 'deadline|plazo|fecha', 'urgent|urgente|urgencia|important|importante|impacto|impact', 'plan|planificar|organizar|calendar|calendario', 'communicate|comunicar|avisar|informar'],
  },
  {
    id: 'b11', level: 1, cat: 'behavioral', star: true,
    q: ['Tell me about a time you had to learn something new quickly.', 'Cuéntame una ocasión en la que tuviste que aprender algo nuevo rápidamente.'],
    tip: ['They want to see how you learn: where you look, whom you ask and how fast you apply it. Show the result, not only the effort.',
      'Quieren ver cómo aprendes: dónde buscas, a quién preguntas y con qué rapidez lo aplicas. Muestra el resultado, no solo el esfuerzo.'],
    out: ['What you had to learn and why there was a rush → your plan (resources, mentors, practice) → how you applied it → the outcome.',
      'Qué tenías que aprender y por qué había prisa → tu plan (recursos, mentores, práctica) → cómo lo aplicaste → el resultado.'],
    keys: ['learn|aprender|aprendi', 'resources|recursos|documentation|documentacion|curso|course|tutorial', 'time|tiempo|plazo|deadline|semana|week|dias|days', 'applied|aplicar|aplique|apliqué', 'result|resultado|logro'],
  },
  {
    id: 'b12', level: 1, cat: 'closing',
    q: ['Do you have any questions for us?', '¿Tienes alguna pregunta para nosotros?'],
    tip: ['Always have questions: they show curiosity and that you are also judging the fit. Avoid asking about salary or holidays first.',
      'Ten siempre preguntas: muestran curiosidad y que tú también evalúas el encaje. Evita preguntar primero por el sueldo o las vacaciones.'],
    out: ['Two or three questions about: the team and how you would work with it, what success looks like in the first 90 days, the biggest challenge of the role, and the next steps of the process.',
      'Dos o tres preguntas sobre: el equipo y cómo trabajarías con él, cómo se ve el éxito en los primeros 90 días, el mayor reto del puesto y los siguientes pasos del proceso.'],
    keys: ['team|equipo', 'success|exito|expectations|expectativas|esperan', 'challenge|reto|desafio', 'next|siguiente|siguientes|process|proceso|steps|pasos'],
  },

  // ───────────────────────── Nivel 2 · intermedio ─────────────────────────
  {
    id: 'm01', level: 2, cat: 'behavioral', star: true,
    q: ['Tell me about a time you disagreed with a colleague. How did you handle it?', 'Cuéntame una ocasión en la que no estuviste de acuerdo con un compañero. ¿Cómo lo manejaste?'],
    tip: ['They check emotional maturity: do you listen, stay respectful and look for a solution, or do you try to win or avoid the topic? Never turn the other person into the villain.',
      'Comprueban tu madurez emocional: ¿escuchas, mantienes el respeto y buscas una solución, o intentas ganar o evitas el tema? Nunca conviertas a la otra persona en la villana.'],
    out: ['The context and what you disagreed on → your goal → you listened first, shared data and looked for common ground → the agreement reached and the working relationship afterwards.',
      'El contexto y en qué diferíais → tu objetivo → escuchaste primero, aportaste datos y buscaste puntos en común → el acuerdo y la relación después.'],
    keys: ['listen|escuchar|escuche', 'perspective|perspectiva|punto de vista', 'agree|acuerdo|acordamos|consensus|consenso', 'respect|respeto|respetuoso', 'result|resultado|logro', 'talk|hablar|conversar|communicate|comunicar'],
  },
  {
    id: 'm02', level: 2, cat: 'behavioral', star: true,
    q: ['Describe a mistake you made at work and what you did about it.', 'Describe un error que cometiste en el trabajo y qué hiciste al respecto.'],
    tip: ['They look for accountability and learning. Pick a real mistake with moderate consequences, own it without excuses and show what changed afterwards.',
      'Buscan responsabilidad y aprendizaje. Elige un error real con consecuencias moderadas, asúmelo sin excusas y muestra qué cambió después.'],
    out: ['What happened → what you owned up to and how you told the people affected → how you fixed it → what you changed so it does not happen again.',
      'Qué pasó → qué asumiste y cómo avisaste a los afectados → cómo lo arreglaste → qué cambiaste para que no se repita.'],
    keys: ['mistake|error|equivocacion|equivoque', 'responsibility|responsabilidad|asumi|ownership', 'fix|corregir|corregi|solucion|resolve|reparar', 'learn|aprender|aprendi|leccion|lesson', 'prevent|evitar|proceso|process|checklist|cambio|change'],
  },
  {
    id: 'm03', level: 2, cat: 'behavioral', star: true,
    q: ['Tell me about a time you had to meet a very tight deadline.', 'Cuéntame una ocasión en la que tuviste que cumplir un plazo muy ajustado.'],
    tip: ['They look at planning under pressure: what you cut, what you protected and how you communicated. Delivering by working all night is not the answer they want.',
      'Miran cómo planificas bajo presión: qué recortaste, qué protegiste y cómo comunicaste. Entregar a base de trasnochar no es la respuesta que buscan.'],
    out: ['The deadline and what was at stake → how you prioritized and planned → what you negotiated or simplified → what you delivered and when.',
      'El plazo y lo que estaba en juego → cómo priorizaste y planificaste → qué negociaste o simplificaste → qué entregaste y cuándo.'],
    keys: ['deadline|plazo|fecha|entrega', 'priority|prioridad|priorizar|prioritize', 'plan|planificar|organizar', 'deliver|entregar|entregue|delivered', 'scope|alcance|simplificar|recortar', 'result|resultado|logro'],
  },
  {
    id: 'm04', level: 2, cat: 'behavioral', star: true,
    q: ['Describe a time you took the initiative or went beyond your job description.', 'Describe una ocasión en la que tomaste la iniciativa o fuiste más allá de tus funciones.'],
    tip: ['They want proactive people who see problems and act, without stepping on anyone. Show how you noticed it, whom you involved and the impact.',
      'Quieren personas proactivas que ven problemas y actúan, sin pasar por encima de nadie. Muestra cómo lo detectaste, a quién involucraste y el impacto.'],
    out: ['What you noticed that nobody was handling → what you proposed or did → whom you aligned with → the measurable impact.',
      'Qué notaste que nadie atendía → qué propusiste o hiciste → con quién lo alineaste → el impacto medible.'],
    keys: ['initiative|iniciativa|proactive|proactivo', 'noticed|note|detecte|identify|identifique|observe', 'proposed|propuse|propuesta|propose', 'impact|impacto', 'result|resultado|logro'],
  },
  {
    id: 'm05', level: 2, cat: 'behavioral', star: true,
    q: ['Tell me about a time you received critical feedback. What did you do with it?', 'Cuéntame una ocasión en la que recibiste una crítica difícil. ¿Qué hiciste con ella?'],
    tip: ['They test whether you are coachable. Show that you listened without getting defensive, asked questions and changed something visible.',
      'Evalúan si te dejas guiar. Muestra que escuchaste sin ponerte a la defensiva, hiciste preguntas y cambiaste algo visible.'],
    out: ['The feedback and who gave it → your first reaction (honest and brief) → what you asked and changed → how things improved afterwards.',
      'La crítica y quién la dio → tu primera reacción (honesta y breve) → qué preguntaste y cambiaste → cómo mejoró todo después.'],
    keys: ['feedback|retroalimentacion|comentario|critica', 'listen|escuchar|escuche', 'change|cambiar|cambio|ajustar|adjust', 'improve|mejorar|mejora|better', 'result|resultado|logro'],
  },
  {
    id: 'm06', level: 2, cat: 'situational',
    q: ['What would you do if you were given a task you have never done before?', '¿Qué harías si te asignaran una tarea que nunca has hecho?'],
    tip: ['They want resourcefulness without recklessness: you try first, ask for help at the right moment and keep people informed.',
      'Quieren iniciativa sin imprudencia: lo intentas primero, pides ayuda en el momento adecuado y mantienes informada a la gente.'],
    out: ['Clarify what is expected → research and look for similar examples → ask someone experienced specific questions → make a plan with checkpoints → deliver and document what you learned.',
      'Aclarar qué se espera → investigar y buscar ejemplos similares → preguntar a alguien con experiencia dudas concretas → hacer un plan con puntos de control → entregar y documentar lo aprendido.'],
    keys: ['ask|preguntar|pregunto|help|ayuda', 'research|investigar|investigo|documentation|documentacion|buscar', 'plan|planificar|organizar|pasos|steps', 'learn|aprender|aprendo', 'communicate|comunicar|avisar|informar|update|actualizar'],
  },
  {
    id: 'm07', level: 2, cat: 'situational',
    q: ['What would you do if you disagreed with a decision made by your manager?', '¿Qué harías si no estuvieras de acuerdo con una decisión de tu jefe?'],
    tip: ['They check that you can speak up respectfully and still commit once the decision is made. Neither silent obedience nor open confrontation.',
      'Comprueban que sabes expresar tu opinión con respeto y comprometerte una vez tomada la decisión. Ni obediencia silenciosa ni confrontación abierta.'],
    out: ['Understand their reasoning first → share your view privately, with data → listen to the answer → if the decision stands, commit and support it (unless it is an ethical issue).',
      'Entender primero sus razones → exponer tu punto de vista en privado, con datos → escuchar la respuesta → si la decisión se mantiene, comprometerte y apoyarla (salvo que sea un asunto ético).'],
    keys: ['listen|escuchar|escucho|understand|entender', 'data|datos|evidence|evidencia', 'respect|respeto|respetuoso|private|privado', 'perspective|perspectiva|opinion|punto de vista', 'commit|comprometer|compromiso|support|apoyar|apoyo'],
  },
  {
    id: 'm08', level: 2, cat: 'thinking',
    q: ['Explain a complex idea from your field to someone with no background in it.', 'Explica una idea compleja de tu campo a alguien sin conocimientos previos.'],
    tip: ['This is a communication test. They want plain language, an analogy and a check that the other person is following. Jargon is the enemy.',
      'Es una prueba de comunicación. Quieren lenguaje claro, una analogía y comprobar que la otra persona te sigue. La jerga es tu enemiga.'],
    out: ['A one-sentence summary in plain words → an analogy from everyday life → one concrete example → ask whether it is clear and adapt.',
      'Un resumen en una frase con palabras sencillas → una analogía de la vida diaria → un ejemplo concreto → preguntar si se entiende y adaptarte.'],
    keys: ['simple|sencillo|simply|claro|clear', 'analogy|analogia|comparar|como si', 'example|ejemplo', 'audience|audiencia|publico|person|persona|oyente', 'step|paso|pasos'],
  },
  {
    id: 'm09', level: 2, cat: 'thinking',
    q: ['How do you approach a problem you have never faced before?', '¿Cómo abordas un problema al que nunca te has enfrentado?'],
    tip: ['They want to hear your thinking process out loud. A clear, repeatable method matters more than the specific solution.',
      'Quieren oír tu proceso de pensamiento en voz alta. Un método claro y repetible importa más que la solución concreta.'],
    out: ['Define the problem and the goal → break it into smaller parts → gather information and look for similar cases → propose hypotheses and test the cheapest one first → iterate and review the result.',
      'Definir el problema y el objetivo → dividirlo en partes → reunir información y buscar casos parecidos → proponer hipótesis y probar primero la más barata → iterar y revisar el resultado.'],
    keys: ['define|definir|understand|entender|clarify|aclarar', 'break|dividir|descomponer|partes|parts', 'research|investigar|information|informacion|datos', 'hypothesis|hipotesis|test|probar|prueba', 'iterate|iterar|ajustar|adjust|review|revisar'],
  },
  {
    id: 'm10', level: 2, cat: 'behavioral', star: true,
    q: ['Tell me about a project you are proud of.', 'Háblame de un proyecto del que te sientas orgulloso.'],
    tip: ['They look for ownership, quality standards and impact. Choose something relevant to the role and be clear about YOUR contribution.',
      'Buscan responsabilidad, estándares de calidad e impacto. Elige algo relevante para el puesto y sé claro sobre TU contribución.'],
    out: ['What the project was and why it mattered → your role and the main challenge → what you did → the result, with numbers → what you learned.',
      'Qué era el proyecto y por qué importaba → tu rol y el principal reto → qué hiciste → el resultado, con cifras → qué aprendiste.'],
    keys: ['project|proyecto', 'role|rol|contribution|contribucion|aporte|responsibility|responsabilidad', 'challenge|reto|desafio|dificultad|difficulty', 'result|resultado|impact|impacto|logro', 'learn|aprender|aprendi'],
  },
  {
    id: 'm11', level: 2, cat: 'situational',
    q: ['How do you handle stress and pressure at work?', '¿Cómo manejas el estrés y la presión en el trabajo?'],
    tip: ['Saying "I thrive under pressure" proves nothing. Give a method (planning, breaks, asking for help) and a short real example.',
      'Decir «rindo bien bajo presión» no demuestra nada. Da un método (planificar, pausas, pedir ayuda) y un ejemplo real breve.'],
    out: ['Recognize the signs early → break the work into steps and prioritize → communicate your load → look after yourself (rest, exercise) → a real example where it worked.',
      'Reconocer las señales pronto → dividir el trabajo en pasos y priorizar → comunicar tu carga → cuidarte (descanso, ejercicio) → un ejemplo real en el que funcionó.'],
    keys: ['priority|prioridad|priorizar|prioritize', 'plan|planificar|organizar', 'communicate|comunicar|avisar|help|ayuda|pedir', 'rest|descanso|descansar|exercise|ejercicio|break|pausa', 'example|ejemplo'],
  },

  // ───────────────────────── Nivel 3 · avanzado ─────────────────────────
  {
    id: 'a01', level: 3, cat: 'behavioral', star: true,
    q: ['Tell me about a time you led a team or project through a difficult or ambiguous situation.', 'Cuéntame una ocasión en la que lideraste a un equipo o proyecto en una situación difícil o ambigua.'],
    tip: ['At this level they look at judgment and leadership: how you create clarity, delegate and keep people motivated when the path is not obvious.',
      'A este nivel miran tu criterio y tu liderazgo: cómo creas claridad, delegas y mantienes motivada a la gente cuando el camino no es obvio.'],
    out: ['The ambiguity or crisis and what was at stake → how you defined the goal and the plan → how you split roles and communicated → the risks you managed → the outcome and what the team learned.',
      'La ambigüedad o crisis y lo que estaba en juego → cómo definiste el objetivo y el plan → cómo repartiste roles y comunicaste → los riesgos que gestionaste → el resultado y lo que aprendió el equipo.'],
    keys: ['lead|liderar|lidere|liderazgo|leadership', 'goal|objetivo|meta|vision', 'delegate|delegar|delegue|roles', 'risk|riesgo|riesgos', 'communicate|comunicar|comunicacion|stakeholders|interesados', 'result|resultado|impact|impacto|logro'],
  },
  {
    id: 'a02', level: 3, cat: 'behavioral', star: true,
    q: ['Describe a time you influenced people over whom you had no authority.', 'Describe una ocasión en la que influiste en personas sobre las que no tenías autoridad.'],
    tip: ['They want to see persuasion built on relationships, data and shared interests, not on pressure or hierarchy.',
      'Quieren ver persuasión basada en relaciones, datos e intereses comunes, no en presión ni jerarquía.'],
    out: ['The goal and why you had no formal authority → what mattered to each person → how you used data, stories or small wins to align them → the commitment you obtained and the result.',
      'El objetivo y por qué no tenías autoridad formal → qué le importaba a cada persona → cómo usaste datos, historias o pequeñas victorias para alinearlos → el compromiso que lograste y el resultado.'],
    keys: ['influence|influir|influencia|persuade|persuadir|convencer', 'stakeholders|interesados|partes|equipos', 'data|datos|evidence|evidencia', 'align|alinear|alineamiento|acuerdo|agree', 'relationship|relacion|relaciones|confianza|trust', 'result|resultado|logro'],
  },
  {
    id: 'a03', level: 3, cat: 'behavioral', star: true,
    q: ['Tell me about the hardest decision you have made with incomplete information.', 'Cuéntame la decisión más difícil que has tomado con información incompleta.'],
    tip: ['They look at decision quality, not luck: what you knew, what you assumed, the options you weighed and how you limited the risk.',
      'Miran la calidad de la decisión, no la suerte: qué sabías, qué asumiste, qué opciones sopesaste y cómo limitaste el riesgo.'],
    out: ['The decision and the deadline → what you knew and what you did not → options and criteria → your choice and the safeguards → the outcome and what you would do differently.',
      'La decisión y el plazo → qué sabías y qué no → opciones y criterios → tu elección y las salvaguardas → el resultado y qué harías distinto.'],
    keys: ['information|informacion|datos|data', 'risk|riesgo', 'option|opcion|opciones|alternative|alternativa', 'criteria|criterio|criterios', 'decision|decidi|decidir', 'outcome|resultado|result', 'learn|aprender|aprendi'],
  },
  {
    id: 'a04', level: 3, cat: 'behavioral', star: true,
    q: ['Describe a project or initiative that failed. What changed afterwards?', 'Describe un proyecto o iniciativa que fracasó. ¿Qué cambió después?'],
    tip: ['They want honesty, ownership and learning that changes the way you work. Name your part in the failure and the process or habit you changed.',
      'Quieren honestidad, responsabilidad y un aprendizaje que cambie tu forma de trabajar. Nombra tu parte en el fracaso y el proceso o hábito que cambiaste.'],
    out: ['What you tried and what went wrong → your share of the responsibility → the root cause → what you changed (process, habit, checks) → how it paid off later.',
      'Qué intentaste y qué salió mal → tu parte de la responsabilidad → la causa raíz → qué cambiaste (proceso, hábito, controles) → cómo dio frutos después.'],
    keys: ['fail|fracaso|fracaso|fallo|fallamos', 'responsibility|responsabilidad|asumi|own', 'cause|causa|raiz|root', 'learn|aprender|aprendi|leccion|lesson', 'change|cambiar|cambie|process|proceso', 'prevent|evitar|evite'],
  },
  {
    id: 'a05', level: 3, cat: 'behavioral', star: true,
    q: ['Tell me about a conflict between two people on your team that you had to resolve.', 'Cuéntame un conflicto entre dos personas de tu equipo que tuviste que resolver.'],
    tip: ['They look at fairness and facilitation: you hear both sides, separate people from the problem and follow up.',
      'Miran tu imparcialidad y tu capacidad de mediar: escuchas a ambas partes, separas a las personas del problema y haces seguimiento.'],
    out: ['The conflict and its effect on the team → you talked to each person separately → you found the real cause → you agreed together on a way forward → follow-up and result.',
      'El conflicto y su efecto en el equipo → hablaste con cada persona por separado → encontraste la causa real → acordasteis juntos cómo avanzar → seguimiento y resultado.'],
    keys: ['listen|escuchar|escuche', 'mediate|mediar|mediador|facilitate|facilitar', 'cause|causa|raiz|root', 'agree|acuerdo|acordamos|acordar', 'follow|seguimiento|seguir', 'result|resultado|logro'],
  },
  {
    id: 'a06', level: 3, cat: 'situational',
    q: ['Your team is behind schedule on a critical delivery and you cannot add people. What do you do?', 'Tu equipo va retrasado en una entrega crítica y no puedes añadir personas. ¿Qué haces?'],
    tip: ['They test project judgment: scope, risk and honest communication with stakeholders, not heroic overtime.',
      'Evalúan tu criterio de proyectos: alcance, riesgo y comunicación honesta con los interesados, no horas extra heroicas.'],
    out: ['Diagnose why you are late → agree what is essential versus nice to have → cut or move scope → tell stakeholders early, with options → track progress daily and protect the team.',
      'Diagnosticar por qué hay retraso → acordar qué es esencial y qué es deseable → recortar o mover alcance → avisar pronto a los interesados, con opciones → seguir el avance a diario y proteger al equipo.'],
    keys: ['scope|alcance|recortar|cut', 'priority|prioridad|priorizar|prioritize|esencial|essential', 'stakeholders|interesados|cliente|client', 'risk|riesgo', 'communicate|comunicar|avisar|transparent|transparente', 'tradeoff|equilibrio|compromiso|opciones|options'],
  },
  {
    id: 'a07', level: 3, cat: 'situational',
    q: ['You discover a serious problem in something your team already shipped. What do you do?', 'Descubres un problema grave en algo que tu equipo ya entregó. ¿Qué haces?'],
    tip: ['They check integrity and ownership: you verify the facts, escalate quickly, limit the damage and then fix the cause.',
      'Comprueban integridad y responsabilidad: verificas los hechos, escalas rápido, limitas el daño y después corriges la causa.'],
    out: ['Confirm the facts and measure the impact → tell the right people immediately → contain the damage → fix it and verify → review how it slipped through and prevent it.',
      'Confirmar los hechos y medir el impacto → avisar de inmediato a las personas adecuadas → contener el daño → corregirlo y verificarlo → revisar cómo se coló y evitar que se repita.'],
    keys: ['facts|hechos|datos|verify|verificar|confirm|confirmar', 'impact|impacto|afecta|afectados', 'escalate|escalar|avisar|report|reportar|informar', 'fix|corregir|solucion|resolve|arreglar', 'prevent|evitar|proceso|process|postmortem', 'transparent|transparente|honest|honesto|honestidad'],
  },
  {
    id: 'a08', level: 3, cat: 'situational',
    q: ['Two stakeholders ask you for conflicting priorities. How do you decide?', 'Dos interesados te piden prioridades opuestas. ¿Cómo decides?'],
    tip: ['They look for a principled way to decide and align people: not picking the loudest voice, not silently pleasing everyone.',
      'Buscan una forma razonada de decidir y alinear: no elegir al que más grita ni complacer a todos en silencio.'],
    out: ['Understand what each one needs and why → compare impact against shared goals using clear criteria → bring them together, or escalate with a recommendation → communicate the decision and the reasons.',
      'Entender qué necesita cada uno y por qué → comparar el impacto frente a objetivos comunes con criterios claros → reunirlos, o escalar con una recomendación → comunicar la decisión y sus razones.'],
    keys: ['stakeholders|interesados|partes', 'impact|impacto|value|valor', 'criteria|criterio|criterios', 'align|alinear|acuerdo|agree|consenso', 'communicate|comunicar|explicar|explain', 'escalate|escalar|recommend|recomendar|recomendacion'],
  },
  {
    id: 'a09', level: 3, cat: 'thinking',
    q: ['How would you measure whether your first 90 days in this role were a success?', '¿Cómo medirías si tus primeros 90 días en este puesto fueron un éxito?'],
    tip: ['They want a concrete plan: learn, build relationships, deliver an early win and agree on expectations with your manager.',
      'Quieren un plan concreto: aprender, construir relaciones, lograr una victoria temprana y acordar expectativas con tu jefe.'],
    out: ['First 30 days: learn the business, the people and the tools → 60: contribute on real work → 90: own something and show a measurable result. Agree on the metrics with your manager and ask for feedback.',
      'Primeros 30 días: aprender el negocio, a las personas y las herramientas → 60: contribuir en trabajo real → 90: responsabilizarte de algo y mostrar un resultado medible. Acordar las métricas con tu jefe y pedir feedback.'],
    keys: ['learn|aprender|aprendizaje', 'goal|objetivo|meta', 'metric|metrica|indicador|kpi|medir|measure', 'relationship|relaciones|relacion|equipo|team', 'feedback|retroalimentacion', 'win|logro|victoria|resultado|result'],
  },
  {
    id: 'a10', level: 3, cat: 'behavioral', star: true,
    q: ['Tell me about a trade-off you made between speed and quality, or between cost and scope.', 'Cuéntame un equilibrio que tuviste que hacer entre rapidez y calidad, o entre coste y alcance.'],
    tip: ['They want to see that you can weigh competing goals, decide with a reason and own the consequences.',
      'Quieren ver que sabes sopesar objetivos que compiten, decidir con un motivo y asumir las consecuencias.'],
    out: ['The two goals in tension and the context → the options → the criteria you used and whom you consulted → your decision and how you reduced the downside → the result.',
      'Los dos objetivos en tensión y el contexto → las opciones → los criterios que usaste y a quién consultaste → tu decisión y cómo redujiste el lado negativo → el resultado.'],
    keys: ['tradeoff|equilibrio|compromiso|balance', 'risk|riesgo', 'quality|calidad', 'speed|rapidez|velocidad|tiempo|time|cost|coste|costo', 'decision|decidi|decidir', 'result|resultado|logro'],
  },
  {
    id: 'a11', level: 3, cat: 'closing',
    q: ['Why should we hire you over the other candidates?', '¿Por qué deberíamos contratarte a ti y no a otros candidatos?'],
    tip: ['A closing pitch: two or three reasons backed by evidence that match what the job needs. Do not criticize other candidates.',
      'Un cierre de venta: dos o tres razones respaldadas con pruebas que coincidan con lo que necesita el puesto. No critiques a otros candidatos.'],
    out: ['What the role needs most → your matching strengths, with one proof each → what makes you different → your enthusiasm to contribute.',
      'Lo que más necesita el puesto → tus fortalezas que coinciden, con una prueba de cada una → lo que te diferencia → tu entusiasmo por aportar.'],
    keys: ['skills|habilidades|skill|fortaleza|strength', 'experience|experiencia', 'result|resultado|logro', 'value|valor|aportar|contribute', 'company|empresa|team|equipo', 'example|ejemplo|different|diferente|unique|unico'],
  },

  // ───────────────────────── Reuniones de trabajo (situaciones para ensayar lo que dirías) ─────────────────────────
  {
    id: 'mt01', level: 1, cat: 'meeting',
    q: ['How do you open a meeting that you are leading?', '¿Cómo abres una reunión que diriges tú?'],
    tip: ['A good opening saves ten minutes later: everyone knows why they are there, how long it lasts and what is expected from them.',
      'Una buena apertura ahorra diez minutos después: todos saben para qué están, cuánto va a durar y qué se espera de ellos.'],
    out: ['Thank them → the goal in one sentence → the agenda and the time → who takes notes → the first question or topic.',
      'Agradecer → el objetivo en una frase → la agenda y el tiempo → quién toma notas → la primera pregunta o tema.'],
    keys: ['goal|objetivo|meta|purpose|proposito', 'agenda|temario|orden del dia|topics|temas', 'time|tiempo|minutes|minutos|duration|duracion', 'notes|notas|actas|minutes', 'welcome|bienvenida|thank|gracias'],
  },
  {
    id: 'mt02', level: 1, cat: 'meeting',
    q: ['You join a meeting ten minutes late. What do you do?', 'Entras a una reunión con diez minutos de retraso. ¿Qué haces?'],
    tip: ['They look for respect for others\' time: a short apology, no interruption and a quick way to catch up.',
      'Buscan respeto por el tiempo de los demás: una disculpa breve, sin interrumpir y una forma rápida de ponerte al día.'],
    out: ['Join quietly → a one-line apology, no long excuse → listen first and ask for a one-sentence summary only if you need it → contribute when you understand where they are.',
      'Entrar sin hacer ruido → una disculpa de una línea, sin excusas largas → escuchar primero y pedir un resumen de una frase solo si lo necesitas → aportar cuando entiendas en qué punto están.'],
    keys: ['sorry|perdon|disculpa|apolog|late|tarde', 'listen|escuchar|escucho|atencion', 'summary|resumen|catch up|ponerme al dia|recap', 'interrupt|interrumpir|interrumpo', 'contribute|aportar|participar'],
  },
  {
    id: 'mt03', level: 1, cat: 'meeting',
    q: ['How do you introduce yourself to a team that does not know you?', '¿Cómo te presentas ante un equipo que no te conoce?'],
    tip: ['Short and useful: who you are, what you do and how you can help them. Not your whole CV.',
      'Breve y útil: quién eres, qué haces y en qué puedes ayudarles. No todo tu currículum.'],
    out: ['Name and role → one line of relevant experience → what you will work on with them → an invitation ("ask me about…").',
      'Nombre y puesto → una línea de experiencia relevante → en qué vas a trabajar con ellos → una invitación («pregúntame sobre…»).'],
    keys: ['name|nombre|llamo', 'role|rol|puesto|cargo|position', 'experience|experiencia|trabaj|worked', 'help|ayudar|ayuda|contribute|aportar', 'team|equipo'],
  },
  {
    id: 'mt04', level: 1, cat: 'meeting',
    q: ['You did not understand something that was just said. How do you ask for clarification?', 'No entendiste algo que acaban de decir. ¿Cómo pides que lo aclaren?'],
    tip: ['Asking is a strength: do it early, say what you did understand and ask for one precise thing.',
      'Preguntar es una fortaleza: hazlo pronto, di lo que sí entendiste y pide una cosa precisa.'],
    out: ['A polite opener → what you understood → what exactly is unclear → ask for an example or to repeat → confirm in your own words.',
      'Una entrada cortés → lo que entendiste → qué es exactamente lo que no está claro → pedir un ejemplo o que lo repitan → confirmarlo con tus palabras.'],
    keys: ['sorry|perdon|disculpa|excuse|permiso', 'understand|entend|entiendo', 'repeat|repetir|repite|again|otra vez', 'example|ejemplo', 'confirm|confirmar|confirmo|verify|asegurar'],
  },
  {
    id: 'mt05', level: 2, cat: 'meeting',
    q: ['Someone keeps interrupting you in meetings. How do you handle it?', 'Alguien te interrumpe una y otra vez en las reuniones. ¿Cómo lo manejas?'],
    tip: ['They want calm and firmness, not confrontation: finish the point, then talk about it in private.',
      'Quieren calma y firmeza, no confrontación: terminar tu idea y luego hablarlo en privado.'],
    out: ['In the moment: stay calm and say "let me finish this point" → afterwards, in private, describe the pattern with a fact and its effect → ask for what you need → agree on how to do it from now on.',
      'En el momento: mantener la calma y decir «déjame terminar este punto» → después, en privado, describir el patrón con un hecho y su efecto → pedir lo que necesitas → acordar cómo hacerlo desde ahora.'],
    keys: ['calm|calma|tranquil|tranquilo', 'finish|terminar|acabar|termino', 'private|privado|aparte|one on one|a solas', 'example|ejemplo|fact|hecho', 'agree|acordar|acuerdo|ground rules|reglas'],
  },
  {
    id: 'mt06', level: 2, cat: 'meeting',
    q: ['The meeting is going off-topic and time is running out. What do you say or do?', 'La reunión se va por las ramas y se acaba el tiempo. ¿Qué dices o haces?'],
    tip: ['They look for facilitation without being rude: bring the group back to the goal and park the rest.',
      'Buscan que sepas moderar sin ser brusco: devolver al grupo al objetivo y dejar el resto para después.'],
    out: ['Acknowledge the point → link back to the goal and the time left → park it ("we will take it offline") with an owner → continue with the next item.',
      'Reconocer el punto → volver al objetivo y al tiempo que queda → aparcarlo («lo vemos aparte») con un responsable → seguir con el siguiente punto.'],
    keys: ['goal|objetivo|meta', 'agenda|temario|orden del dia', 'time|tiempo|minutes|minutos', 'park|aparcar|pendiente|offline|aparte|despues|later', 'owner|responsable|assign|asignar'],
  },
  {
    id: 'mt07', level: 2, cat: 'meeting',
    q: ['You disagree with your manager\'s proposal in front of the whole team. How do you say it?', 'No estás de acuerdo con la propuesta de tu jefe delante de todo el equipo. ¿Cómo lo dices?'],
    tip: ['They look for respectful disagreement based on reasons, with an alternative, and good judgement about what to say in public or in private.',
      'Buscan un desacuerdo respetuoso, con razones y una alternativa, y criterio para decidir qué se dice en público y qué en privado.'],
    out: ['Acknowledge what works → your concern with data or a reason → a question or an alternative → agree on how to decide. If it is sensitive, ask for a short talk afterwards.',
      'Reconocer lo que funciona → tu preocupación con un dato o una razón → una pregunta o una alternativa → acordar cómo decidir. Si es delicado, pedir hablar un momento después.'],
    keys: ['respect|respeto|respetuos', 'reason|razon|motivo|data|datos', 'alternative|alternativa|propuesta|propose|proponer', 'question|pregunta|preguntar', 'private|privado|aparte|after|despues'],
  },
  {
    id: 'mt11', level: 2, cat: 'meeting',
    q: ['How do you give your status update in under a minute?', '¿Cómo das tu actualización de estado en menos de un minuto?'],
    tip: ['Short, concrete and useful for others: what moved, what comes next and what you need.',
      'Breve, concreta y útil para los demás: qué avanzó, qué sigue y qué necesitas.'],
    out: ['Done since last time (with a result) → what you will do next → what is blocking you and who can help → the date you expect to finish.',
      'Lo hecho desde la última vez (con un resultado) → lo que harás a continuación → qué te bloquea y quién puede ayudar → la fecha en que esperas terminar.'],
    keys: ['done|hecho|complet|terminado|ayer|yesterday', 'next|siguiente|proximo|today|hoy', 'blocked|bloque|obstaculo|impediment|problema', 'help|ayuda|apoyo|need|necesito', 'date|fecha|plazo|deadline'],
  },
  {
    id: 'mt08', level: 3, cat: 'meeting',
    q: ['How do you close a meeting so that the decisions turn into action?', '¿Cómo cierras una reunión para que las decisiones se conviertan en acciones?'],
    tip: ['The difference between a meeting and a conversation: decisions, owners and dates written down and sent.',
      'La diferencia entre una reunión y una conversación: decisiones, responsables y fechas escritas y enviadas.'],
    out: ['Recap every decision out loud → each action with ONE owner and a date → what stays open and who follows it → send the notes within 24 hours and set the next check-in.',
      'Repasar cada decisión en voz alta → cada acción con UN responsable y una fecha → qué queda abierto y quién le da seguimiento → enviar las notas en 24 horas y fijar la próxima revisión.'],
    keys: ['decision|decidimos|decidido|acuerdo|agreed|acordamos', 'owner|responsable|dueno|asignado', 'date|fecha|plazo|deadline', 'summary|resumen|recap|repaso', 'follow|seguimiento|correo|email|notes|notas|acta'],
  },
  {
    id: 'mt09', level: 3, cat: 'meeting',
    q: ['Two people in your meeting get into a heated argument. What do you do?', 'Dos personas de tu reunión empiezan una discusión acalorada. ¿Qué haces?'],
    tip: ['They want to see calm and neutrality: lower the temperature, separate facts from opinions and move the conflict to the right place.',
      'Quieren ver calma y neutralidad: bajar la temperatura, separar los hechos de las opiniones y llevar el conflicto al lugar adecuado.'],
    out: ['Pause the discussion calmly → let each one finish and repeat their point → back to facts and the shared goal → propose a way to decide or a short break → follow up with each person in private.',
      'Pausar la discusión con calma → dejar que cada uno termine y repetir su punto → volver a los hechos y al objetivo común → proponer cómo decidir o un descanso breve → hablar después con cada uno en privado.'],
    keys: ['calm|calma|pausa|pause|tranquil', 'listen|escuchar|escucho|repeat|repetir', 'facts|hechos|datos|data', 'goal|objetivo|interests|intereses|comun|shared', 'break|descanso|private|privado|aparte'],
  },
  {
    id: 'mt10', level: 3, cat: 'meeting',
    q: ['You have to give bad news (a delay or a failure) to stakeholders. How do you structure it?', 'Tienes que dar una mala noticia (un retraso o un fallo) a los interesados. ¿Cómo la estructuras?'],
    tip: ['They look for transparency and ownership: say it early, say it plainly and arrive with a plan, not just a problem.',
      'Buscan transparencia y responsabilidad: decirlo pronto, con claridad y llegar con un plan, no solo con el problema.'],
    out: ['The news in one sentence → the impact → the cause (without blaming) → what you are doing and the new date → what you need from them → when you will update them next.',
      'La noticia en una frase → el impacto → la causa (sin culpar) → lo que estás haciendo y la nueva fecha → lo que necesitas de ellos → cuándo les darás la siguiente actualización.'],
    keys: ['impact|impacto|consecuencia', 'cause|causa|motivo|razon', 'plan|solucion|solution|mitigar|mitigate', 'date|fecha|plazo|timeline|calendario', 'responsib|responsabilidad|asumo|ownership|owner|update|actualizar'],
  },
  {
    id: 'mt12', level: 3, cat: 'meeting',
    q: ['Your idea was ignored in a meeting, and later someone else repeated it and got the credit. What do you do?', 'Tu idea fue ignorada en una reunión y luego otra persona la repitió y se llevó el mérito. ¿Qué haces?'],
    tip: ['They look for assertiveness without drama: recover the credit with facts, in the moment or in writing, and prevent it from happening again.',
      'Buscan asertividad sin dramatismo: recuperar el mérito con hechos, en el momento o por escrito, y evitar que se repita.'],
    out: ['In the moment: "I\'m glad you support the idea I raised earlier" → afterwards, a written follow-up that records your proposal → talk to the person if it repeats → make your ideas visible (name them, share them in writing before the meeting).',
      'En el momento: «me alegra que apoyes la idea que planteé antes» → después, un seguimiento por escrito que deje constancia de tu propuesta → hablar con la persona si se repite → hacer visibles tus ideas (nombrarlas, compartirlas por escrito antes de la reunión).'],
    keys: ['credit|merito|credito|reconoc', 'fact|hecho|dato|example|ejemplo', 'written|escrito|email|correo|follow|seguimiento', 'private|privado|aparte|conversar|talk|hablar', 'assertive|asertiv|firme|directo|direct'],
  },
];

export type Lang = 'en' | 'es';

/** Preguntas del banco: el texto de la pregunta en el idioma de práctica; los consejos, en el de la interfaz. */
export function fromBank(practice: Lang, ui: Lang): Question[] {
  const p = practice === 'es' ? 1 : 0, u = ui === 'es' ? 1 : 0;
  return BANK.map((r) => ({
    id: r.id, level: r.level, cat: r.cat, src: 'bank' as const,
    text: r.q[p], tip: r.tip[u], outline: r.out[u], keys: r.keys, star: !!r.star,
  }));
}

export interface PickOpts {
  /** 'all': cualquier nivel · 'mix': de básico a avanzado, como una entrevista real · 1-3: un nivel */
  level: 'all' | 'mix' | Level;
  cat: 'all' | Question['cat'];
  count: number;
  now?: number;
  rng?: () => number;
}

/** Elige qué practicar: primero lo que toca repasar, luego lo nuevo y, si falta, lo que todavía no toca. */
export function pickQuestions(pool: Question[], srs: Record<string, Review>, o: PickOpts): Question[] {
  const now = o.now ?? Date.now();
  const rng = o.rng ?? Math.random;
  const p = pool.filter((q) => (o.cat === 'all' || q.cat === o.cat) && (typeof o.level !== 'number' || q.level === o.level));
  const due = p.filter((q) => isDue(srs[q.id], now)).sort((a, b) => srs[a.id].due - srs[b.id].due);
  const fresh = shuffle(p.filter((q) => !srs[q.id]), rng);
  const later = p.filter((q) => srs[q.id] && !isDue(srs[q.id], now)).sort((a, b) => srs[a.id].due - srs[b.id].due);
  const ordered = [...due, ...fresh, ...later];
  const count = Math.max(1, Math.floor(o.count));
  if (o.level !== 'mix') return ordered.slice(0, count);

  // Entrevista completa: se reparte el cupo entre los tres niveles y se ordena de básico a avanzado
  const n1 = Math.ceil(count / 3), n2 = Math.ceil((count - n1) / 2), n3 = count - n1 - n2;
  const take = new Set<string>();
  [[1, n1], [2, n2], [3, n3]].forEach(([l, n]) => ordered.filter((q) => q.level === l).slice(0, n).forEach((q) => take.add(q.id)));
  for (const q of ordered) { if (take.size >= count) break; take.add(q.id); } // si un nivel se queda corto, se completa con otros
  return ordered.filter((q) => take.has(q.id)).sort((a, b) => a.level - b.level);
}
