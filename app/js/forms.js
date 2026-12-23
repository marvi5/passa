// Jeden formularz na nawyk, zadanie i wizytę. Pola pokazują się zależnie od wyboru (data-when).
import { addDays, diffDays, fmt } from './dates.js';
import * as L from './logic.js';
import { isNative } from './native.js';
import { REMIND } from './packs.js';
import { DAY_SHORT, SLOT_NAME, check, esc, icon, radio } from './ui.js';

const LEADS = [[0, 'Bez zapasu'], [1, '1 dzień'], [2, '2 dni'], [3, '3 dni'], [5, '5 dni'], [7, 'Tydzień'], [14, '2 tygodnie']];

/** item: nawyk, plan albo null (nowy wpis); kind: 'nawyk' | 'zadanie' | 'wizyta' */
export function itemForm({ item, kind, today, day }) {
  const isHabit = kind === 'nawyk';
  const rule = (isHabit && item && L.currentRule(item)) || { type: 'daily', slots: ['dzien'] };
  const days = rule.days || [];
  const t = (!isHabit && item) || {};
  const lead = t.lead || 0;
  const leads = LEADS.some(([n]) => n === lead) ? LEADS : [...LEADS, [lead, `${lead} dni`]];
  const kinds = [['nawyk', 'Nawyk'], ['zadanie', 'Zadanie'], ['wizyta', 'Wizyta']].filter(([k]) => !item || (k === 'nawyk') === isHabit);

  return `<form id="item-form" novalidate>
    <div class="seg" role="radiogroup" aria-label="Rodzaj" ${kinds.length === 1 ? 'hidden' : ''}>${kinds.map(([k, n]) => radio('kind', k, n, k === kind)).join('')}</div>
    <label class="field"><span>Nazwa</span>
      <input name="title" type="text" maxlength="80" autocomplete="off" enterkeyhint="done" value="${esc(item ? item.name ?? item.title : '')}"></label>

    <div data-when="kind=nawyk">
      ${item ? '' : '<div class="chips"><button type="button" data-act="pack" data-id="rano">Zestaw: Poranna rutyna</button><button type="button" data-act="pack" data-id="wieczor">Zestaw: Wieczorna rutyna</button></div>'}
      <fieldset><legend>Jak często</legend>
        <div class="seg">${radio('type', 'daily', 'Codziennie', rule.type === 'daily')}${radio('type', 'week', 'Dni tygodnia', rule.type === 'week')}${radio('type', 'interval', 'Co kilka dni', rule.type === 'interval')}</div>
        <div class="week-pick" data-when="type=week">${DAY_SHORT.slice(1).map((d, i) => check('days', i + 1, d, days.includes(i + 1))).join('')}</div>
        <div class="stepper" data-when="type=interval"><span>Raz na</span>
          <button type="button" class="round" data-act="step" data-n="-1" aria-label="Mniej dni">−</button>
          <input name="every" type="number" inputmode="numeric" min="2" max="365" value="${rule.every || 3}" aria-label="Liczba dni">
          <button type="button" class="round" data-act="step" data-n="1" aria-label="Więcej dni">+</button><span>dni</span></div>
      </fieldset>
      <fieldset><legend>Pora dnia (każda to osobna fajka)</legend>
        <div class="chips">${L.SLOTS.map((s) => check('slots', s, SLOT_NAME[s], rule.slots.includes(s))).join('')}</div></fieldset>
      <label class="field"><span>Od kiedy liczyć</span><input name="start" type="date" value="${isHabit && item ? L.startOf(item) : today}" required></label>
      <label class="switch" id="backfill" hidden><input type="checkbox" name="backfill" checked><span>Zalicz też wcześniejsze dni, bo passa już trwa</span></label>
    </div>

    <div data-when="kind=zadanie|wizyta">
      <div class="pair">
        <label class="field"><span data-when="kind=zadanie">Termin, najpóźniej</span><span data-when="kind=wizyta">Dzień</span>
          <input name="due" type="date" value="${t.due || (day > today ? day : addDays(today, 1))}" required></label>
        <label class="field" data-when="kind=wizyta"><span>Godzina</span><input name="time" type="time" value="${esc(t.time || '')}"></label>
      </div>
      <fieldset data-when="kind=zadanie"><legend>Zapas na paczkę, dojazd, zakupy</legend>
        <div class="chips">${leads.map(([n, l]) => radio('lead', n, l, n === lead)).join('')}</div>
        <p class="note" id="lead-note"></p></fieldset>
      <label class="field"><span>Notatka (opcjonalnie)</span><textarea name="note" rows="2" maxlength="500">${esc(t.note || '')}</textarea></label>
      ${t.status === 'done' ? `<label class="field"><span>Zrobione dnia</span><input name="doneOn" type="date" max="${today}" value="${t.doneOn}" required></label>` : ''}
    </div>

    <p class="error" id="form-error" role="alert" hidden></p>
    <button class="btn primary" type="submit">${item ? 'Zapisz zmiany' : 'Dodaj'}</button>
  </form>
  ${!isHabit && item ? `<div class="actions">
    ${item.status === 'open' ? '<button class="btn" data-act="sheet-fail">Nie wyszło</button>' : '<button class="btn" data-act="sheet-reopen">Otwórz ponownie</button>'}
    <button class="btn danger" data-act="task-delete">Usuń</button></div>` : ''}`;
}

/** Pokazuje tylko pola pasujące do wyboru: data-when="pole=wartość|wartość". */
export function syncWhen(form) {
  const data = new FormData(form);
  form.querySelectorAll('[data-when]').forEach((el) => {
    const [name, values] = el.dataset.when.split('=');
    el.hidden = !values.split('|').includes(data.get(name));
  });
  return data;
}

/** Jak wyżej, a do tego odświeża podpowiedzi. */
export function syncForm(form, { item, today }) {
  const data = syncWhen(form);
  const kind = data.get('kind');
  form.elements.title.placeholder = { nawyk: 'np. Mycie włosów', zadanie: 'np. Prezent dla mamy', wizyta: 'np. Fryzjer' }[kind];

  const start = data.get('start');
  const limit = kind === 'nawyk' && item ? L.startOf(item) : today;
  form.querySelector('#backfill').hidden = !(kind === 'nawyk' && start && start < limit);

  const due = data.get('due');
  const lead = Number(data.get('lead'));
  const note = form.querySelector('#lead-note');
  if (!due || !lead) note.textContent = 'Zadanie pojawi się na liście w dniu terminu.';
  else {
    const on = addDays(due, -lead);
    note.textContent = on <= today
      ? 'Czasu jest mało, więc zadanie pojawi się na liście od razu.'
      : `Pojawi się na liście ${fmt(on, 'short')}, a termin mija ${fmt(due, 'short')}.`;
  }
}

/** Zwraca { error } albo { kind, ...pola }. */
export function readForm(form, { today }) {
  const d = new FormData(form);
  const kind = d.get('kind');
  const title = d.get('title').trim();
  if (!title) return { error: 'Wpisz nazwę.', focus: 'title' };
  if (kind !== 'nawyk') {
    if (!d.get('due')) return { error: 'Wybierz dzień.', focus: 'due' };
    const doneOn = d.get('doneOn');
    if (d.has('doneOn') && (!doneOn || doneOn > today)) return { error: 'Dzień wykonania nie może być w przyszłości.', focus: 'doneOn' };
    return {
      kind, title, due: d.get('due'), note: d.get('note').trim(),
      time: kind === 'wizyta' ? d.get('time') : '', lead: kind === 'zadanie' ? Number(d.get('lead')) : 0, doneOn,
    };
  }
  const type = d.get('type');
  const days = d.getAll('days').map(Number);
  const every = Number(d.get('every'));
  const slots = L.SLOTS.filter((s) => d.getAll('slots').includes(s));
  const start = d.get('start');
  if (type === 'week' && !days.length) return { error: 'Zaznacz przynajmniej jeden dzień tygodnia.', focus: 'days' };
  if (type === 'interval' && !(Number.isInteger(every) && every >= 2 && every <= 365)) return { error: 'Podaj liczbę dni od 2 do 365.', focus: 'every' };
  if (!slots.length) return { error: 'Zaznacz przynajmniej jedną porę dnia.', focus: 'slots' };
  if (!start) return { error: 'Wybierz dzień startu.', focus: 'start' };
  if (diffDays(start, today) > 3650) return { error: 'Start może być najwyżej 10 lat temu.', focus: 'start' };
  const rule = { type, slots };
  if (type === 'week') rule.days = days;
  if (type === 'interval') rule.every = every;
  return { kind, title, rule, start, backfill: d.get('backfill') === 'on' && !form.querySelector('#backfill').hidden };
}

export function settingsForm(db, connected) {
  const { dayEnd, lock } = db.settings;
  const remind = { ...REMIND, ...db.settings.remind };
  return `<label class="field"><span>Dzień kończy się o</span>
      <select id="day-end">${[0, 1, 2, 3, 4, 5].map((h) => `<option value="${h}" ${h === dayEnd ? 'selected' : ''}>${h === 0 ? 'północy' : `${h}:00 w nocy`}</option>`).join('')}</select></label>
    <p class="note">Mycie zębów o 0:30 zaliczy się jeszcze do poprzedniego dnia.</p>
    <label class="switch"><input type="checkbox" id="lock-setting" ${lock ? 'checked' : ''}><span>Przerwa między seriami na ekranie blokady<small>${isNative() ? 'Okienko z odliczaniem i przyciskiem „Zrobione”.' : 'Korzysta z odtwarzacza, więc zatrzymuje muzykę z innych aplikacji.'}</small></span></label>
    ${isNative() ? `<label class="switch"><input type="checkbox" data-change="ring" ${db.settings.ring !== false ? 'checked' : ''}><span>Dzwonek na koniec przerwy<small>Słychać go także przy wyciszonym telefonie i razem z muzyką.</small></span></label>
    <h3>Powiadomienia</h3>
    <label class="switch"><input type="checkbox" data-change="remind-on" ${remind.on ? 'checked' : ''}><span>Popędzaj mnie<small>Rano o tym, co odpuszczasz, wieczorem o tym, co jeszcze czeka. Także o planach i wizytach.</small></span></label>
    <div class="pair"><label class="field"><span>Rano</span><input type="time" data-change="remind-rano" value="${remind.rano}"></label><label class="field"><span>Wieczorem</span><input type="time" data-change="remind-wieczor" value="${remind.wieczor}"></label></div>
    <h3>Kroki i sen</h3><p class="note">Kroki liczy telefon. Sen może zapisywać się sam: w aplikacji Skróty → Automatyzacja → Sen dodaj czynności Passy „Idę spać” i „Już nie śpię”.</p><div class="actions"><button class="btn" data-act="health">${db.settings.health ? 'Odśwież teraz' : 'Włącz kroki'}</button><button class="btn" data-act="tests">Sprawdź funkcje telefonu</button></div>` : ''}
    <h3>Cele i Gemini</h3>
    <div class="actions"><button class="btn" data-act="goals">Cele kalorii i makro</button>${connected
      ? '<button class="btn danger" data-act="c-forget">Usuń klucz Gemini</button>'
      : '<button class="btn" data-act="tab" data-tab="trener">Połącz Gemini</button>'}</div>
    <h3>Kopia zapasowa</h3>
    <p class="note">Wszystko jest zapisane tylko w tym telefonie. Usunięcie aplikacji kasuje dane, więc co jakiś czas zapisz kopię w Plikach lub wyślij ją do siebie.</p>
    <div class="actions"><button class="btn" data-act="export">Zapisz kopię</button>
      <label class="btn file">Wczytaj z pliku<input type="file" id="import" accept="application/json,.json"></label></div>
    <p class="note" id="version"></p>`;
}

export const sheetFrame = (title, body) => `<div class="sheet-head"><h2 id="sheet-title" tabindex="-1">${esc(title)}</h2>
  <button class="round" data-act="close" data-key="close" aria-label="Zamknij">${icon('close')}</button></div><div class="sheet-body">${body}</div>`;
