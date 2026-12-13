// Trabajo con tus documentos (CV, oferta de empleo, apuntes, enunciados) SIN IA: secciones, frases, pares pregunta/respuesta,
// habilidades que pide una oferta frente a las de tu CV, y preguntas de entrevista generadas con plantillas a partir de ellos.
import type { GapReport, Level, Question, SkillHit } from '../shared';
import { isStop, norm, stem, terms } from './search';
import { T } from '../i18n';
import { escapeRe, hash } from './util';

export type Lang = 'en' | 'es';

/** Normaliza saltos de línea y espacios; quita la marca BOM y los caracteres de control. */
export function cleanText(s: string): string {
  return s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

// ---------- Secciones y frases ----------
export interface Section { heading: string; body: string }

const HEADING_WORDS = /^(?:chapter|section|unit|topic|lesson|capitulo|capítulo|seccion|sección|unidad|tema|leccion|lección)\s+\d+/i;
function isHeading(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 90) return false;
  if (/^#{1,6}\s+\S/.test(t)) return true;
  if (/^(?:[-*•]|\d+[.)])\s/.test(t) && !/^\d+(?:\.\d+)+\.?\s+\p{Lu}/u.test(t)) return false;
  if (/[.,;:!?]$/.test(t)) return false;
  if (HEADING_WORDS.test(t)) return true;
  if (/^\d+(?:\.\d+)*\.?\s+\p{Lu}[^.]{2,70}$/u.test(t)) return true;                   // "2.1 Cell structure"
  const letters = t.replace(/[^\p{L}]/gu, '');
  return letters.length >= 4 && letters === letters.toUpperCase() && t.split(/\s+/).length <= 10; // TÍTULO EN MAYÚSCULAS
}

/** Divide un texto en secciones por sus títulos (# markdown, numerados, "Tema 3", MAYÚSCULAS). Sin títulos: una sola sección. */
export function splitSections(text: string, fallback = ''): Section[] {
  const out: Section[] = [];
  let cur: Section = { heading: fallback, body: '' };
  for (const line of cleanText(text).split('\n')) {
    if (isHeading(line)) {
      if (cur.body.trim()) out.push({ heading: cur.heading, body: cur.body.trim() });
      cur = { heading: line.replace(/^#{1,6}\s+/, '').trim(), body: '' };
    } else cur.body += line + '\n';
  }
  if (cur.body.trim()) out.push({ heading: cur.heading, body: cur.body.trim() });
  return out;
}

/** Frases de un párrafo (corta en . ! ? seguidos de mayúscula, número o signo de apertura). */
export function sentencesOf(s: string): string[] {
  // cada viñeta es una frase aparte (\u0001 marca el corte aunque no acabe en punto)
  return s.replace(/[ \t]*\n[ \t]*[-*•▪●◦][ \t]+/g, '\u0001').replace(/^\s*[-*•▪●◦]\s+/, '')
    .replace(/\s+/g, ' ').trim()
    .split(/(?<=[.!?…])\s+(?=[\p{Lu}\d¿¡"“(])|\u0001/u).map((x) => x.trim()).filter(Boolean);
}

/** Palabras con contenido de un texto (sin palabras vacías ni de plantilla), las más repetidas primero y una por raíz.
 *  Se devuelven tal como se escriben (en minúsculas): sirven de etiqueta legible para las ideas clave. */
export function contentWords(text: string, n: number, skip: (normalized: string) => boolean = () => false): string[] {
  const seen = new Map<string, { w: string; n: number; at: number }>();
  let at = 0;
  for (const w of text.match(/\p{L}[\p{L}\p{N}'’-]*/gu) ?? []) {
    const nw = norm(w);
    if (nw.length < 5 || isStop(nw) || JOB_STOP.has(nw) || skip(nw)) continue;
    const s = stem(nw);
    if (!s) continue;
    const e = seen.get(s);
    if (e) e.n++; else seen.set(s, { w: w.toLowerCase(), n: 1, at: at++ });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.at - b.at).slice(0, n).map((e) => e.w);
}

// ---------- Pares pregunta / respuesta ----------
export interface QA { q: string; a: string }

const Q_MARK = /^\s*(?:[-*•]\s*)?(?:\d+[.)]\s*)?(?:\*\*|__)?(?:(?:q|p)\s*\d*\s*:|(?:pregunta|question)\s*\d*\s*[:.)\-])(?:\*\*|__)?\s*(.*)$/i;
const A_MARK = /^\s*(?:[-*•]\s*)?(?:\*\*|__)?(?:(?:a|r)\s*\d*\s*:|(?:respuesta|answer)\s*\d*\s*[:.)\-])(?:\*\*|__)?\s*(.*)$/i;

/** Pares "Q: … / A: …" (también P:/R:, Pregunta:/Respuesta:). Sin marcas: una línea que acaba en «?» es la pregunta y lo que sigue, la respuesta. */
export function parseQA(text: string): QA[] {
  const lines = cleanText(text).split('\n');
  const out: QA[] = [];
  let cur: { q: string; a: string; mode: 'q' | 'a' } | null = null;
  const flush = () => { if (cur && cur.q.trim() && cur.a.trim().length >= 3) out.push({ q: cur.q.replace(/\s+/g, ' ').trim(), a: cur.a.replace(/[ \t]+/g, ' ').trim() }); cur = null; };
  for (const line of lines) {
    const qm = line.match(Q_MARK), am = line.match(A_MARK);
    if (qm) { flush(); cur = { q: qm[1], a: '', mode: 'q' }; }
    else if (am && cur) { cur.mode = 'a'; cur.a = am[1]; }
    else if (cur && line.trim()) { if (cur.mode === 'q') cur.q += ' ' + line.trim(); else cur.a += (cur.a ? '\n' : '') + line.trim(); }
  }
  flush();
  if (out.length) return out;

  // Sin marcas: líneas que terminan en «?»
  const isQ = (l: string) => { const t = l.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, ''); return t.length >= 8 && t.length <= 240 && /[?？]$/.test(t); };
  for (const line of lines) {
    if (isQ(line)) { flush(); cur = { q: line.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, '').replace(/\*\*|__/g, ''), a: '', mode: 'a' }; }
    else if (cur && line.trim()) cur.a += (cur.a ? '\n' : '') + line.trim();
  }
  flush();
  return out.filter((p) => p.a.length >= 15);
}

// ---------- Habilidades: lo que pide la oferta frente a lo que dice tu CV ----------
// "Visible/Español|otras formas": la primera parte es lo que se muestra; el resto sirve para reconocerla.
const SKILLS = [
  'JavaScript|js', 'TypeScript', 'Python', 'Java', 'C#', 'C++', 'Go|golang', 'Rust', 'PHP', 'Ruby', 'Swift', 'Kotlin', 'SQL', 'MySQL', 'PostgreSQL|postgres', 'MongoDB', 'Redis',
  'React', 'Angular', 'Vue', 'Node.js|nodejs|node js', 'Django', 'Flask', 'Spring', '.NET|dotnet', 'HTML', 'CSS', 'Tailwind', 'AWS|amazon web services', 'Azure', 'GCP|google cloud',
  'Docker', 'Kubernetes|k8s', 'Terraform', 'Linux', 'Git', 'GitHub', 'GitLab', 'CI/CD|cicd|ci cd', 'Jenkins', 'REST|restful', 'GraphQL', 'API|apis', 'Microservices/Microservicios',
  'Agile/Ágil|agil', 'Scrum', 'Kanban', 'Jira', 'Figma', 'Photoshop', 'Excel', 'Power BI|powerbi', 'Tableau', 'SAP', 'Salesforce', 'Machine learning/Aprendizaje automático|aprendizaje automatico',
  'Data analysis/Análisis de datos|analisis de datos', 'Statistics/Estadística|estadistica', 'SEO', 'Google Analytics', 'WordPress', 'Shopify', 'AutoCAD', 'MATLAB', 'TensorFlow', 'PyTorch',
  'Pandas', 'Spark', 'Kafka', 'Selenium', 'Cypress', 'Jest', 'DevOps', 'Cybersecurity/Ciberseguridad', 'CRM', 'ERP', 'QuickBooks', 'UX', 'Accounting/Contabilidad',
  'Budgeting/Presupuestos|presupuesto', 'Recruiting/Reclutamiento', 'Payroll/Nómina|nomina', 'Customer service/Atención al cliente|atencion al cliente', 'Sales/Ventas|ventas', 'Marketing',
  'Copywriting', 'Social media/Redes sociales|redes sociales', 'Project management/Gestión de proyectos|gestion de proyectos|gestion de proyecto', 'Product management/Gestión de producto|gestion de producto',
  'Negotiation/Negociación|negociacion', 'Leadership/Liderazgo|liderazgo', 'Communication/Comunicación|comunicacion', 'Teamwork/Trabajo en equipo|trabajo en equipo|collaboration|colaboracion',
  'Problem solving/Resolución de problemas|resolucion de problemas', 'Time management/Gestión del tiempo|gestion del tiempo', 'Presentations/Presentaciones|presentaciones',
  'Critical thinking/Pensamiento crítico|pensamiento critico', 'Adaptability/Adaptabilidad', 'Creativity/Creatividad', 'Mentoring/Mentoría|mentoria', 'English/Inglés|ingles', 'Stakeholder management/Gestión de interesados|stakeholders',
  // Automatización e integraciones
  'Automation/Automatización|automatizacion|automatizar|automate|automatizado|automatizados|workflow automation', 'n8n', 'Zapier', 'Make.com|integromat|make com', 'Power Automate', 'Retool', 'UiPath', 'RPA',
  'Slack', 'Google Workspace|g suite|google sheets|google drive', 'Airtable', 'Notion', 'HubSpot', 'WooCommerce', 'Webhooks|webhook', 'OAuth', 'JSON', 'ETL', 'Data pipelines/Pipelines de datos|pipelines|data pipeline',
  'Scripting|scripts|script', 'Bash', 'PowerShell', 'Playwright', 'Streamlit', 'Dashboards/Paneles de control|dashboard|paneles de control|panel de control', 'Backend|back end|back-end|desarrollo backend',
  'LLM/LLMs|llms|large language model', 'OpenAI|gpt|chatgpt', 'AI/IA|inteligencia artificial|artificial intelligence', 'Monitoring/Monitoreo|monitoreo|observability|observabilidad',
];

interface SkillDef { en: string; es: string; res: RegExp[] }
const NO_SPLIT = new Set(['CI/CD']);                               // la barra es parte del nombre, no separa inglés/español
const SKILL_DEFS: SkillDef[] = SKILLS.map((s) => {
  const [head, ...rest] = s.split('|');
  const names = NO_SPLIT.has(head) ? [head] : head.split('/');
  const [en, es] = names;
  const forms = [...new Set([...names, ...rest].map(norm))];
  return { en, es: es ?? en, res: forms.map((f) => new RegExp(`(?<![a-z0-9])${escapeRe(f)}(?![a-z0-9]|\\+\\+)`, 'g')) };
});

const countOf = (d: SkillDef, n: string) => d.res.reduce((a, r) => a + (n.match(r) ?? []).length, 0);
export const skillName = (d: { en: string; es: string }, lang: Lang) => (lang === 'es' ? d.es : d.en);

/** Habilidades conocidas que aparecen en un texto, con las veces que salen. */
export function findSkills(text: string, lang: Lang = 'en'): SkillHit[] {
  const n = norm(text);
  return SKILL_DEFS.map((d) => ({ name: skillName(d, lang), n: countOf(d, n) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
}

// Palabras de plantilla de las ofertas, que no dicen nada del puesto
const JOB_STOP = new Set(('experience working team years year ability strong skills required preferred looking company position candidate responsibilities requirements qualifications ' +
  'benefits opportunity join role including knowledge related must will also well using work etc great good excellent proven within across new help support business ' +
  'experiencia trabajo equipo anos capacidad requisitos responsabilidades puesto empresa buscamos conocimientos ofrecemos habilidades incluye deseable valorable requerido ' +
  'oferta funciones perfil contrato jornada salario mas menos tener ser estar hacer nuestro nuestra forma parte').split(' '));

/** Palabras que se repiten en un texto (≥ 2 veces), sin las de plantilla: los temas de la oferta que no son habilidades de la lista. */
function recurring(text: string, max = 14): string[] {
  const seen = new Map<string, { w: string; n: number }>();
  for (const w of norm(text).split(/[^a-z0-9]+/)) {
    if (w.length < 5 || isStop(w) || JOB_STOP.has(w) || /^\d+$/.test(w)) continue;
    const s = stem(w);
    const e = seen.get(s);
    if (e) e.n++; else seen.set(s, { w, n: 1 });
  }
  return [...seen.values()].filter((e) => e.n >= 2).sort((a, b) => b.n - a.n).slice(0, max).map((e) => e.w);
}

/** Lo que pide la oferta frente a lo que dice tu CV: habilidades que ya tienes, las que faltan y otros temas repetidos. */
export function gapAnalysis(job: string, cv: string, lang: Lang = 'en'): GapReport {
  const nj = norm(job), nc = norm(cv);
  const matched: SkillHit[] = [], missing: SkillHit[] = [];
  for (const d of SKILL_DEFS) {
    const inJob = countOf(d, nj);
    if (!inJob) continue;
    (countOf(d, nc) ? matched : missing).push({ name: skillName(d, lang), n: inJob });
  }
  const jobSkills = new Set(SKILL_DEFS.filter((d) => countOf(d, nj)).map((d) => d.en));
  const extra = SKILL_DEFS.filter((d) => countOf(d, nc) && !jobSkills.has(d.en)).map((d) => skillName(d, lang)).slice(0, 12);
  const cvStems = new Set(terms(cv));
  const rec = recurring(job);
  return {
    matched: matched.sort((a, b) => b.n - a.n), missing: missing.sort((a, b) => b.n - a.n), extra,
    keywords: { have: rec.filter((w) => cvStems.has(stem(w))), lack: rec.filter((w) => !cvStems.has(stem(w))) },
  };
}

// ---------- Preguntas generadas a partir de tus documentos (plantillas, sin IA) ----------
const TPL = {
  en: {
    exp: (s: string) => `The posting asks for ${s}. Tell me about a time you used it and what came out of it.`,
    gap: (s: string) => `The role asks for ${s}, which I don't see on your CV. How would you get up to speed quickly?`,
    metric: (l: string) => `Your CV says: "${l}". Walk me through how you achieved that.`,
    duty: (l: string) => `One of the responsibilities is: "${l}". How would you approach it, based on your experience?`,
  },
  es: {
    exp: (s: string) => `La oferta pide ${s}. Cuéntame una ocasión en la que lo usaste y qué resultó.`,
    gap: (s: string) => `El puesto pide ${s}, que no veo en tu CV. ¿Cómo te pondrías al día rápidamente?`,
    metric: (l: string) => `Tu CV dice: «${l}». Explícame cómo lo lograste.`,
    duty: (l: string) => `Una de las responsabilidades es: «${l}». ¿Cómo la abordarías según tu experiencia?`,
  },
} as const;

const BULLET = /^\s*(?:[-*•▪●◦]|\d+[.)])\s+/;
const strip = (l: string) => l.replace(BULLET, '').replace(/\*\*|__/g, '').trim();
const clipLine = (l: string, n = 170) => (l.length > n ? l.slice(0, n).replace(/\s+\S*$/, '') + '…' : l);
const GENERIC_KEYS = ['result|resultado|impact|impacto|logro', 'example|ejemplo|project|proyecto'];
/** ¿La línea del CV lleva una cifra de logro? (porcentajes, importes, cantidades; los años no cuentan) */
/** Líneas de contacto (correo, teléfono, enlaces): no son un logro del que preguntar. */
const CONTACT = /@|https?:|www\.|linkedin|github\.com|\+\d|\d[\d\s-]{8,}/i;
const hasMetric =(l: string) => /\d+(?:[.,]\d+)?\s*(?:%|k\b|m\b|x\b)|[$€£]\s*\d|\d{2,}|\d+\s*(?:million|millones|users|usuarios|clients|clientes|customers|hours|horas|days|dias|días|weeks|semanas|people|personas)/i
  .test(l.replace(/\b(?:19|20)\d\d\b/g, ''));

/** Preguntas que haría alguien que ha leído tu CV y la oferta: experiencia en lo que piden, huecos y cifras de tu CV. */
export function questionsFromDocs(o: { job?: string; cv?: string; lang: Lang; jobTitle?: string; cvTitle?: string }): Question[] {
  const tpl = TPL[o.lang];
  const out: Question[] = [];
  const add = (kind: string, level: Level, text: string, star: boolean, keys: string[], tip: string, outline: string, from: string | undefined, ref: string) =>
    out.push({ id: 'd' + hash(kind + text), level, cat: 'docs', src: 'docs', text, tip, outline, keys, star, from, ref: `${kind}:${ref}` });
  const skillKey = (name: string) => SKILL_DEFS.find((d) => d.en === name || d.es === name)?.en ?? name;
  const job = o.job?.trim() ?? '', cv = o.cv?.trim() ?? '';

  if (job) {
    const gap = cv ? gapAnalysis(job, cv, o.lang) : null;
    const wanted = findSkills(job, o.lang);
    const have = gap ? new Set(gap.matched.map((m) => m.name)) : new Set<string>();
    const top = wanted.filter((s) => !gap || have.has(s.name)).slice(0, 6);
    for (const s of top) {
      add('exp', 2, tpl.exp(s.name), true, [s.name.toLowerCase(), ...GENERIC_KEYS],
        T('They want proof, not a claim: one real situation where you used it.'),
        T('Where you used it and why → what exactly you did with it → the result, with numbers if you can → what you would do better now.'), o.jobTitle, skillKey(s.name));
    }
    if (gap) for (const s of gap.missing.slice(0, 4)) {
      add('gap', 3, tpl.gap(s.name), false, [s.name.toLowerCase(), 'learn|aprender|aprendo|aprendizaje', 'plan|planificar|pasos|steps', ...GENERIC_KEYS.slice(1)],
        T('Being honest about a gap is fine. They look for a concrete plan and for related experience you can build on.'),
        T('Admit what you have not done yet → the closest related experience you have → how you would learn it (resources, mentor, first project) → how fast you can be useful.'), o.jobTitle, skillKey(s.name));
    }
    // Responsabilidades: viñetas de la oferta que mencionan alguna habilidad o empiezan con un verbo de acción
    const duties = job.split('\n').filter((l) => BULLET.test(l)).map(strip).filter((l) => l.length >= 30 && l.length <= 200);
    for (const l of duties.slice(0, 4)) {
      add('duty', 2, tpl.duty(clipLine(l)), false, [...contentWords(l, 4), ...GENERIC_KEYS.slice(1)],
        T('They want to hear how you would actually do it, based on something you have done before.'),
        T('Restate the goal → your approach in steps → a similar thing you have done → how you would measure that it went well.'), o.jobTitle, clipLine(l));
    }
  }
  if (cv) {
    const metrics = cv.split('\n').map(strip).filter((l) => l.length >= 25 && l.length <= 240 && hasMetric(l) && !CONTACT.test(l));
    for (const l of metrics.slice(0, 4)) {
      add('metric', 3, tpl.metric(clipLine(l)), true, [...contentWords(l, 3), ...GENERIC_KEYS],
        T('Any number on your CV can be questioned. Know where it came from, what YOU did and what it was measured against.'),
        T('Context and baseline → what you did → how the number was measured → what you learned or would repeat.'), o.cvTitle, clipLine(l));
    }
  }
  return out;
}

/** Preguntas propias: un banco de entrevista en formato Q:/A: (la respuesta modelo es opcional). Una etiqueta [básico|intermedio|avanzado] al inicio fija el nivel. */
export function questionsFromPack(text: string, from: string): Question[] {
  const LEVEL = /^\s*\[(basic|b[aá]sico|intermediate|intermedio|advanced|avanzado|1|2|3)\]\s*/i;
  const lv = (tag: string): Level => { const t = norm(tag); return t === '1' || t === 'basic' || t === 'basico' ? 1 : t === '3' || t === 'advanced' || t === 'avanzado' ? 3 : 2; };
  return parseQA(text).map(({ q, a }) => {
    const m = q.match(LEVEL);
    const qt = q.replace(LEVEL, '').trim();
    const keys = contentWords(a, 8);
    return {
      id: 'c' + hash(qt), level: m ? lv(m[1]) : 2, cat: 'custom' as const, src: 'custom' as const, text: qt,
      tip: T('From your own question bank. The checks look for the main ideas of the answer you wrote.'),
      outline: a.length > 700 ? a.slice(0, 700) + '…' : a, keys, star: false, from,
    };
  }).filter((x) => x.text.length >= 6);
}
