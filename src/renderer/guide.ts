// Ayudas SIN IA para no empezar en blanco: plantillas de respuesta con huecos, un constructor paso a paso que arma la respuesta
// contigo, pistas que se revelan poco a poco, frases para dar una clase y los niveles de experiencia. Todo puro (sin DOM).
import { T } from '../i18n';

export type Kind = 'star' | 'intro' | 'situational' | 'closing' | 'meeting' | 'generic';
export type L = 'en' | 'es';

export const kindOf = (q: { star: boolean; cat: string }): Kind =>
  q.star ? 'star' : q.cat === 'intro' ? 'intro' : q.cat === 'situational' || q.cat === 'thinking' ? 'situational'
    : q.cat === 'closing' ? 'closing' : q.cat === 'meeting' ? 'meeting' : 'generic';

// ---------- Plantilla de respuesta: en el idioma de la PRÁCTICA, con [huecos] que completas con tus datos ----------
const TEMPLATES: Record<L, Record<Kind, string>> = {
  en: {
    star: 'At [company or school], [situation: what was happening]. My task was to [what you had to achieve]. So I [action 1], [action 2] and [action 3]. As a result, [result, with a number], and I learned [lesson].',
    intro: "I'm a [role] with [years] years of experience in [field]. At [company] I [achievement, with a number]. I'm interested in this role because [reason that connects with the job].",
    situational: 'First, I would make sure I understand [the goal] by [asking or checking data]. Then I would [step 1] and [step 2], keeping [who] informed. To know it worked I would check [measure]; the main risk would be [risk], and I would handle it by [plan].',
    closing: "Yes, thank you. I'd like to know [a question about the team or its challenges]. Also, what are the next steps in the process? I'm excited about this role because [why you fit].",
    meeting: 'My main point is that [your position]. The reason is [one fact or reason]. As a next step, I propose that [who] [does what] by [when].',
    generic: '[Your main idea in one sentence]. For example, [a concrete situation or fact]. That is why [how it connects with the job].',
  },
  es: {
    star: 'En [empresa o centro], [situación: qué pasaba]. Mi tarea era [lo que tenías que lograr]. Así que [acción 1], [acción 2] y [acción 3]. Como resultado, [resultado, con una cifra], y aprendí [aprendizaje].',
    intro: 'Soy [puesto] con [años] años de experiencia en [área]. En [empresa] [logro, con una cifra]. Me interesa este puesto porque [motivo que conecte con la oferta].',
    situational: 'Primero me aseguraría de entender [el objetivo] [preguntando o revisando datos]. Después [paso 1] y [paso 2], manteniendo informado a [quién]. Para saber que funcionó revisaría [medida]; el riesgo principal sería [riesgo], y lo resolvería [cómo].',
    closing: 'Sí, gracias. Me gustaría saber [una pregunta sobre el equipo o sus retos]. Además, ¿cuáles son los siguientes pasos del proceso? Me entusiasma este puesto porque [por qué encajas].',
    meeting: 'Mi idea principal es que [tu postura]. El motivo es [un dato o una razón]. Como siguiente paso, propongo que [quién] [haga qué] para [cuándo].',
    generic: '[Tu idea principal en una frase]. Por ejemplo, [una situación o un dato concreto]. Por eso [cómo se conecta con el puesto].',
  },
};
export const template = (k: Kind, lang: L) => TEMPLATES[lang][k];
/** Cuántos [huecos] quedan por completar en un texto. */
export const blanks = (s: string) => (s.match(/\[[^\]]+\]/g) ?? []).length;

// ---------- Constructor paso a paso: te pregunta cada parte y une tus frases con conectores del idioma de la práctica ----------
export interface Step { ask: string; example: string; lead: Record<L, string> }

/** Los pasos según el tipo de pregunta. La pregunta de cada paso y su ejemplo, en el idioma de la interfaz. */
export function builderSteps(k: Kind): Step[] {
  switch (k) {
    case 'star': return [
      { ask: T('Situation: where were you and what was going on? One or two sentences.'), example: T('E.g. At my last job, two systems did not share data and the team copied it by hand.'), lead: { en: '', es: '' } },
      { ask: T('Task: what did you have to achieve or solve?'), example: T('E.g. I had to automate the hand-off between them.'), lead: { en: 'My goal was clear:', es: 'Mi objetivo era claro:' } },
      { ask: T('Action: what did YOU do, step by step?'), example: T('E.g. I designed a webhook, added retries and logged every call.'), lead: { en: 'So', es: 'Así que' } },
      { ask: T('Result: how did it end? Add a number if you can.'), example: T('E.g. We saved 6 hours a week and stopped losing requests.'), lead: { en: 'As a result,', es: 'Como resultado,' } },
    ];
    case 'intro': return [
      { ask: T('Present: who are you professionally today?'), example: T('E.g. I am a backend developer with three years of experience building APIs.'), lead: { en: '', es: '' } },
      { ask: T('Past: one achievement that fits this job.'), example: T('E.g. At Acme I automated billing and cut errors by half.'), lead: { en: 'One thing I am proud of:', es: 'Un logro del que estoy orgulloso:' } },
      { ask: T('Future: why do you want this job now?'), example: T('E.g. I want to grow in automation, which is the core of this role.'), lead: { en: 'That is why', es: 'Por eso' } },
    ];
    case 'situational': return [
      { ask: T('Clarify: what is the goal, and what would you check first?'), example: T('E.g. I would first ask what the deadline is and who is affected.'), lead: { en: '', es: '' } },
      { ask: T('Plan: which steps would you take, in order?'), example: T('E.g. I would list the tasks, rank them by impact and agree on priorities.'), lead: { en: 'Then', es: 'Después,' } },
      { ask: T('Check: how would you know it worked, and what is the main risk?'), example: T('E.g. I would review the results after a week; the risk is missing a key task.'), lead: { en: 'To check it worked,', es: 'Para comprobar que funcionó,' } },
    ];
    case 'closing': return [
      { ask: T('A question about the team or its challenges.'), example: T('E.g. What is the biggest challenge the team faces this year?'), lead: { en: '', es: '' } },
      { ask: T('A question about the next steps of the process.'), example: T('E.g. What are the next steps after this interview?'), lead: { en: 'Also,', es: 'Además,' } },
      { ask: T('Why you fit, in one sentence.'), example: T('E.g. My experience with automation fits what you need.'), lead: { en: 'Thank you, I am excited about this role because', es: 'Gracias, me entusiasma este puesto porque' } },
    ];
    case 'meeting': return [
      { ask: T('Your main point, in one sentence.'), example: T('E.g. I think we should launch to one team first.'), lead: { en: '', es: '' } },
      { ask: T('One reason or fact that supports it.'), example: T('E.g. Last month the pilot reduced errors by 30%.'), lead: { en: 'The reason is that', es: 'El motivo es que' } },
      { ask: T('The next step: who does what, and by when?'), example: T('E.g. I will send the plan to everyone by Friday.'), lead: { en: 'As a next step,', es: 'Como siguiente paso,' } },
    ];
    default: return [
      { ask: T('Your main idea, in one sentence.'), example: T('E.g. I learn fast and I like to solve problems.'), lead: { en: '', es: '' } },
      { ask: T('An example or a fact that proves it.'), example: T('E.g. In my last project I learned a new tool in a week and used it to fix a bug.'), lead: { en: 'For example,', es: 'Por ejemplo,' } },
      { ask: T('Why it matters for this job.'), example: T('E.g. This job changes fast, so learning quickly helps the team.'), lead: { en: 'That is why', es: 'Por eso' } },
    ];
  }
}

/** Une tus frases en una respuesta: añade el conector, pone mayúscula y punto final donde falten. */
export function assemble(parts: string[], leads: string[]): string {
  const out: string[] = [];
  parts.forEach((raw, i) => {
    let s = raw.trim().replace(/\s+/g, ' ');
    if (!s) return;
    const lead = (leads[i] ?? '').trim();
    if (lead) {
      // tras un conector, la frase sigue en minúscula (salvo «I» y siglas); si ya empieza igual que el conector, no se repite
      if (s.toLowerCase().startsWith(lead.toLowerCase().replace(/[,:]$/, ''))) { /* ya lo trae */ }
      else {
        const first = s.split(' ')[0];
        const keep = first === 'I' || first.startsWith("I'") || /^[A-ZÁÉÍÓÚÑ]{2,}/.test(first);
        s = `${lead} ${keep ? s : s[0].toLowerCase() + s.slice(1)}`;
      }
    }
    s = s[0].toUpperCase() + s.slice(1);
    if (!/[.!?…»"')]$/.test(s)) s += '.';
    out.push(s);
  });
  return out.join(' ');
}

/** Las ideas clave de una pregunta, en el idioma pedido ("english|español|raíz": la 1.ª es inglés, la 2.ª español). */
export const keyLabels = (keys: string[], lang: L) => keys.map((k) => k.split('|')[lang === 'es' ? 1 : 0] ?? k.split('|')[0]).filter(Boolean);

// ---------- Pistas de las tarjetas: primero la forma, luego el comienzo ----------
/** 1: número de palabras y primera letra · 2: la primera mitad, con el resto en huecos. */
export function cardHint(back: string, level: 1 | 2): string {
  const words = back.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  if (level === 1) return T('{n} words · starts with «{x}…»', { n: words.length, x: words[0].slice(0, Math.min(3, Math.ceil(words[0].length / 2))) });
  const show = Math.max(1, Math.ceil(words.length * 0.45));
  return [...words.slice(0, show), ...words.slice(show).map((w) => '_'.repeat(Math.min(6, Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length))))].join(' ');
}

/** Comodín 50/50: dos opciones incorrectas para tachar (o una si solo hay tres). */
export function fiftyFifty(n: number, answer: number, rng: () => number = Math.random): number[] {
  const wrong = [...Array(n).keys()].filter((i) => i !== answer);
  for (let i = wrong.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [wrong[i], wrong[j]] = [wrong[j], wrong[i]]; }
  return wrong.slice(0, Math.min(2, Math.max(0, n - 2)));
}

// ---------- Experiencia y niveles ----------
/** El nivel n empieza en 50·n·(n−1) puntos: 0, 100, 300, 600, 1000… (cada nivel cuesta un poco más). */
export function levelOf(xp: number): { level: number; from: number; to: number } {
  let n = 1;
  while (50 * (n + 1) * n <= xp) n++;
  return { level: n, from: 50 * n * (n - 1), to: 50 * (n + 1) * n };
}
/** Puntos por una respuesta evaluada: uno por cada 10 de nota, más 5 si es una buena respuesta. */
export const answerXp = (score: number) => Math.round(score / 10) + (score >= 75 ? 5 : 0);

// ---------- Enseñar: qué decir en cada momento de la clase ----------
export function sayIt(phase: string): string[] {
  const is = (k: string) => phase === T(k) || phase === k;
  if (is('Warm-up')) return [T('«Before we start, think about this for a moment: …»'), T('«Raise your hand if you have ever …»')];
  if (is('Present the objectives')) return [T('«Today we are going to learn three things: …»'), T('«By the end of the class you will be able to …»')];
  if (is('Direct instruction')) return [T('«Let us start with the key idea: …»'), T('«Here is an example to make it concrete: …»')];
  if (is('Guided practice')) return [T('«Let us solve this one together. What should we do first?»'), T('«Who can tell me the next step?»')];
  if (is('Independent practice')) return [T('«Now try it on your own (or in pairs) for five minutes.»'), T('«When you finish, compare your answer with a partner.»')];
  if (is('Wrap-up')) return [T('«In one sentence, what did we learn today?»'), T('«Next class we will continue with …»')];
  return [];
}

/** Palabras con contenido de un texto (para comparar una respuesta con la de tus apuntes). */
export function contentWords(text: string, max = 8): string[] {
  const stop = new Set('that this with from have they their there which about would could should because into when where what were been being also than then them your more most such only very will some other these those while para como pero porque cuando donde sobre entre desde hasta este esta estos estas tiene tienen puede pueden también muy más menos cada otro otra otros otras ellos ellas nuestro nuestra'.split(' '));
  const seen = new Set<string>(), out: string[] = [];
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}]{5,}/gu) ?? []) {
    if (stop.has(w) || seen.has(w)) continue;
    seen.add(w); out.push(w);
    if (out.length >= max) break;
  }
  return out;
}
