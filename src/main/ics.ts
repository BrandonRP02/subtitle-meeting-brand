import { T } from '../i18n';
// Lector de calendarios iCalendar (.ics): la "dirección secreta en formato iCal" de Google Calendar o el enlace
// "Publicar calendario" (ICS) de Outlook. Sin OAuth ni cuentas: solo se lee el enlace privado que pegas en Ajustes.
// Soporta: eventos con hora (UTC, hora local o TZID), repeticiones habituales (RRULE DAILY/WEEKLY/MONTHLY/YEARLY con
// INTERVAL, COUNT, UNTIL, BYDAY), excepciones (EXDATE) y cambios de una sola repetición (RECURRENCE-ID).

export interface CalEvent {
  uid: string;
  title: string;
  start: number; // ms (UTC)
  end: number;
  description?: string;
  location?: string;
  attendees: { name: string; email?: string }[];
}

interface Prop { name: string; params: Record<string, string>; value: string }

/** Desdobla las líneas (RFC 5545: una línea que empieza por espacio continúa la anterior) y separa nombre, parámetros y valor. */
function parseLines(text: string): Prop[] {
  const raw = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out: Prop[] = [];
  for (const line of raw) {
    if (!line.trim()) continue;
    // el valor empieza en el primer ":" que no esté dentro de comillas
    let q = false, i = 0;
    for (; i < line.length; i++) { if (line[i] === '"') q = !q; else if (line[i] === ':' && !q) break; }
    const head = line.slice(0, i), value = line.slice(i + 1);
    const [name, ...ps] = head.split(';');
    const params: Record<string, string> = {};
    for (const p of ps) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ''); }
    out.push({ name: name.toUpperCase(), params, value });
  }
  return out;
}

const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

// Nombres de zona horaria de Windows (Outlook) → IANA. Los más habituales en ES/LatAm/EE. UU.
const WIN_TZ: Record<string, string> = {
  'SA Pacific Standard Time': 'America/Bogota', 'Central Standard Time (Mexico)': 'America/Mexico_City',
  'Central America Standard Time': 'America/Guatemala', 'Pacific SA Standard Time': 'America/Santiago',
  'Argentina Standard Time': 'America/Argentina/Buenos_Aires', 'E. South America Standard Time': 'America/Sao_Paulo',
  'Venezuela Standard Time': 'America/Caracas', 'SA Western Standard Time': 'America/La_Paz',
  'Romance Standard Time': 'Europe/Madrid', 'W. Europe Standard Time': 'Europe/Berlin', 'GMT Standard Time': 'Europe/London',
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles', UTC: 'UTC',
};

/** Diferencia (ms) entre la hora de pared de una zona y UTC en un instante dado. */
function tzOffset(tz: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - utcMs;
}

/** Convierte una hora de pared (en ms "como si fuera UTC") de la zona `tz` a un instante UTC real. */
function wallToUtc(wall: number, tz: string | undefined): number {
  const zone = tz ? (WIN_TZ[tz] ?? tz) : undefined;
  if (!zone) { // hora "flotante": hora local del PC
    const d = new Date(wall);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime();
  }
  try {
    let t = wall - tzOffset(zone, wall);
    t = wall - tzOffset(zone, t); // segunda pasada: corrige los cambios de horario (DST)
    return t;
  } catch { return wallToUtc(wall, undefined); } // zona desconocida: hora local
}

/** Fecha iCal → { hora de pared, si es UTC, si es de día completo }. */
function parseDate(p: Prop): { wall: number; utc: boolean; allDay: boolean } | null {
  const m = p.value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  return { wall, utc: !!m[7], allDay: !m[4] };
}
const toUtc = (p: Prop) => { const d = parseDate(p); return d ? (d.utc ? d.wall : wallToUtc(d.wall, p.params.TZID)) : NaN; };

const DAY = 86400000;
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Horas de pared de cada repetición dentro de [from, to] (en hora de pared de la zona del evento). */
function expand(rrule: string, startWall: number, fromWall: number, toWall: number): number[] {
  const r: Record<string, string> = {};
  for (const kv of rrule.split(';')) { const [k, v] = kv.split('='); if (k && v) r[k.toUpperCase()] = v; }
  const freq = r.FREQ, interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? parseDate({ name: '', params: {}, value: r.UNTIL })?.wall ?? Infinity : Infinity;
  const byday = (r.BYDAY ?? '').split(',').map((d) => d.replace(/^[+-]?\d+/, '')).filter((d) => WD.includes(d)).map((d) => WD.indexOf(d));
  const out: number[] = [];
  let n = 0;
  const push = (t: number) => { if (t < startWall || t > until || n >= count) return false; n++; if (t >= fromWall && t <= toWall) out.push(t); return true; };
  const s = new Date(startWall);
  for (let i = 0; i < 3000 && n < count; i++) {
    let base: number;
    if (freq === 'DAILY') base = startWall + i * interval * DAY;
    else if (freq === 'WEEKLY') base = startWall + i * interval * 7 * DAY;
    else if (freq === 'MONTHLY') base = Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + i * interval, s.getUTCDate(), s.getUTCHours(), s.getUTCMinutes());
    else if (freq === 'YEARLY') base = Date.UTC(s.getUTCFullYear() + i * interval, s.getUTCMonth(), s.getUTCDate(), s.getUTCHours(), s.getUTCMinutes());
    else { push(startWall); break; }
    if (base > Math.min(toWall, until)) break;
    if (freq === 'WEEKLY' && byday.length) {
      // la semana de "base" empieza el día de la semana del evento original: se recorren sus 7 días
      for (let d = 0; d < 7; d++) { const t = base + d * DAY; if (byday.includes(new Date(t).getUTCDay())) push(t); }
    } else push(base);
  }
  return out;
}

/** Eventos (con hora) que caen en [from, to], ordenados por inicio. */
export function parseIcs(text: string, from: number, to: number): CalEvent[] {
  const props = parseLines(text);
  const events: Prop[][] = [];
  let cur: Prop[] | null = null;
  for (const p of props) {
    if (p.name === 'BEGIN' && p.value.toUpperCase() === 'VEVENT') cur = [];
    else if (p.name === 'END' && p.value.toUpperCase() === 'VEVENT') { if (cur) events.push(cur); cur = null; }
    else if (cur) cur.push(p);
  }
  const out: CalEvent[] = [];
  const overrides = new Map<string, Set<number>>(); // UID → instancias reemplazadas por un RECURRENCE-ID
  for (const ev of events) {
    const rid = ev.find((p) => p.name === 'RECURRENCE-ID');
    const uid = ev.find((p) => p.name === 'UID')?.value ?? '';
    if (rid) { const t = toUtc(rid); if (!overrides.has(uid)) overrides.set(uid, new Set()); overrides.get(uid)!.add(t); }
  }
  for (const ev of events) {
    const get = (n: string) => ev.find((p) => p.name === n);
    const ds = get('DTSTART');
    if (!ds) continue;
    const sd = parseDate(ds);
    if (!sd || sd.allDay) continue; // los eventos de día completo no son reuniones
    if (/^CANCELLED$/i.test(get('STATUS')?.value ?? '')) continue;
    const uid = get('UID')?.value ?? '';
    const tz = sd.utc ? 'UTC' : ds.params.TZID;
    const de = get('DTEND');
    const startUtc = toUtc(ds);
    const durProp = get('DURATION');
    const dur = de ? toUtc(de) - startUtc : durProp ? isoDur(durProp.value) : 3600000;
    const info = {
      uid,
      title: unescape(get('SUMMARY')?.value ?? T('(untitled)')).trim(),
      description: get('DESCRIPTION') ? unescape(get('DESCRIPTION')!.value).trim().slice(0, 1500) : undefined,
      location: get('LOCATION') ? unescape(get('LOCATION')!.value).trim() : undefined,
      attendees: ev.filter((p) => p.name === 'ATTENDEE' || p.name === 'ORGANIZER').map((p) => {
        const email = p.value.replace(/^mailto:/i, '').trim();
        return { name: (p.params.CN ?? email.split('@')[0]).trim(), email: email.includes('@') ? email : undefined };
      }).filter((a, i, arr) => a.name && arr.findIndex((b) => b.name === a.name) === i),
    };
    const rrule = get('RRULE')?.value;
    const isOverride = !!get('RECURRENCE-ID');
    if (!rrule || isOverride) {
      if (startUtc + dur >= from && startUtc <= to) out.push({ ...info, start: startUtc, end: startUtc + dur });
      continue;
    }
    // Repeticiones: se calculan en hora de pared de su zona (así respetan los cambios de horario) y luego se pasan a UTC
    const offset = sd.utc ? 0 : sd.wall - startUtc; // aproximado, solo para acotar la ventana
    const ex = new Set(ev.filter((p) => p.name === 'EXDATE').flatMap((p) => p.value.split(',').map((v) => toUtc({ ...p, value: v }))));
    const skip = overrides.get(uid);
    for (const wall of expand(rrule, sd.wall, from + offset - dur - DAY, to + offset + DAY)) {
      const t = sd.utc ? wall : wallToUtc(wall, tz);
      if (ex.has(t) || skip?.has(t) || t + dur < from || t > to) continue;
      out.push({ ...info, start: t, end: t + dur });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

function isoDur(v: string): number {
  const m = v.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/);
  return m ? ((+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * 60000 : 3600000;
}
