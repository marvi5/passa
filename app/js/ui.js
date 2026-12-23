// Drobne klocki interfejsu wspólne dla wszystkich ekranów.
import { addDays, diffDays, fmt } from './dates.js';
import { currentRule } from './logic.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** plural(5, 'raz', 'razy', 'razy') */
export function plural(n, one, few, many) {
  if (n === 1) return one;
  const t = n % 10;
  const h = n % 100;
  return t >= 2 && t <= 4 && !(h >= 12 && h <= 14) ? few : many;
}
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const DAY_SHORT = ['', 'pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'];
export const SLOT_NAME = { rano: 'Rano', dzien: 'W ciągu dnia', wieczor: 'Wieczorem' };

const paths = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5.5 12.5l4.2 4.2 8.8-9.4"/>',
  left: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  right: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
  dzis: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.3l2.6 2.6 4.9-5.2"/>',
  passy: '<circle cx="5" cy="12" r="2.6"/><circle cx="12" cy="12" r="2.6"/><circle cx="19" cy="12" r="2.6"/><path d="M7.6 12h1.8M14.6 12h1.8"/>',
  plany: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v3.5M15.5 3.5v3.5"/>',
  trening: '<path d="M4 9.5v5M7 7v10M17 7v10M20 9.5v5M7 12h10"/>',
  jedzenie: '<path d="M7 3.5v6.5a2.5 2.5 0 0 0 2.5 0M4.5 3.5v5a2.5 2.5 0 0 0 5 0v-5M7 11v9.5M17 20.5v-17c-2.5 1.5-3.5 4.5-3.5 7.5h3.5"/>',
  trener: '<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5h-7l-4.5 3.5v-3.5h-2.5a1.5 1.5 0 0 1-1.5-1.5v-8.5a1.5 1.5 0 0 1 1.5-1.5z"/>',
  aparat: '<path d="M4 8.5a1.5 1.5 0 0 1 1.5-1.5h2.5l1.5-2.5h5l1.5 2.5h2.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-13a1.5 1.5 0 0 1-1.5-1.5z"/><circle cx="12" cy="12.5" r="3.3"/>',
  kod: '<path d="M4 6v12M8 6v12M11 6v12M15 6v12M17.5 6v12M20.5 6v12"/>',
  gwiazdka: '<path d="M12 4l2.5 5.1 5.6.800-4 3.9.900 5.5-5-2.6-5 2.6.900-5.5-4-3.9 5.6-.800z"/>',
  wyslij: '<path d="M12 19V5.5M6 11.5l6-6 6 6"/>',
  dol: '<path d="M5.5 9.5L12 16l6.5-6.5"/>',
  progres: '<path d="M5.5 19.5v-5M12 19.5v-9.5M18.5 19.5v-15"/>',
};
export const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;

export function ruleText(rule) {
  const slots = rule.slots.map((s) => SLOT_NAME[s].toLowerCase());
  const when = slots.length === 1 && rule.slots[0] === 'dzien' ? '' : `, ${slots.join(' i ')}`;
  if (rule.type === 'daily') return `codziennie${when}`;
  if (rule.type === 'week') return rule.days.map((d) => DAY_SHORT[d]).join(', ') + when;
  return (rule.every === 1 ? 'codziennie' : `raz na ${rule.every} dni`) + when;
}

const daysWord = (n) => plural(n, 'dzień', 'dni', 'dni');

/** Passa jako [liczba, jednostka]: treningi w tygodniach, reszta w dniach. */
export function streakParts(habit, ev) {
  const n = ev.current.days;
  if (currentRule(habit).type === 'week' && n >= 7) return [Math.floor(n / 7), 'tyg.'];
  return [n, daysWord(n)];
}

export function spanText(n) {
  if (n < 7) return `${n} ${daysWord(n)}`;
  const w = Math.floor(n / 7);
  const d = n % 7;
  return `${w} ${plural(w, 'tydzień', 'tygodnie', 'tygodni')}${d ? ` i ${d} ${daysWord(d)}` : ''}`;
}

export const timesText = (n) => `${n} ${plural(n, 'raz', 'razy', 'razy')} z rzędu`;

const STATE_TEXT = {
  done: 'zaliczone', missed: 'pominięte', late: 'zaległe', pending: 'do zrobienia',
  skip: 'ważny powód', rest: 'dzień wolny',
};
export const stateText = (s) => STATE_TEXT[s] || 'poza okresem';

/** Wstęga: ostatnie `n` dni. Ciągła linia = trwająca passa, przerwa = pominięcie. */
export function chain(ev, today, n) {
  let html = '';
  for (let i = n - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    const r = ev.days.get(d);
    const joined = r?.on && ev.days.get(addDays(d, -1))?.on;
    html += `<i class="${r ? r.state : 'none'}${r?.on ? ' on' : ''}${joined ? ' joined' : ''}"></i>`;
  }
  const from = addDays(today, 1 - n);
  const missed = ev.missedDays.filter((d) => d >= from).length;
  const label = `Ostatnie ${n} dni: ${missed ? `${missed} ${plural(missed, 'pominięcie', 'pominięcia', 'pominięć')}` : 'bez pominięć'}`;
  return `<div class="chain" role="img" aria-label="${label}" style="--n:${n}">${html}</div>`;
}

export function ring(share) {
  const len = 2 * Math.PI * 16;
  return `<svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16"/>${
    share > 0 ? `<circle class="val" cx="18" cy="18" r="16" stroke-dasharray="${(share * len).toFixed(1)} ${len.toFixed(1)}"/>` : ''
  }</svg>`;
}

export const addButton = () => `<button class="round ink" data-act="add" data-key="add" aria-label="Dodaj">${icon('plus')}</button>`;
export const header = (title, sub, extra = '', add = addButton()) => `
  <header><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${extra}${add}</header>`;

/** Liczba po polsku: 12,5 */
export const nf = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
/** Odczyt liczby z pola; przecinek i kropka działają tak samo. NaN, gdy to nie liczba. */
export const dec = (v) => (String(v ?? '').trim() === '' ? NaN : Number(String(v).trim().replace(',', '.')));
export const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const nowTime = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export const radio = (name, value, label, checked) =>
  `<label><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
export const check = (name, value, label, checked) =>
  `<label><input type="checkbox" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
export const field = (label, name, value, attr = '') =>
  `<label class="field"><span>${label}</span><input name="${name}" type="text" value="${esc(value)}" autocomplete="off" ${attr}></label>`;
export const numField = (label, name, value, attr = '') => field(label, name, value === '' || value === null || value === undefined ? '' : nf(value), `inputmode="decimal" ${attr}`);

export const section = (title, body, extra = '') =>
  body ? `<section><h2>${title}${extra}</h2>${body}</section>` : '';

export const dateWithDay = (iso) => fmt(iso, 'short');
export const lateText = (from, to) => {
  const n = diffDays(from, to);
  return `${n} ${daysWord(n)} po terminie`;
};
