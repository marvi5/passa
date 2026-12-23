import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, weekday, todayIso, mondayOf, relative, diffDays } from '../app/js/dates.js';
import * as L from '../app/js/logic.js';

const habit = (rule, log = {}, from = '2026-12-01') => ({
  id: 'h', name: 'x', rules: [{ slots: ['dzien'], from, ...rule }], log,
});
const ticks = (dates, slots = ['dzien']) =>
  Object.fromEntries(dates.map((d) => [d, Object.fromEntries(slots.map((s) => [s, 1]))]));
const range = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));
const states = (ev) => [...ev.days.values()].map((r) => r.state);

test('daty: dni tygodnia, przełom roku, zmiana czasu', () => {
  assert.equal(weekday('2026-12-23'), 3);
  assert.equal(weekday('2026-12-27'), 7);
  assert.equal(mondayOf('2026-12-27'), '2026-12-21');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(diffDays('2026-03-28', '2026-03-30'), 2);
  assert.equal(relative('2026-12-28', '2026-12-23'), 'za 5 dni');
});

test('dzień kończy się dopiero o 3:00', () => {
  assert.equal(todayIso(new Date(2026, 11, 24, 0, 30), 3), '2026-12-23');
  assert.equal(todayIso(new Date(2026, 11, 24, 3, 0), 3), '2026-12-24');
  assert.equal(todayIso(new Date(2027, 0, 1, 1, 0), 3), '2026-12-31');
  assert.equal(todayIso(new Date(2026, 11, 24, 0, 30), 0), '2026-12-24');
});

test('codziennie: dzisiejszy brak odhaczenia nie zrywa passy', () => {
  const h = habit({ type: 'daily' }, ticks(range('2026-12-01', 9)));
  const ev = L.evaluate(h, '2026-12-10');
  assert.equal(ev.current.count, 9);
  assert.equal(ev.current.days, 9);
  assert.equal(ev.missed, 0);
  assert.equal(ev.days.get('2026-12-10').state, 'pending');
});

test('codziennie: opuszczony dzień zrywa passę, najlepsza zostaje', () => {
  const h = habit({ type: 'daily' }, ticks([...range('2026-12-01', 6), '2026-12-08', '2026-12-09']));
  const ev = L.evaluate(h, '2026-12-09');
  assert.deepEqual(ev.missedDays, ['2026-12-07']);
  assert.equal(ev.current.days, 2);
  assert.equal(ev.best.days, 6);
});

test('rano i wieczorem: samo rano to za mało na zaliczenie dnia', () => {
  const log = ticks(range('2026-12-01', 3), ['rano', 'wieczor']);
  log['2026-12-04'] = { rano: 1 };
  const h = habit({ type: 'daily', slots: ['rano', 'wieczor'] }, log);
  const ev = L.evaluate(h, '2026-12-05');
  assert.equal(ev.days.get('2026-12-04').state, 'missed');
  assert.equal(ev.current.count, 0);
  assert.equal(L.adherence([ev], '2026-12-01', '2026-12-04').pct, 88); // 7 z 8 myć
});

test('treningi wt/śr/pt/sob: dni wolne nie zrywają passy', () => {
  const all = range('2026-12-01', 22).filter((d) => [2, 3, 5, 6].includes(weekday(d)));
  const h = habit({ type: 'week', days: [2, 3, 5, 6] }, ticks(all));
  const ev = L.evaluate(h, '2026-12-23'); // środa, trening jeszcze przed nami
  assert.equal(ev.current.count, 13);
  assert.equal(ev.current.days, 22);
  assert.equal(ev.missed, 0);
  assert.equal(ev.days.get('2026-12-21').state, 'rest');
  assert.equal(ev.days.get('2026-12-21').on, true);
});

test('dodatkowy trening w wolny dzień wydłuża passę, ale nie zawyża skuteczności', () => {
  const h = habit({ type: 'week', days: [2] }, ticks(['2026-12-01', '2026-12-03', '2026-12-08']));
  const ev = L.evaluate(h, '2026-12-09');
  assert.equal(ev.current.count, 3);
  assert.equal(L.adherence([ev], '2026-12-01', '2026-12-09').weight, 2);
});

test('raz na 3 dni: liczy się od ostatniego razu', () => {
  const h = habit({ type: 'interval', every: 3 }, ticks(['2026-12-01', '2026-12-04', '2026-12-06']));
  const ev = L.evaluate(h, '2026-12-08');
  assert.equal(ev.current.count, 3);
  assert.equal(ev.current.days, 8);
  assert.equal(ev.due, '2026-12-09');
  assert.equal(L.nextDay(h, ev, '2026-12-08'), '2026-12-09');
  assert.equal(L.isScheduled(h, ev, '2026-12-12', '2026-12-08'), true);
  assert.equal(L.isScheduled(h, ev, '2026-12-11', '2026-12-08'), false);
});

test('raz na 3 dni: spóźnienie to jedno pominięcie i nowa passa', () => {
  const h = habit({ type: 'interval', every: 3 }, ticks(['2026-12-01', '2026-12-06']));
  const ev = L.evaluate(h, '2026-12-07');
  assert.deepEqual(states(ev), ['done', 'rest', 'rest', 'missed', 'late', 'done', 'rest']);
  assert.equal(ev.missed, 1);
  assert.equal(ev.current.count, 1);
  assert.equal(ev.current.days, 2);
  assert.equal(ev.best.days, 3);
});

test('raz na 3 dni: długa przerwa liczy pominięcie co cykl', () => {
  const ev = L.evaluate(habit({ type: 'interval', every: 3 }, ticks(['2026-12-01'])), '2026-12-11');
  assert.deepEqual(ev.missedDays, ['2026-12-04', '2026-12-07', '2026-12-10']);
  assert.equal(ev.days.get('2026-12-11').state, 'pending');
});

test('odpuszczony dzień nie zrywa passy', () => {
  const log = ticks(['2026-12-01', '2026-12-02', '2026-12-04']);
  log['2026-12-03'] = { skip: 1 };
  const ev = L.evaluate(habit({ type: 'daily' }, log), '2026-12-04');
  assert.equal(ev.current.count, 3);
  assert.equal(ev.current.days, 4);
  assert.equal(ev.missed, 0);

  const log2 = ticks(['2026-12-01']);
  log2['2026-12-04'] = { skip: 1 };
  const ev2 = L.evaluate(habit({ type: 'interval', every: 3 }, log2), '2026-12-05');
  assert.equal(ev2.due, '2026-12-05');
  assert.equal(ev2.current.count, 1);
});

test('zmiana dni treningowych nie psuje historii', () => {
  const h = habit({ type: 'week', days: [2] }, ticks(['2026-12-01', '2026-12-08', '2026-12-10']));
  h.rules = L.changeRule(h.rules, { type: 'week', days: [4], slots: ['dzien'] }, '2026-12-09');
  assert.equal(h.rules.length, 2);
  const ev = L.evaluate(h, '2026-12-16');
  assert.equal(ev.missed, 0);
  assert.equal(ev.current.count, 3);
  // ten sam plan nic nie zmienia, a druga zmiana tego samego dnia nadpisuje regułę
  assert.equal(L.changeRule(h.rules, { type: 'week', days: [4], slots: ['dzien'] }, '2026-12-16'), h.rules);
  assert.equal(L.changeRule(h.rules, { type: 'daily', slots: ['dzien'] }, '2026-12-09').length, 2);
});

test('zmiana dnia startu', () => {
  const rules = [{ from: '2026-12-01', type: 'daily' }, { from: '2026-12-10', type: 'week' }];
  assert.deepEqual(L.changeStart(rules, '2026-11-01').map((r) => r.from), ['2026-11-01', '2026-12-10']);
  assert.deepEqual(L.changeStart(rules, '2026-12-15'), [{ from: '2026-12-15', type: 'week' }]);
});

test('nawyk zaczynający się w przyszłości', () => {
  const h = habit({ type: 'interval', every: 3 }, {}, '2026-12-25');
  const ev = L.evaluate(h, '2026-12-23');
  assert.equal(ev.current.count, 0);
  assert.equal(L.isScheduled(h, ev, '2026-12-24', '2026-12-23'), false);
  assert.equal(L.nextDay(h, ev, '2026-12-23'), '2026-12-25');
});

test('tygodnie bez danych mają pct = null', () => {
  const ev = L.evaluate(habit({ type: 'daily' }, ticks(range('2026-12-14', 9)), '2026-12-14'), '2026-12-23');
  const weeks = L.weeklyAdherence([ev], '2026-12-23', 3);
  assert.deepEqual(weeks.map((w) => w.pct), [null, 100, 100]);
  assert.equal(weeks[2].weight, 2); // dzisiejszy dzień jeszcze się nie liczy
});

test('plany: zapas, wynik i statystyki', () => {
  const T = '2026-12-23';
  const base = { status: 'open', moves: 0, lead: 0 };
  const prezent = { ...base, id: 1, kind: 'zadanie', due: '2026-12-28', lead: 5 };
  const fryzjer = { ...base, id: 2, kind: 'wizyta', due: '2026-12-20', status: 'done', doneOn: '2026-12-21' };
  const pozne = { ...base, id: 3, kind: 'zadanie', due: '2026-12-18', status: 'done', doneOn: '2026-12-19', moves: 2 };
  const zalegle = { ...base, id: 4, kind: 'zadanie', due: '2026-12-22' };
  const nieWyszlo = { ...base, id: 5, kind: 'wizyta', due: '2026-11-10', status: 'failed', failedOn: '2026-11-10' };
  const all = [prezent, fryzjer, pozne, zalegle, nieWyszlo];

  assert.equal(L.doOn(prezent), T);
  assert.deepEqual(all.map((t) => L.outcome(t, T)), ['open', 'kept', 'late', 'overdue', 'failed']);
  assert.deepEqual(L.tasksFor(all, T, T).map((t) => t.id), [1, 4]);
  assert.deepEqual(L.tasksFor(all, '2026-12-28', T).map((t) => t.id), [1]);
  assert.deepEqual(L.tasksFor(all, '2026-12-21', T).map((t) => t.id), [2]);

  const s = L.planStats(all, T);
  assert.equal(s.total, 4);
  assert.equal(s.pct, 25);
  assert.equal(s.moved, 1);
  const months = L.planMonths(all, T, 2);
  assert.deepEqual(months.map((m) => [m.month, m.total]), [['2026-11', 1], ['2026-12', 3]]);
});

test('uzupełnianie wcześniejszej passy', () => {
  assert.deepEqual(L.plannedDays({ type: 'interval', every: 3 }, '2026-12-01', '2026-12-08'), ['2026-12-01', '2026-12-04', '2026-12-07']);
  assert.deepEqual(L.plannedDays({ type: 'week', days: [2, 3] }, '2026-12-01', '2026-12-08'), ['2026-12-01', '2026-12-02', '2026-12-08']);
});

test('przywrócony nawyk zaczyna nową passę bez pominięć', () => {
  const log = ticks(['2026-12-01', '2026-12-02', '2026-12-06']);
  for (const d of range('2026-12-03', 3)) log[d] = { skip: 1 };
  log['2026-12-03'].cut = 1;
  const ev = L.evaluate(habit({ type: 'daily' }, log), '2026-12-06');
  assert.equal(ev.missed, 0);
  assert.equal(ev.current.days, 1);
  assert.equal(ev.best.days, 2);
});
