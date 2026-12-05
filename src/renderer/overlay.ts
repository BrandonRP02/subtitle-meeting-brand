import type { CaptionEvent, Settings, SuggestionsEvent, TranslationEvent } from '../shared';
import { cachedLang, localizeStatic } from './i18n-dom';

declare global { interface Window { api: { invoke(c: string, ...a: unknown[]): Promise<any>; on(c: string, cb: (p: any) => void): () => void } } }
const api = window.api;
localizeStatic(cachedLang());
void api.invoke('settings:get').then((st: Settings) => localizeStatic(st.uiLang));
api.on('settings', (st: Settings) => localizeStatic(st.uiLang));
const cap = document.getElementById('cap')!;
const sug = document.getElementById('sug')!;
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));

const recent: CaptionEvent[] = [];
const translations = new Map<string, string>(); // traducción en vivo de cada frase

const draw = () => {
  cap.innerHTML = recent
    .map((r) => `<div class="${r.source === 'me' ? 'me' : ''} ${r.final ? '' : 'interim'}">${esc(r.text)}${translations.has(r.id) ? `<small class="tr">${esc(translations.get(r.id)!)}</small>` : ''}</div>`)
    .join('');
};
api.on('caption', (ev: CaptionEvent) => {
  const i = recent.findIndex((r) => r.id === ev.id);
  if (!ev.text) { if (i >= 0) recent.splice(i, 1); }
  else if (i >= 0) recent[i] = ev; else recent.push(ev);
  while (recent.length > 2) { const old = recent.shift(); if (old) translations.delete(old.id); }
  draw();
});
api.on('translation', (ev: TranslationEvent) => {
  if (!recent.some((r) => r.id === ev.id)) return;
  translations.set(ev.id, ev.text);
  draw();
});
api.on('sug-copied', (n: number) => sug.children[n]?.classList.add('copied'));

let sugKey = '';
api.on('suggestions', (ev: SuggestionsEvent) => {
  if (ev.clear) { sugKey = ''; sug.innerHTML = ''; sug.classList.remove('stale'); return; }
  if (ev.items && ev.items.length) {
    const items = ev.items.slice(0, 2);
    sug.classList.toggle('stale', !!ev.pending);
    const key = items.join('|');
    if (key === sugKey && sug.firstChild) return;
    sugKey = key;
    sug.innerHTML = '';
    items.forEach((t) => {
      const b = document.createElement('button');
      b.textContent = t;
      b.onclick = () => { void api.invoke('clipboard:copy', t); b.classList.add('copied'); };
      sug.appendChild(b);
    });
    return;
  }
  if (ev.pending) sug.classList.add('stale'); else if (ev.done) sug.classList.remove('stale');
});
