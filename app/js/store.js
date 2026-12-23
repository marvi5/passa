// Dane żyją wyłącznie w telefonie (localStorage). Nic nie jest nigdzie wysyłane.
import { todayIso, addDays } from './dates.js';
import { sum } from './nutrition.js';

const KEY = 'passa.v1';
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export let db = null;

export const today = () => todayIso(new Date(), db.settings.dayEnd);

/** Części dodane w wersji 2: trening, jedzenie, sen, trener. */
const newParts = () => ({
  profile: null, targets: { mode: 'auto' }, weights: {},
  foods: {}, products: [],
  plan: [], sessions: [], live: null,
  sleep: {}, bedAt: null, days: {}, steps: {},
  chat: [], promise: null,
});
const findTraining = (habits) => habits.find((h) => /^trening/i.test(h.name) && !h.archived)?.id ?? null;

/** Dane i kopie z wersji 1 dostają nowe, puste części; nic nie znika. */
export function upgrade(d) {
  if (isObj(d) && d.v === 2) return { ...newParts(), ...d }; // części dodane później
  if (!isObj(d) || d.v !== 1 || !isObj(d.settings) || !Array.isArray(d.habits)) return d;
  return { ...newParts(), ...d, v: 2, settings: { lock: true, trainingHabit: findTraining(d.habits), ...d.settings } };
}

function firstRun() {
  const from = todayIso(new Date(), 3);
  const habit = (name, rule) => ({ id: newId(), name, archived: null, rules: [{ from, ...rule }], log: {} });
  return upgrade({
    v: 1,
    settings: { dayEnd: 3, hintClosed: false },
    habits: [
      habit('Mycie zębów', { type: 'daily', slots: ['rano', 'wieczor'] }),
      habit('Kreatyna', { type: 'daily', slots: ['rano'] }),
      habit('Witamina D3', { type: 'daily', slots: ['rano'] }),
      habit('Omega-3', { type: 'daily', slots: ['rano'] }),
      habit('Cynk', { type: 'daily', slots: ['rano'] }),
      habit('Trening', { type: 'week', days: [2, 3, 5, 6], slots: ['dzien'] }),
      habit('Mycie włosów', { type: 'interval', every: 3, slots: ['dzien'] }),
    ],
    tasks: [],
  });
}

const isDate = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

const isId = (x) => typeof x === 'string' && /^[\w-]{1,40}$/.test(x);
const isNum = (x, lo = 0, hi = 1e6) => Number.isFinite(x) && x >= lo && x <= hi;
const isStr = (x) => typeof x === 'string';
const isTime = (x) => isStr(x) && /^\d\d:\d\d$/.test(x);
const byDate = (o, ok) => isObj(o) && Object.entries(o).every(([k, v]) => isDate(k) && ok(v));
const macros = (x) => isObj(x) && ['kcal', 'p', 'f', 'c'].every((k) => isNum(x[k]));
const SLOTS = ['rano', 'dzien', 'wieczor'];

const okRule = (r) =>
  isObj(r) && isDate(r.from) &&
  Array.isArray(r.slots) && r.slots.length > 0 && r.slots.every((s) => SLOTS.includes(s)) &&
  (r.type === 'daily' ||
    (r.type === 'week' && Array.isArray(r.days) && r.days.length > 0 && r.days.every((n) => n >= 1 && n <= 7)) ||
    (r.type === 'interval' && Number.isInteger(r.every) && r.every >= 1));
const okHabit = (h) =>
  isObj(h) && isId(h.id) && isStr(h.name) && (h.archived === null || isDate(h.archived)) &&
  Array.isArray(h.rules) && h.rules.length > 0 && h.rules.every(okRule) && byDate(h.log, isObj);
const okTask = (t) =>
  isObj(t) && isId(t.id) && isStr(t.title) && isDate(t.due) && isNum(t.lead ?? 0) && isNum(t.moves ?? 0) &&
  (!t.time || isTime(t.time)) && ['zadanie', 'wizyta'].includes(t.kind) && ['open', 'done', 'failed'].includes(t.status) &&
  (t.status !== 'done' || isDate(t.doneOn)) && (t.status !== 'failed' || isDate(t.failedOn));
export const okExercise = (e) =>
  isObj(e) && isId(e.id) && isStr(e.name) && isNum(e.sets, 1, 20) && isNum(e.min, 1, 3600) && isNum(e.max, e.min, 3600) &&
  isNum(e.weight, 0, 1000) && isNum(e.rest, 0, 1800) && ['powt', 'sek'].includes(e.kind) && isStr(e.note) && (!e.since || isDate(e.since)) &&
  (e.step === undefined || isNum(e.step, 0.25, 50));
const okDay = (d) =>
  isObj(d) && isId(d.id) && isStr(d.name) && Array.isArray(d.weekdays) && d.weekdays.every((n) => isNum(n, 1, 7)) &&
  Array.isArray(d.exercises) && d.exercises.every(okExercise);
const okSession = (s) =>
  isObj(s) && isId(s.id) && isDate(s.date) && isStr(s.name) && isNum(s.start, 0, 1e14) && isNum(s.end, 0, 1e14) && (s.total === undefined || isNum(s.total)) &&
  Array.isArray(s.sets) && s.sets.every((x) => isObj(x) && isStr(x.n) && isNum(x.w) && isNum(x.r));
const okLive = (l) =>
  l === null || (isObj(l) && isStr(l.name) && isNum(l.start, 0, 1e14) && Array.isArray(l.items) && l.items.length > 0 &&
    isNum(l.cur, 0, l.items.length - 1) && l.items.every((i) => okExercise(i.ex) && Array.isArray(i.done) && i.done.every((x) => isNum(x.w) && isNum(x.r))));
const okProduct = (x) =>
  isObj(x) && isId(x.id) && isStr(x.name) && macros(x.per100) && isNum(x.g, 1, 5000) && (!x.code || /^\d{6,14}$/.test(x.code)) && (!x.pack || isNum(x.pack));
const okFood = (e) => isObj(e) && isId(e.id) && isStr(e.name) && isNum(e.g, 1, 10000) && macros(e) && (!e.at || isTime(e.at)) && (!e.pid || isId(e.pid));
const okProfile = (x) =>
  x === null || (isObj(x) && ['m', 'k'].includes(x.sex) && isNum(x.age, 10, 110) && isNum(x.height, 100, 250) &&
    ['redukcja', 'utrzymanie', 'masa'].includes(x.goal) && ['siedzacy', 'ruch', 'fizyczny'].includes(x.life));

const okRemind = (x) => x === undefined || (isObj(x) && typeof x.on === 'boolean' && isTime(x.rano) && isTime(x.wieczor));

/** Sprawdza kształt danych, żeby uszkodzony plik kopii nie popsuł aplikacji. */
export function isValid(d) {
  return (
    isObj(d) && d.v === 2 && isObj(d.settings) && Number.isInteger(d.settings.dayEnd) && okRemind(d.settings.remind) &&
    Array.isArray(d.habits) && d.habits.every(okHabit) && Array.isArray(d.tasks) && d.tasks.every(okTask) &&
    okProfile(d.profile) && isObj(d.targets) && (d.targets.mode === 'auto' || (d.targets.mode === 'own' && macros(d.targets))) &&
    byDate(d.weights, (w) => isNum(w, 20, 400)) &&
    byDate(d.foods, (l) => Array.isArray(l) && l.every(okFood)) && Array.isArray(d.products) && d.products.every(okProduct) &&
    Array.isArray(d.plan) && d.plan.every(okDay) && Array.isArray(d.sessions) && d.sessions.every(okSession) && okLive(d.live) &&
    byDate(d.steps, (n) => isNum(n, 0, 200000)) && byDate(d.sleep, (s) => isObj(s) && isTime(s.from) && isTime(s.to)) && (d.bedAt === null || isNum(d.bedAt, 0, 1e14)) &&
    byDate(d.days, (x) => isObj(x) && Array.isArray(x.tags) && x.tags.every(isStr) && isNum(x.walk ?? 0, 0, 1440)) &&
    (d.promise === null || (isObj(d.promise) && isStr(d.promise.text) && isDate(d.promise.date))) &&
    Array.isArray(d.chat) && d.chat.every((m) => isObj(m) && ['user', 'model'].includes(m.role) && isStr(m.text))
  );
}

/**
 * Plik „dodatek” (plan, historia treningów, produkty, cele) dokłada się do danych i niczego nie kasuje
 * poza starym planem. Zwraca nowe dane albo null, gdy plik jest inny lub uszkodzony.
 */
export function mergeExtra(d, x) {
  if (!isObj(x) || x.passa !== 'dodatek') return null;
  const add = (have, more) => [...have, ...(Array.isArray(more) ? more.filter((n) => !have.some((o) => o.id === n?.id)) : [])];
  const out = {
    ...d,
    plan: Array.isArray(x.plan) && x.plan.length ? x.plan : d.plan,
    sessions: add(d.sessions, x.sessions),
    products: add(d.products, x.products),
    targets: x.targets && !d.profile ? x.targets : d.targets,
  };
  if (!isValid(out)) return null;
  out.sessions.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  return out;
}

/** Stare dni jedzenia zostają jako jedna suma, żeby pamięć telefonu wystarczyła na lata. */
export function compact(d, day) {
  const limit = addDays(day, -120);
  for (const [date, list] of Object.entries(d.foods)) {
    if (date >= limit || list.length < 2) continue;
    const t = sum(list);
    d.foods[date] = [{ id: list[0].id, name: 'Suma dnia', g: Math.max(1, Math.round(list.reduce((a, e) => a + e.g, 0))), ...t }];
  }
  d.chat = d.chat.slice(-60);
}

export function load() {
  const raw = localStorage.getItem(KEY);
  if (raw === null) {
    db = firstRun();
    return save();
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch { /* obsłużone niżej */ }
  parsed = upgrade(parsed);
  if (isValid(parsed)) {
    db = parsed;
    compact(db, today());
    return true;
  }
  // Nie nadpisujemy nieczytelnych danych – odkładamy je na bok, żeby dało się je odzyskać.
  localStorage.setItem(`${KEY}.uszkodzone.${Date.now()}`, raw);
  db = firstRun();
  return save();
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    return true;
  } catch {
    return false;
  }
}

export const snapshot = () => JSON.stringify(db);
export function restore(json) {
  db = JSON.parse(json);
  return save();
}

export const habitById = (id) => db.habits.find((h) => h.id === id);
export const taskById = (id) => db.tasks.find((t) => t.id === id);

export function toggleSlot(habit, slot, day) {
  const e = { ...(habit.log[day] || {}) };
  if (e[slot]) delete e[slot];
  else {
    e[slot] = 1;
    delete e.skip;
  }
  if (Object.keys(e).length) habit.log[day] = e;
  else delete habit.log[day];
}

export function toggleSkip(habit, day) {
  if (habit.log[day]?.skip) delete habit.log[day];
  else habit.log[day] = { skip: 1 };
}

/** Przywraca zakończony nawyk; dni przerwy nie są pominięciami, ale passa rusza od nowa. */
export function unarchive(habit, day) {
  let first = true;
  for (let d = addDays(habit.archived, 1); d < day; d = addDays(d, 1)) {
    habit.log[d] = first ? { skip: 1, cut: 1 } : { skip: 1 };
    first = false;
  }
  habit.archived = null;
}
