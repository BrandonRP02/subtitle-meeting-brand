// Calendario: lee el enlace privado iCal (Google Calendar u Outlook) cada 10 minutos, ofrece la próxima reunión en la
// pestaña "En vivo" (tema y asistentes con un clic) y avisa unos minutos antes con lo que quedó pendiente de las
// reuniones anteriores del mismo tema.
import { net } from 'electron';
import { parseIcs, type CalEvent } from './ics';
import { T } from '../i18n';

export class CalendarService {
  private events: CalEvent[] = [];
  private timer: NodeJS.Timeout | null = null;
  private tick: NodeJS.Timeout | null = null;
  private notified = new Set<string>();
  lastError = '';

  constructor(
    private url: () => string,
    private onEvents: (evs: CalEvent[]) => void,
    private onSoon: (ev: CalEvent) => void,
    private leadMin: () => number,
    private notify: () => boolean,
  ) {}

  start() {
    this.stop();
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 10 * 60000);
    this.tick = setInterval(() => this.checkSoon(), 30000);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.tick) clearInterval(this.tick);
    this.timer = this.tick = null;
  }

  /** Descarga y procesa el calendario. Devuelve un error legible, o '' si fue bien. */
  async refresh(): Promise<string> {
    const raw = this.url().trim();
    if (!raw) { this.events = []; this.onEvents([]); return (this.lastError = ''); }
    // los enlaces webcal:// son https://
    const url = raw.replace(/^webcal:\/\//i, 'https://');
    if (!/^https:\/\//i.test(url)) return (this.lastError = T('The calendar link must start with https:// or webcal://'));
    try {
      const r = await net.fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) return (this.lastError = T('The calendar responded {status}. Check the link.', { status: r.status }));
      const text = await r.text();
      if (!/BEGIN:VCALENDAR/i.test(text)) return (this.lastError = T('The link is not an iCal calendar (.ics).'));
      const now = Date.now();
      this.events = parseIcs(text, now - 12 * 3600000, now + 36 * 3600000);
      this.onEvents(this.events);
      this.checkSoon();
      return (this.lastError = '');
    } catch {
      return (this.lastError = T('Could not download the calendar (no internet?).'));
    }
  }

  /** Eventos de hoy y mañana que aún no han terminado. */
  upcoming(): CalEvent[] { const now = Date.now(); return this.events.filter((e) => e.end > now); }

  /** Evento en curso o que empieza en los próximos `withinMin` minutos. */
  current(withinMin = 10): CalEvent | undefined {
    const now = Date.now();
    return this.events.find((e) => e.start - withinMin * 60000 <= now && now < e.end);
  }

  private checkSoon() {
    if (!this.notify()) return;
    const now = Date.now(), lead = this.leadMin() * 60000;
    for (const e of this.events) {
      const key = e.uid + e.start;
      if (this.notified.has(key)) continue;
      if (e.start - now <= lead && e.start - now > -60000) { this.notified.add(key); this.onSoon(e); }
    }
  }
}
