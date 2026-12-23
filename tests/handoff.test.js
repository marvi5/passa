import test from 'node:test';
import assert from 'node:assert/strict';
import { question, readAnswer, shape } from '../app/js/handoff.js';
import { ACTIONS_SCHEMA, FOOD_SCHEMA } from '../app/js/coach.js';

test('pytanie zawiera zasady, kształt odpowiedzi i treść', () => {
  assert.match(shape(FOOD_SCHEMA), /^\{ "items": \[\{ "name": tekst \(Krótka polska nazwa\)/);
  assert.match(shape(ACTIONS_SCHEMA), /"exercise_id"\?: tekst/);
  assert.match(shape(ACTIONS_SCHEMA), /"zmien_cwiczenie"\|"dodaj_cwiczenie"/);
  const q = question({ system: 'ZASADY', text: 'JA: hej', schema: ACTIONS_SCHEMA, talk: true });
  assert.ok(q.includes('ZASADY') && q.includes('JA: hej') && q.includes('Najpierw odpowiedz normalnie'));
});

test('odpowiedź: tekst i zmiany z bloku json', () => {
  const r = readAnswer('Jasne, **zmieniam**.\n\n```json\n{"actions": [{"type": "waga", "kg": 80}]}\n```\n', 'actions');
  assert.deepEqual(r, { data: { actions: [{ type: 'waga', kg: 80 }] }, reply: 'Jasne, zmieniam.' });
});

test('odpowiedź skopiowana bez znaczników, z cudzysłowami drukarskimi i przecinkiem na końcu', () => {
  const r = readAnswer('Gotowe {serio}.\n\nJSON\n{ “actions”: [ { “type”: “nawyk”, “on”: true, }, ], }', 'actions');
  assert.deepEqual(r.data, { actions: [{ type: 'nawyk', on: true }] });
  assert.equal(r.reply, 'Gotowe {serio}.');
});

test('odpowiedź: nawias w tekście, ostatni pasujący blok, brak bloku', () => {
  assert.deepEqual(readAnswer('{"actions":[{"type":"dodaj_plan","title":"a } b"}]}', 'actions').data.actions[0].title, 'a } b');
  assert.equal(readAnswer('{"actions":[1]} potem poprawka {"actions":[2]}', 'actions').data.actions[0], 2);
  assert.deepEqual(readAnswer('Po prostu rada.', 'actions'), { data: null, reply: 'Po prostu rada.' });
  assert.equal(readAnswer('{"inne": 1}', 'items').data, null);
});

test('pusty schowek i wklejone pytanie zamiast odpowiedzi', () => {
  assert.match(readAnswer('  ', 'actions').error, /pusty/);
  assert.match(readAnswer(question({ system: 'x', text: 'y', schema: FOOD_SCHEMA }), 'items').error, /pytanie/);
});
