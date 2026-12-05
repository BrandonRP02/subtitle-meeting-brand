// Privacidad con la API de Gemini: antes de enviar texto a Google se sustituyen los datos sensibles por marcadores
// ([EMAIL_1], [TELEFONO_2], [DATO_3]…). La respuesta de la IA vuelve con esos marcadores y aquí se restauran, así que en
// pantalla ves los datos reales pero Google nunca los recibe. El mismo dato recibe siempre el mismo marcador durante la
// sesión (la IA puede seguir el hilo: "[PERSONA_1] pidió…").

export interface RedactOptions {
  /** correos, teléfonos y números largos (tarjetas, cuentas, documentos de identidad) */
  pii: boolean;
  /** palabras o nombres concretos a ocultar (clientes, proyectos confidenciales, nombres de participantes) */
  terms: string[];
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
// Fechas tipo 12/05/2026 o 2026-12-05: no son datos sensibles y la IA las necesita
const DATE = /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/;
// Secuencias de 7+ dígitos, admitiendo espacios, guiones, puntos y paréntesis entre ellos (teléfonos, cuentas, IBAN…)
const NUMBER = /(?<![\p{L}\p{N}])(?:\+?\d[\d\s().-]{5,}\d|[A-Z]{2}\d{2}[A-Z0-9 ]{10,30}\d)(?![\p{L}\p{N}])/gu;
const URL_SECRET = /\bhttps?:\/\/\S*[?&](?:token|key|code|sig|password|auth)=\S+/gi;

const KINDS = { EMAIL: 'EMAIL', PHONE: 'TELEFONO', NUM: 'NUMERO', URL: 'ENLACE', TERM: 'DATO' } as const;

export class Redactor {
  private toToken = new Map<string, string>();
  private toValue = new Map<string, string>();
  private counters: Record<string, number> = {};
  /** cuántos datos distintos se han ocultado en la sesión (para mostrarlo en Ajustes) */
  get hidden() { return this.toToken.size; }

  constructor(private opts: RedactOptions) {}

  setOptions(o: RedactOptions) { this.opts = o; }

  private token(kind: string, value: string): string {
    const key = kind + '\u0000' + value.toLowerCase();
    let t = this.toToken.get(key);
    if (!t) {
      this.counters[kind] = (this.counters[kind] ?? 0) + 1;
      t = `[${kind}_${this.counters[kind]}]`;
      this.toToken.set(key, t);
      this.toValue.set(t, value);
    }
    return t;
  }

  /** Texto con los datos sensibles sustituidos por marcadores. */
  redact(text: string): string {
    let out = text;
    const terms = this.opts.terms.map((t) => t.trim()).filter((t) => t.length >= 2).sort((a, b) => b.length - a.length);
    for (const term of terms) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu');
      out = out.replace(re, (m) => this.token(KINDS.TERM, m));
    }
    if (!this.opts.pii) return out;
    out = out.replace(URL_SECRET, (m) => this.token(KINDS.URL, m));
    out = out.replace(EMAIL, (m) => this.token(KINDS.EMAIL, m));
    out = out.replace(NUMBER, (m) => {
      const digits = m.replace(/\D/g, '').length;
      if (digits < 7 || DATE.test(m.trim())) return m;
      return this.token(/^\+|\(/.test(m) || digits <= 13 ? KINDS.PHONE : KINDS.NUM, m.trim());
    });
    return out;
  }

  /** Devuelve los datos reales en lugar de los marcadores. */
  restore(text: string): string {
    return text.replace(/\[(?:EMAIL|TELEFONO|NUMERO|ENLACE|DATO)_\d+\]/g, (t) => this.toValue.get(t) ?? t);
  }

  /** Restaurador para texto en streaming: retiene un marcador a medio llegar ("[EMA") hasta que se completa. */
  streamRestorer() {
    let held = '';
    return {
      push: (chunk: string): string => {
        const text = held + chunk;
        const open = text.lastIndexOf('[');
        if (open >= 0 && text.indexOf(']', open) < 0 && text.length - open < 20) {
          held = text.slice(open);
          return this.restore(text.slice(0, open));
        }
        held = '';
        return this.restore(text);
      },
      flush: (): string => { const t = held; held = ''; return this.restore(t); },
    };
  }
}
