import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../app/js/coach.js';
import { compact, isValid, upgrade } from '../app/js/store.js';
import { pickModels, readAnswer } from '../app/js/ai.js';
import { applyHealth, attendance, targetsOn, tickTraining, yearStats } from '../app/js/day.js';
import { startLive } from '../app/js/training.js';

const T = '2026-12-23';
const v1 = () => ({
  v: 1, settings: { dayEnd: 3, hintClosed: true }, tasks: [],
  habits: [{ id: 'tr', name: 'Trening', archived: null, rules: [{ from: '2026-12-01', type: 'week', days: [2, 3, 5, 6], slots: ['dzien'] }], log: {} }],
});
const base = () => {
  const db = upgrade(v1());
  db.profile = { sex: 'm', age: 25, height: 180, goal: 'masa', life: 'ruch' };
  db.weights = { '2026-12-01': 80 };
  db.plan = [{ id: 'd1', name: 'Góra', weekdays: [3], exercises: [{ id: 'e1', name: 'Wyciskanie', sets: 4, min: 6, max: 8, weight: 80, rest: 150, kind: 'powt', note: '' }, { id: 'e2', name: 'Wiosło', sets: 3, min: 8, max: 10, weight: 60, rest: 90, kind: 'powt', note: '' }] }];
  return db;
};
let n = 0;
const env = { today: T, clock: '18:00', newId: () => `id${n++}` };
const run = (db, ...actions) => C.applyActions(db, actions, env);

test('stare dane przechodzą do nowej wersji bez strat', () => {
  const db = upgrade(v1());
  assert.equal(isValid(db), true);
  assert.equal(db.settings.trainingHabit, 'tr');
  assert.equal(db.settings.hintClosed, true);
  assert.equal(isValid(v1()), false);
  assert.equal(isValid(upgrade(null)), false);
});

test('kopia z podejrzanymi polami jest odrzucana', () => {
  const bad = (f) => { const d = base(); f(d); return isValid(d); };
  assert.equal(bad(() => {}), true);
  assert.equal(bad((d) => { d.habits[0].id = '"><img src=x>'; }), false);
  assert.equal(bad((d) => { d.foods[T] = [{ id: 'a', name: 'x', g: 1, kcal: '<b>', p: 0, f: 0, c: 0 }]; }), false);
  assert.equal(bad((d) => { d.plan[0].exercises[0].weight = '80'; }), false);
  assert.equal(bad((d) => { d.live = { name: 'x', start: 1, items: [], cur: 0 }; }), false);
});

test('trener: zmiana ćwiczenia działa też w trwającym treningu', () => {
  const db = base();
  db.live = startLive(db.plan[0], { now: 1 });
  const r = run(db, { type: 'zmien_cwiczenie', exercise_id: 'e1', exercise: { name: 'Wyciskanie hantli', weight: 30 } });
  assert.deepEqual(r, { did: ['Zamieniono Wyciskanie na Wyciskanie hantli 4×6–8, 30 kg'], skipped: 0 });
  assert.equal(db.plan[0].exercises[0].since, T);
  assert.equal(db.plan[0].exercises[0].rest, 150);
  assert.equal(db.live.items[0].ex.name, 'Wyciskanie hantli');
  run(db, { type: 'usun_cwiczenie', exercise_id: 'e2' });
  assert.equal(db.live.items.length, 1);
  assert.equal(isValid(db), true);
});

test('trener: nocka, odpuszczony trening i spacer', () => {
  const db = base();
  const before = targetsOn(db, T, T).kcal;
  run(db, { type: 'zmiana_dnia', tag: 'bez_treningu', on: true });
  assert.equal(db.habits[0].log[T], undefined); // samo „nie idę” nie chroni passy
  assert.equal(before - targetsOn(db, T, T).kcal, 320);
  run(db, { type: 'zmiana_dnia', tag: 'spacer', on: true, minutes: 90 });
  assert.equal(before - targetsOn(db, T, T).kcal, 20);
  run(db, { type: 'zmiana_dnia', tag: 'bez_treningu', on: false });
  assert.match(run(db, { type: 'zmiana_dnia', tag: 'nocka' }).did[0], /nocka/);
  assert.match(C.context(db, T, '20:00'), /Zmiany dnia dziś: Spacer 90 min, Nocka/);
});

test('siatka: był, przepadł, ważny powód, zaplanowany, wolne', () => {
  const db = base(); // nawyk od 1 grudnia: wt, śr, pt, so
  const ses = (date) => ({ id: date, date, name: 'x', start: 0, end: 1, sets: [] });
  db.sessions = [ses('2026-10-07')];
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-05']) tickTraining(db, d);
  run(db, { type: 'zmiana_dnia', tag: 'wyjazd', date: '2026-12-08', until: '2026-12-13' });
  for (const d of ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-22']) tickTraining(db, d);
  const att = attendance(db, T);
  const at = (d) => att.at(`2026-${d}`);
  assert.deepEqual(['10-07', '10-08', '12-01', '12-04', '12-05'].map(at), ['yes', 'off', 'yes', 'no', 'yes']);
  assert.deepEqual(['12-08', '12-10', '12-12'].map(at), ['free', 'off', 'free']); // czwartek i tak był wolny
  assert.deepEqual(['12-17', '12-21', '12-23', '12-24', '12-25'].map(at), ['yes', 'off', 'plan', 'off', 'plan']);
  assert.equal(att.streak.count, 7); // 5.12, a po wyjeździe sześć kolejnych
  const y = yearStats(att, '2026');
  assert.deepEqual([y.yes, y.no, y.free, y.pct], [10, 1, 4, 91]);
  run(db, { type: 'zmiana_dnia', tag: 'wyjazd', date: '2026-12-08', until: '2026-12-13', on: false });
  assert.equal(attendance(db, T).at('2026-12-08'), 'no');
});

test('zmiana dni w planie przestawia nawyk, a historia zostaje', () => {
  const db = base();
  tickTraining(db, '2026-12-22');
  run(db, { type: 'zmien_dni', day_id: 'd1', weekdays: [1, 4] });
  const att = attendance(db, T);
  assert.deepEqual(['2026-12-22', '2026-12-18', '2026-12-24', '2026-12-25', '2026-12-28'].map(att.at), ['yes', 'no', 'plan', 'off', 'plan']);
});

test('trener: błędne i niebezpieczne akcje są pomijane', () => {
  const db = base();
  const copy = JSON.stringify(db);
  const r = run(db,
    { type: 'cele', goals: { kcal: 900, p: 100, f: 30, c: 50 } }, // poniżej bezpiecznej granicy
    { type: 'usun_cwiczenie', exercise_id: 'nie-ma' }, { type: 'nieznane' }, { type: 'constructor' }, null,
    { type: 'sen', from: '25:00', to: '07:00' }, { type: 'waga', kg: 5 }, { type: 'nowy_plan', days: [] },
    { type: 'dodaj_jedzenie', foods: [{ name: 'x', g: -5, kcal: 1, p: 1, f: 1, c: 1 }] });
  assert.deepEqual(r, { did: [], skipped: 9 });
  assert.equal(JSON.stringify(db), copy);
  assert.deepEqual(run(db, 'x').did, []);
});

test('trener: jedzenie, sen, waga, cele, plan, nawyk', () => {
  const db = base();
  const r = run(db,
    { type: 'dodaj_jedzenie', foods: [{ name: 'Jajecznica', g: 180, kcal: 290.4, p: 21, f: 22, c: 2 }] },
    { type: 'sen', from: '01:30', to: '08:00' }, { type: 'waga', kg: 81.25 },
    { type: 'cele', goals: { kcal: 2800, p: 160, f: 80, c: 360 } },
    { type: 'dodaj_plan', title: 'Fryzjer', kind: 'wizyta', date: '2026-12-30', time: '14:00' },
    { type: 'nawyk', habit_id: 'tr', on: true },
    { type: 'nowy_plan', days: [{ name: 'FBW', weekdays: [1, 1, 9], exercises: [{ name: 'Przysiad', sets: 5, min: 8, max: 5 }] }] });
  assert.equal(r.did.length, 7);
  assert.equal(db.foods[T][0].kcal, 290);
  assert.equal(db.tasks[0].time, '14:00');
  assert.deepEqual(db.plan[0].weekdays, [1]);
  assert.deepEqual([db.plan[0].exercises[0].min, db.plan[0].exercises[0].max, db.plan[0].exercises[0].rest], [5, 8, 120]);
  assert.equal(isValid(db), true);
  const id = db.foods[T][0].id;
  assert.equal(run(db, { type: 'usun_jedzenie', food_id: id }).did.length, 1);
  assert.match(C.context(db, T, '20:00'), /Cel na dziś: 2800 kcal/);
});

test('historia rozmowy zaczyna się od użytkownika i jest na zmianę', () => {
  const h = C.history([{ role: 'model', text: 'a' }, { role: 'user', text: 'b' }, { role: 'user', text: 'c' }, { role: 'model', text: 'd', did: ['x'] }, { role: 'user', text: 'e' }]);
  assert.deepEqual(h, [{ role: 'user', text: 'b\nc' }, { role: 'model', text: 'd\n[Wykonane: x]' }, { role: 'user', text: 'e' }]);
});

test('Zdrowie: kroki i sen, bez nadpisywania ręcznych godzin', () => {
  const db = base();
  db.sleep = { '2026-12-22': { from: '01:00', to: '08:00' } };
  const report = { steps: { [T]: 8421, 'x': 5, '2026-12-22': -3 }, sleep: { [T]: { from: '23:40', to: '07:10' }, '2026-12-22': { from: '00:00', to: '09:00' }, '2026-12-21': { from: '<b>', to: '07:00' } } };
  assert.equal(applyHealth(db, report), 2);
  assert.deepEqual(db.steps, { [T]: 8421 });
  assert.equal(db.sleep['2026-12-22'].from, '01:00');
  assert.equal(db.sleep[T].src, 'zdrowie');
  assert.equal(applyHealth(db, report), 0);
  assert.equal(applyHealth(db, { sleep: { [T]: { from: '23:50', to: '07:10' } } }), 1);
  assert.equal(applyHealth(db, undefined), 0);
  assert.equal(isValid(db), true);
  assert.match(C.context(db, T, '20:00'), /Kroki dziś: 8421/);
});

test('dane sprzed dodania kroków nadal się wczytują', () => {
  const old = base();
  delete old.steps;
  assert.equal(isValid(old), false);
  assert.equal(isValid(upgrade(old)), true);
});

test('kontekst dla pustych danych się buduje', () => {
  assert.match(C.coachPrompt(upgrade(v1()), T, '08:00'), /Plan treningowy: jeszcze pusty/);
});

test('stare jedzenie zwija się do sumy dnia', () => {
  const db = base();
  const e = (id) => ({ id, name: id, g: 100, kcal: 100, p: 10, f: 1, c: 5 });
  db.foods = { '2026-01-01': [e('a'), e('b')], [T]: [e('c'), e('d')] };
  compact(db, T);
  assert.equal(db.foods['2026-01-01'].length, 1);
  assert.equal(db.foods['2026-01-01'][0].kcal, 200);
  assert.equal(db.foods[T].length, 2);
  assert.equal(isValid(db), true);
});

test('Gemini: wybór modelu i odczyt odpowiedzi', () => {
  const m = (name, ok = true) => ({ name: `models/${name}`, supportedGenerationMethods: ok ? ['generateContent'] : ['embedContent'] });
  assert.deepEqual(pickModels([m('gemini-3.5-flash-lite'), m('gemini-3.8-flash'), m('text-embed', false)]), ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  assert.deepEqual(pickModels([m('gemini-5.1-flash'), m('gemini-5-pro')]), ['gemini-5.1-flash']);
  assert.deepEqual(readAnswer({ candidates: [{ content: { parts: [{ text: 'myślę', thought: true }, { text: '{"a":1}' }] } }] }), { a: 1 });
  assert.throws(() => readAnswer({ promptFeedback: { blockReason: 'SAFETY' } }), /nie odpowiedziało/);
  assert.throws(() => readAnswer({ candidates: [{ content: { parts: [{ text: '{"a":' }] } }] }), /urwała/);
});
