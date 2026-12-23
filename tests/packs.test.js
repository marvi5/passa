import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../app/js/packs.js';
import * as L from '../app/js/logic.js';
import { addDays } from '../app/js/dates.js';

const T = '2026-12-23';
const habit = (name, rule, done = [], from = '2026-12-10') => ({ id: name, name, archived: null, rules: [{ from, ...rule }], log: Object.fromEntries(done.map((d) => [d, { rano: 1 }])) });
const daily = { type: 'daily', slots: ['rano'] };
const upTo = (n) => Array.from({ length: 13 - n }, (_, i) => addDays('2026-12-10', i)); // zrobione do dnia n+1 wstecz
const make = (habits, o = {}) => ({ habits, days: {}, settings: { trainingHabit: null }, promise: null, ...o });
const go = (db, hour = 9) => P.nudge(db, new Map(db.habits.map((h) => [h.id, L.evaluate(h, T)])), T, hour);

test('zestaw dodaje tylko brakujące nawyki', () => {
  const db = make([habit('Mycie zębów', daily), habit('Mycie włosów', { type: 'interval', every: 3, slots: ['dzien'] })]);
  let n = 0;
  assert.equal(P.addPack(db, 'rano', P.PACKS.rano.items.map((i) => i.name), T, () => `n${n++}`), 4);
  assert.deepEqual(db.habits.slice(2).map((h) => h.name), ['Mycie twarzy', 'Prysznic', 'Sprawdzenie cery i maść', 'Śniadanie']);
  assert.equal(P.addPack(db, 'rano', P.PACKS.rano.items.map((i) => i.name), T, () => 'x'), 0);
});

test('popędzanie: jeden dzień, kilka dni, własne słowa', () => {
  assert.equal(go(make([habit('Twarz', daily, upTo(0))])), null);
  const one = go(make([habit('Twarz', daily, upTo(1))]));
  assert.deepEqual([one.title, one.lines, one.start], ['Wczoraj odpuszczone. Dziś wracasz.', ['Twarz: wczoraj przepadło'], 'Zacznij od jednej rzeczy: Twarz.']);
  const more = go(make([habit('Twarz', daily, upTo(1)), habit('Maść', daily, upTo(5))], { promise: { text: 'Dla siebie', date: '2026-12-10' } }));
  assert.equal(more.title, 'Umowa była inna.');
  assert.deepEqual(more.lines, ['Maść: 5 dni przerwy', 'Twarz: wczoraj przepadło']);
  assert.deepEqual(more.promise, { when: '10 grudnia', text: 'Dla siebie' });
  // nigdy nie zrobione od startu 3 dni temu
  assert.deepEqual(go(make([habit('Nowy', daily, [], '2026-12-20')])).lines, ['Nowy: 3 dni przerwy']);
});

test('popędzanie: zrobione dziś i choroba uciszają, wieczorem przypomina o reszcie', () => {
  const done = habit('Twarz', daily, upTo(3));
  done.log[T] = { rano: 1 };
  assert.equal(go(make([done])), null);
  assert.equal(go(make([habit('Twarz', daily, upTo(3))], { days: { [T]: { tags: ['choroba'], walk: 0 } } })), null);
  assert.equal(go(make([habit('Twarz', daily, upTo(0))]), 21).lines[0], 'Twarz');
});

test('popędzanie: opuszczone treningi', () => {
  const t = habit('Trening', { type: 'week', days: [2, 5], slots: ['rano'] }, ['2026-12-11', '2026-12-15']);
  const db = make([t], { settings: { trainingHabit: 'Trening' } });
  assert.deepEqual(go(db).lines, ['Trening: opuszczone 2 razy z rzędu']);
});
