import { addDays, addMonths, monthOf } from './dates.js';
import * as L from './logic.js';
import * as store from './store.js';
import { evalAll, habitSheet, installed, plansScreen, progressScreen, streaksScreen, todayScreen } from './screens.js';
import { itemForm, readForm, settingsForm, sheetFrame, syncForm, syncWhen } from './forms.js';
import { handoffFeature } from './handoff.js';
import { trainingFeature } from './training-view.js';
import { foodFeature } from './food-view.js';
import { coachFeature } from './coach-view.js';
import { lifeFeature } from './life-view.js';
import { AiError, ready } from './ai.js';
import { applyHealth } from './day.js';
import * as native from './native.js';
import { REMIND, reminders } from './packs.js';
import { esc, icon } from './ui.js';

const $ = (sel) => document.querySelector(sel);
const view = $('#view');
const sheet = $('#sheet');
const toastBox = $('#toast');

store.load();
let today = store.today();
const ui = { tab: 'dzis', prog: 'passy', day: today, popped: null };
let open = null; // co jest w wysuwanym panelu: { type: 'habit' | 'form' | 'settings', … }

/** Wspólne narzędzia dla części aplikacji: treningu, jedzenia, trenera i dnia. */
const ctx = {
  ui, store, commit, toast, render, openHabit, confirmTap, syncWhen,
  get today() { return today; },
  /** Godzina doby licząca się od rana: 1:00 w nocy to 25, bo dla apki trwa jeszcze poprzedni dzień. */
  hour() {
    const h = new Date().getHours();
    return h < store.db.settings.dayEnd ? h + 24 : h;
  },
  openSheet: (next, title, body) => openSheet(next, title, body),
  closeSheet: () => closeSheet(),
  sheet: () => open,
  go(tab) {
    ui.tab = tab;
    render({ centerStrip: true });
    scrollTo(0, 0);
  },
  askCoach: (text, now) => coach.open(text, now),
  syncWorkout: () => training.sync(),
  needKey() {
    openSheet({ type: 'info' }, 'Potrzebny klucz Gemini', `<p class="lead">Zdjęcia, wpisy tekstem i trener działają przez Gemini. Dodaj darmowy klucz, zajmie to minutę.</p><button class="btn primary big" data-act="tab" data-tab="trener">Pokaż, jak to zrobić</button>`);
  },
  fail(title, e) {
    if (!(e instanceof AiError)) console.error(e);
    openSheet({ type: 'info' }, title, `<p class="lead">${esc(e instanceof AiError ? e.message : 'Coś poszło nie tak. Spróbuj jeszcze raz.')}</p>`);
  },
};
const handoff = handoffFeature(ctx);
ctx.handoff = handoff;
const training = trainingFeature(ctx);
const food = foodFeature(ctx);
const coach = coachFeature(ctx);
const life = lifeFeature(ctx);
const features = [handoff, training, food, coach, life];

const PROGRESS = { passy: streaksScreen, plany: plansScreen, liczby: progressScreen };
const SCREENS = {
  dzis: todayScreen, trening: training.screen, jedzenie: food.screen, trener: coach.screen,
  progres: (...args) => PROGRESS[ui.prog](...args),
};
const TAB_NAMES = { dzis: 'Dziś', trening: 'Trening', jedzenie: 'Jedzenie', trener: 'Trener', progres: 'Progres' };

/* ---------- Rysowanie ---------- */

/** Niedokończony wpis jedzenia nie znika, gdy ekran się odświeży. */
function keepTyped() {
  const value = $('#food-form')?.elements.text.value;
  return () => {
    const box = value && $('#food-form')?.elements.text;
    if (box) box.value = value;
  };
}

/** Podmienia treść, zachowując fokus klawiatury i czytnika ekranu. */
function paint(root, html) {
  const key = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  root.innerHTML = html;
  if (key) root.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

function render({ centerStrip = false } = {}) {
  const left = $('#strip')?.scrollLeft;
  const typed = keepTyped();
  paint(view, SCREENS[ui.tab](ui, today, life));
  typed();
  $('#tabs').innerHTML = Object.keys(SCREENS).map((t) =>
    `<button data-act="tab" data-tab="${t}" ${t === ui.tab ? 'aria-current="page"' : ''}>${icon(t)}<span>${TAB_NAMES[t]}</span></button>`).join('');
  const strip = $('#strip');
  if (strip) {
    if (left === undefined || centerStrip) strip.scrollLeft = strip.querySelector('.sel')?.closest('.week').offsetLeft ?? 0;
    else strip.scrollLeft = left;
  }
  ui.popped = null;
}

function drawSheet() {
  if (open?.type !== 'habit') return;
  const h = store.habitById(open.id);
  const top = sheet.querySelector('.sheet-body')?.scrollTop ?? 0;
  paint(sheet, sheetFrame(h.name, habitSheet(h, open, today)));
  sheet.querySelector('.sheet-body').scrollTop = top;
}

function openSheet(next, title, body) {
  open?.onClose?.();
  open = next;
  sheet.innerHTML = '';
  if (next.type === 'habit') drawSheet();
  else sheet.innerHTML = sheetFrame(title, body);
  if (!sheet.open) sheet.showModal();
  sheet.querySelector('#sheet-title').focus({ preventScroll: true });
  const form = sheet.querySelector('form');
  if (form?.id === 'item-form') syncForm(form, { ...open, today });
  else if (form) syncWhen(form);
}
function closeSheet() {
  if (!sheet.open) return;
  open?.onClose?.();
  if (open) open.onClose = null;
  sheet.close();
}
// Zamknięcie klawiszem Esc albo gestem systemu.
sheet.addEventListener('close', () => {
  if (sheet.open) return;
  open?.onClose?.();
  open = null;
});

function openHabit(id) {
  openSheet({ type: 'habit', id, day: today, month: monthOf(today) });
}
function openForm(kind, item = null) {
  const titles = { nawyk: 'Edytuj nawyk', zadanie: 'Zadanie', wizyta: 'Wizyta' };
  openSheet({ type: 'form', item, kind }, item ? titles[kind] : 'Nowy wpis', itemForm({ item, kind, today, day: ui.day }));
}

/* ---------- Zmiany i cofanie ---------- */

let toastTimer;
function toast(text, undo, ms = 6000) {
  clearTimeout(toastTimer);
  toastBox.innerHTML = '<span></span>';
  toastBox.firstChild.textContent = text;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Cofnij';
    b.onclick = () => {
      toastBox.hidden = true;
      if (!store.restore(undo)) return toast('Nie udało się zapisać danych w telefonie.');
      render();
      training.refresh();
      training.sync();
    };
    toastBox.append(b);
  }
  toastBox.hidden = false;
  // Pasek ma być nad otwartym panelem, więc na czas panelu przenosi się do niego.
  ([sheet, $('#player')].find((d) => d.open) || document.body).append(toastBox);
  toastTimer = setTimeout(() => (toastBox.hidden = true), ms);
}

/** Wykonuje zmianę, zapisuje i odświeża. Z tekstem `message` pokazuje pasek z cofaniem. */
function commit(change, message) {
  const before = message && store.snapshot();
  change();
  const saved = store.save();
  render();
  if (sheet.open && open?.type === 'habit') drawSheet();
  training.refresh();
  planReminders();
  if (!saved) toast('Nie udało się zapisać danych w telefonie.');
  else if (message) toast(message, before);
}

function finishTask(t, day) {
  t.status = 'done';
  t.doneOn = day > today ? today : day;
  delete t.failedOn;
}
function reopenTask(t) {
  t.status = 'open';
  delete t.doneOn;
  delete t.failedOn;
}
function failTask(t) {
  t.status = 'failed';
  t.failedOn = today;
  delete t.doneOn;
}

function saveHabit(data, old) {
  const { title, rule, start, backfill } = data;
  if (!old) {
    const h = { id: store.newId(), name: title, archived: null, rules: [{ from: start, ...rule }], log: {} };
    if (backfill) fill(h, rule, start, addDays(today, -1));
    store.db.habits.push(h);
    return;
  }
  const oldStart = L.startOf(old);
  const firstRule = old.rules[0];
  old.name = title;
  old.rules = L.changeRule(old.rules, rule, today);
  if (start !== oldStart) {
    old.rules = L.changeStart(old.rules, start);
    if (backfill) fill(old, firstRule, start, addDays(oldStart, -1));
  }
}
function fill(h, rule, from, to) {
  for (const d of L.plannedDays(rule, from, to)) h.log[d] = Object.fromEntries(rule.slots.map((s) => [s, 1]));
}

function saveTask(data, old) {
  const { kind, title, due, time, lead, note, doneOn } = data;
  if (!old) {
    store.db.tasks.push({ id: store.newId(), kind, title, due, time, lead, note, status: 'open', moves: 0 });
    return;
  }
  if (old.status === 'open' && due > old.due) old.moves++;
  Object.assign(old, { kind, title, due, time, lead, note });
  if (old.status === 'done') old.doneOn = doneOn;
}

/* ---------- Kopia zapasowa ---------- */

async function exportData() {
  const file = new File([JSON.stringify(store.db, null, 1)], `passa-${today}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function importData(file) {
  let data = null;
  try {
    data = JSON.parse(await file.text());
    data = store.mergeExtra(store.db, data) || store.upgrade(data);
  } catch { /* zły plik – komunikat niżej */ }
  closeSheet();
  if (!store.isValid(data)) return toast('To nie jest kopia z Passy. Nic nie zostało zmienione.');
  commit(() => {
    store.restore(JSON.stringify(data));
    today = store.today();
    ui.day = today;
  }, 'Wczytano dane z pliku.');
}

/* ---------- Kroki i sen (tylko w apce na iPhone'a) ---------- */

let askedHealth = false; // true, gdy ktoś stuknął przycisk i czeka na odpowiedź
native.listen((message) => {
  if (message?.type === 'sets') training.fromPhone(message);
  if (message?.type === 'paste') handoff.fromPhone(message);
  if (message?.type !== 'health') return;
  const asked = askedHealth;
  askedHealth = false;
  if (message.error) {
    if (asked) {
      closeSheet();
      toast(message.error);
    }
    return;
  }
  const { db } = store;
  const before = JSON.stringify([db.steps, db.sleep, db.settings.health]);
  const changed = applyHealth(db, message.report);
  const any = Object.keys(message.report?.steps || {}).length + Object.keys(message.report?.sleep || {}).length > 0;
  if (any) db.settings.health = true;
  if (JSON.stringify([db.steps, db.sleep, db.settings.health]) !== before) commit(() => {});
  if (!asked) return;
  closeSheet();
  toast(any ? `Kroki włączone. Zaktualizowane dni: ${changed}.` : 'Telefon nie ma jeszcze kroków. Sprawdź zgodę: Ustawienia → Passa → Ruch i fitness.');
});
const refreshHealth = () => store.db.settings.health && native.askHealth();

/* ---------- Powiadomienia (tylko w apce na iPhone'a) ---------- */

let remindTimer;
function planReminders(delay = 1500) {
  if (!native.isNative()) return;
  clearTimeout(remindTimer);
  remindTimer = setTimeout(() => native.setReminders(reminders(store.db, today, Date.now())), delay);
}

/* ---------- Akcje ---------- */

const actions = {
  tab(el) {
    closeSheet();
    ui.day = today;
    ctx.go(el.dataset.tab);
    if (ui.tab === 'trener') coach.entered();
  },
  prog(el) {
    ui.prog = el.dataset.p;
    ctx.go('progres');
  },
  day(el) {
    ui.day = el.dataset.day;
    render();
  },
  'day-today'() {
    ui.day = today;
    render({ centerStrip: true });
  },
  add: () => openForm(ui.tab === 'progres' && ui.prog !== 'plany' ? 'nawyk' : 'zadanie'),
  close: closeSheet,
  settings() {
    openSheet({ type: 'settings' }, 'Ustawienia', settingsForm(store.db, ready()));
    // Plik powstaje przy publikowaniu; w podglądzie na komputerze go nie ma.
    fetch('wersja.json').then((r) => r.json()).then(({ version }) => {
      const box = $('#version');
      if (box) box.textContent = `Wersja z ${new Date(version * 1000).toLocaleString('pl-PL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`;
    }).catch(() => {});
  },
  'hint-close': () => commit(() => (store.db.settings.hintClosed = true)),

  tick(el) {
    const { id, slot } = el.dataset;
    const h = store.habitById(id);
    if (!h.log[ui.day]?.[slot]) {
      ui.popped = `${id}-${slot}`;
      native.vibrate('tick');
    }
    commit(() => store.toggleSlot(h, slot, ui.day));
  },
  'tick-all'(el) {
    const { slot } = el.dataset;
    const evs = evalAll(today);
    commit(() => {
      for (const h of store.db.habits) {
        const e = h.log[ui.day];
        if (h.archived || e?.[slot] || e?.skip || !L.ruleAt(h, ui.day).slots.includes(slot)) continue;
        if (L.isScheduled(h, evs.get(h.id), ui.day, today) || evs.get(h.id).days.get(ui.day)?.doneSlots) store.toggleSlot(h, slot, ui.day);
      }
    }, 'Zaliczono wszystko z tej pory dnia.');
  },

  habit: (el) => openHabit(el.dataset.id),
  'habit-edit': () => openForm('nawyk', store.habitById(open.id)),
  'habit-archive'() {
    const h = store.habitById(open.id);
    closeSheet();
    commit(() => (h.archived = today), 'Nawyk zakończony. Historia została.');
  },
  'habit-restore': () => commit(() => store.unarchive(store.habitById(open.id), today)),
  'habit-delete'(el) {
    if (!confirmTap(el, 'Na pewno usunąć?')) return;
    const { id } = open;
    closeSheet();
    commit(() => (store.db.habits = store.db.habits.filter((h) => h.id !== id)), 'Usunięto nawyk z historią.');
  },
  'cal-month'(el) {
    open.month = addMonths(open.month, Number(el.dataset.n));
    drawSheet();
  },
  'cal-day'(el) {
    open.day = el.dataset.day;
    drawSheet();
  },
  'cal-slot': (el) => commit(() => store.toggleSlot(store.habitById(open.id), el.dataset.slot, open.day)),
  'cal-skip': () => commit(() => store.toggleSkip(store.habitById(open.id), open.day)),

  task(el) {
    const t = store.taskById(el.dataset.id);
    openForm(t.kind, t);
  },
  'task-tick'(el) {
    const t = store.taskById(el.dataset.id);
    if (t.status !== 'open') return commit(() => reopenTask(t));
    ui.popped = t.id;
    native.vibrate('done');
    commit(() => finishTask(t, ui.tab === 'dzis' ? ui.day : today), `Zrobione: ${t.title}`);
  },
  'task-move'(el) {
    const t = store.taskById(el.dataset.id);
    commit(() => {
      t.due = addDays(today, 1);
      t.moves++;
    }, 'Przełożono na jutro.');
  },
  'task-fail'(el) {
    const t = store.taskById(el.dataset.id);
    commit(() => failTask(t), 'Oznaczono jako „nie wyszło”.');
  },
  'sheet-fail'() {
    const t = open.item;
    closeSheet();
    commit(() => failTask(t), 'Oznaczono jako „nie wyszło”.');
  },
  'sheet-reopen'() {
    const t = open.item;
    closeSheet();
    commit(() => reopenTask(t));
  },
  'task-delete'() {
    const { id } = open.item;
    closeSheet();
    commit(() => (store.db.tasks = store.db.tasks.filter((t) => t.id !== id)), 'Usunięto.');
  },
  'all-closed'() {
    ui.allClosed = true;
    render();
  },

  week(el) {
    ui.week = Number(el.dataset.i);
    render();
  },
  'month-bar'(el) {
    ui.monthBar = Number(el.dataset.i);
    render();
  },
  step(el) {
    const input = $('#item-form').elements.every;
    input.value = Math.min(365, Math.max(2, (Number(input.value) || 2) + Number(el.dataset.n)));
  },
  export: exportData,
  tests() {
    closeSheet();
    native.openTests();
  },
  health() {
    askedHealth = true;
    native.askHealth();
  },
};
for (const f of features) Object.assign(actions, f.actions);
const remind = (change) => commit(() => (store.db.settings.remind = { ...REMIND, ...store.db.settings.remind, ...change }));
const changes = Object.assign({
  ring: (el) => commit(() => (store.db.settings.ring = el.checked)),
  'remind-on': (el) => remind({ on: el.checked }),
  'remind-rano': (el) => el.value && remind({ rano: el.value }),
  'remind-wieczor': (el) => el.value && remind({ wieczor: el.value }),
}, ...features.map((f) => f.changes));
const inputs = Object.assign({}, ...features.map((f) => f.inputs || {}));
const submits = Object.assign({ 'item-form': saveItem }, ...features.map((f) => f.submits));

/** Pierwsze stuknięcie pyta, drugie potwierdza. */
function confirmTap(el, question) {
  if (el.dataset.sure) return true;
  el.dataset.sure = '1';
  el.textContent = question;
  return false;
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) actions[el.dataset.act](el);
  else if (e.target === sheet) closeSheet(); // stuknięcie w tło
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  submits[e.target.id]?.(e.target);
});

function saveItem(form) {
  const data = readForm(form, { today });
  if (data.error) {
    const box = $('#form-error');
    box.textContent = data.error;
    box.hidden = false;
    form.querySelector(`[name="${data.focus}"]`)?.focus();
    return;
  }
  const { item } = open;
  closeSheet();
  commit(() => (data.kind === 'nawyk' ? saveHabit : saveTask)(data, item));
}

document.addEventListener('input', (e) => {
  const form = e.target.closest('form');
  if (!form) return;
  inputs[form.id]?.(form, e.target);
  if (form.id !== 'item-form') return;
  $('#form-error').hidden = true;
  syncForm(form, { ...open, today });
});

document.addEventListener('change', (e) => {
  changes[e.target.dataset.change]?.(e.target);
  if (e.target.id === 'lock-setting') commit(() => (store.db.settings.lock = e.target.checked));
  if (e.target.id === 'import' && e.target.files[0]) importData(e.target.files[0]);
  if (e.target.id === 'day-end') {
    commit(() => {
      store.db.settings.dayEnd = Number(e.target.value);
      today = store.today();
      ui.day = today;
    });
  }
});

/* ---------- Zmiana dnia, inne karty, tryb offline ---------- */

function refreshDay() {
  const now = store.today();
  if (now === today) return;
  const followed = ui.day === today;
  today = now;
  if (followed || ui.day > now) ui.day = now;
  if (sheet.open && open?.type === 'habit') drawSheet();
  render({ centerStrip: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    planReminders(0);
    return;
  }
  refreshDay();
  refreshHealth();
  training.onVisible();
  handoff.onVisible();
});
// Enter wysyła wiadomość i wpis jedzenia; Shift+Enter dodaje linię.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !e.target.matches('.composer textarea')) return;
  e.preventDefault();
  e.target.form.requestSubmit();
});
// Esc zwija trening zamiast zamykać go bez zatrzymania zegara.
$('#player').addEventListener('cancel', (e) => {
  e.preventDefault();
  training.close();
});
setInterval(refreshDay, 30000);
addEventListener('storage', () => {
  store.load();
  render();
});

render();

// Prośba, by telefon nie czyścił danych; iOS przyznaje ją aplikacjom z ekranu początkowego.
if (installed()) navigator.storage?.persist?.().catch(() => {});

// Na "localhost" bez pamięci offline, żeby przy zmianach w kodzie zawsze była świeża wersja.
// Tryb offline można sprawdzić lokalnie pod adresem 127.0.0.1.
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js').catch(() => {});

// Apka natywna czeka na ten znak. Jeśli nowa wersja go nie wyśle, wróci do poprzedniej.
native.ready();
refreshHealth();
planReminders();
if (store.db.live) native.askNews();
else native.endWorkout();
handoff.resume();
