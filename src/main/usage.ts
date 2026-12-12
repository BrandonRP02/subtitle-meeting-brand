// Contador de uso de la IA: peticiones y tokens del día. La cuota gratuita de Google se reinicia a medianoche, hora del
// Pacífico, así que el "día" se cuenta en esa zona. Se guarda en disco para que sobreviva a reinicios de la app.
import { app } from 'electron';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';

interface Day { day: string; requests: number; tokens: number }

const file = () => join(app.getPath('userData'), 'data', 'usage.json');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

let cur: Day | null = null;
let saveTimer: NodeJS.Timeout | null = null;
let listener: (d: Day) => void = () => {};

function load(): Day {
  const d = today();
  if (cur && cur.day === d) return cur;
  try {
    const saved = JSON.parse(readFileSync(file(), 'utf8')) as Day;
    cur = saved.day === d ? saved : { day: d, requests: 0, tokens: 0 };
  } catch { cur = { day: d, requests: 0, tokens: 0 }; }
  return cur;
}

export const usageToday = (): Day => ({ ...load() });
export const onUsage = (fn: (d: Day) => void) => { listener = fn; };

/** Anota una petición al proveedor de IA (y sus tokens, cuando la respuesta los informa). */
export function recordRequest(tokens = 0) {
  const d = load();
  d.requests++;
  d.tokens += tokens;
  listener({ ...d });
  if (!saveTimer) { saveTimer = setTimeout(() => { saveTimer = null; try { writeFileSync(file(), JSON.stringify(cur)); } catch { /* sin disco */ } }, 3000); saveTimer.unref?.(); }
}
/** Suma tokens a la última petición (llegan al final del streaming). */
export function addTokens(tokens: number) {
  if (!tokens) return;
  const d = load();
  d.tokens += tokens;
  listener({ ...d });
}
export function flushUsage() { if (cur) try { writeFileSync(file(), JSON.stringify(cur)); } catch { /* sin disco */ } }
