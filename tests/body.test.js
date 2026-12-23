import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../app/js/training.js';
import * as N from '../app/js/nutrition.js';
import * as D from '../app/js/day.js';
import * as B from '../app/js/barcode.js';

const ex = (o = {}) => ({ id: 'a', name: 'Wyciskanie', sets: 3, min: 8, max: 10, weight: 80, rest: 120, kind: 'powt', note: '', ...o });
const ses = (date, sets, o = {}) => ({ id: date, date, dayId: 'd', name: 'Góra', start: 0, end: 3600000, light: false, sets: sets.map(([w, r]) => ({ ex: 'a', n: 'Wyciskanie', w, r })), ...o });

test('podpowiedź: z planu, dokładanie powtórzeń, dokładanie ciężaru', () => {
  assert.deepEqual(T.suggest(ex(), [], 0), { w: 80, r: 10, why: 'z planu' });
  const s = [ses('2026-12-15', [[80, 9], [80, 8], [80, 8]])];
  assert.equal(T.suggest(ex(), s, 0).r, 10);
  assert.equal(T.suggest(ex(), s, 1).r, 9);
  const full = [ses('2026-12-15', [[80, 10], [80, 10], [80, 10]])];
  assert.deepEqual([T.suggest(ex(), full, 0).w, T.suggest(ex(), full, 0).r], [82.5, 8]);
  // niepełny trening (2 z 3 serii) nie podnosi ciężaru
  assert.equal(T.suggest(ex(), [ses('2026-12-15', [[80, 10], [80, 10]])], 0).w, 80);
});

test('podpowiedź: lżejszy trening nie psuje progresji, ręczna zmiana wygrywa', () => {
  const s = [ses('2026-12-15', [[80, 10], [80, 10], [80, 10]]), ses('2026-12-18', [[72.5, 8]], { light: true })];
  assert.equal(T.suggest(ex(), s, 0).w, 82.5);
  assert.equal(T.suggest(ex(), s, 0, true).w, 75);
  assert.equal(T.suggest(ex({ weight: 60, since: '2026-12-20' }), s, 0).w, 60);
  // zwiększony ręcznie ciężar zaczyna od dolnej granicy powtórzeń
  assert.equal(T.suggest(ex({ weight: 90, since: '2026-12-20' }), s, 0).r, 8);
  assert.equal(T.suggest(ex({ step: 5 }), s, 0).w, 85);
  assert.equal(T.suggest(ex({ weight: 0 }), [ses('2026-12-15', [[0, 10], [0, 10], [0, 10]])], 0).r, 11);
});

test('podpowiedź: zamienione ćwiczenie nie dziedziczy historii poprzedniego', () => {
  const s = [ses('2026-12-20', [[80, 10], [80, 10], [80, 10]])];
  assert.deepEqual(T.suggest(ex({ name: 'Hantle', weight: 30, since: '2026-12-20' }), s, 0), { w: 30, r: 10, why: 'z planu' });
  assert.equal(T.suggest(ex({ name: 'Wyciskanie leżąc' }), s, 0).w, 82.5); // bez zmiany ciężaru to nadal to samo ćwiczenie
});

test('podpowiedź: serie z różnym ciężarem i zmiana w trakcie treningu', () => {
  const s = [ses('2026-12-12', [[70, 8], [70, 7], [60, 6]])];
  const lat = ex({ weight: 70, min: 6, max: 8 });
  assert.deepEqual([0, 1, 2].map((i) => { const x = T.suggest(lat, s, i); return [x.w, x.r]; }), [[70, 8], [70, 8], [60, 7]]);
  const live = T.startLive({ id: 'd', name: 'x', exercises: [lat] }, { now: 0 });
  T.completeSet(live, { w: 65, r: 8 }, 1);
  assert.equal(T.target(live, s).w, 65);
  T.undoSet(live);
  T.completeSet(live, { w: 70, r: 8 }, 2);
  T.completeSet(live, { w: 70, r: 7 }, 3);
  assert.equal(T.target(live, s).w, 60);
});

test('trening na żywo: serie, przerwy, cofanie, koniec', () => {
  const live = T.startLive({ id: 'd', name: 'Góra', exercises: [ex({ sets: 2 }), ex({ id: 'b', name: 'Wiosło', sets: 1, rest: 60 })] }, { now: 0 });
  T.completeSet(live, { w: 80, r: 10 }, 1000);
  assert.equal(live.cur, 0);
  assert.equal(T.restLeft(live, 1000), 120);
  assert.equal(T.restLeft(live, 61500), 60);
  T.changeRest(live, 15, 61000);
  assert.equal(T.restLeft(live, 61000), 75);
  T.completeSet(live, { w: 80, r: 9 }, 200000);
  assert.equal(live.cur, 1);
  assert.deepEqual(T.undoSet(live), { w: 80, r: 9, at: 200000 });
  assert.equal(live.cur, 0);
  T.completeSet(live, { w: 80, r: 9 }, 210000);
  T.completeSet(live, { w: 60, r: 8 }, 300000);
  assert.equal(T.finished(live), true);
  assert.equal(live.restUntil, null);
  const s = T.toSession(live, { id: 'x', date: '2026-12-23', now: 400000 });
  assert.equal(s.sets.length, 3);
  assert.equal(T.volume(s.sets), 80 * 19 + 480);
});

test('kolejka serii dla ekranu blokady', () => {
  const live = T.startLive({ id: 'd', name: 'x', exercises: [ex({ sets: 2 }), ex({ id: 'b', name: 'Wiosło', sets: 1, weight: 60 })] }, { now: 0 });
  T.completeSet(live, { w: 80, r: 10 }, 1);
  const before = JSON.stringify(live);
  const list = T.remaining(live, [], { w: 77.5, r: 9 });
  assert.deepEqual(list.map((s) => [s.ex.name, s.number, s.w, s.r]), [['Wyciskanie', 2, 77.5, 9], ['Wiosło', 1, 60, 10]]);
  assert.equal(JSON.stringify(live), before);
  T.completeSet(live, { w: 80, r: 10 }, 2);
  T.completeSet(live, { w: 60, r: 10 }, 3);
  assert.deepEqual(T.remaining(live, []), []);
});

test('pominięte ćwiczenie wraca na koniec', () => {
  const live = T.startLive({ id: 'd', name: 'x', exercises: [ex({ sets: 1 }), ex({ id: 'b', sets: 1 })] }, { now: 0 });
  live.cur = 1;
  T.completeSet(live, { w: 1, r: 1 }, 1);
  assert.equal(live.cur, 0);
  assert.equal(T.finished(live), false);
});

const profile = { sex: 'm', age: 25, height: 180, goal: 'masa', life: 'siedzacy' };
test('cele: wzór, wysiłek, dolna granica, niepełnoletni bez redukcji', () => {
  assert.equal(N.bmr(profile, 80), 1805);
  const base = N.targets({ profile }, 80);
  assert.equal(base.kcal, 2580);
  assert.equal(base.p, 144);
  assert.ok(Math.abs(base.p * 4 + base.f * 9 + base.c * 4 - base.kcal) < 6);
  assert.equal(N.targets({ profile }, 80, 320).kcal, 2900);
  const small = { sex: 'k', age: 30, height: 160, goal: 'redukcja', life: 'siedzacy' };
  assert.ok(N.targets({ profile: small }, 50).kcal >= 1200);
  const teen = { ...profile, age: 16, goal: 'redukcja' };
  assert.equal(N.targets({ profile: teen }, 80).kcal, N.targets({ profile: { ...teen, goal: 'utrzymanie' } }, 80).kcal);
  assert.equal(N.targets({ profile: null }, 80), null);
  assert.equal(N.targets({ profile, targets: { mode: 'own', kcal: 2000, p: 1, f: 2, c: 3 } }, 80, 500).kcal, 2000);
});

test('porcje i produkt z Open Food Facts', () => {
  const skyr = N.fromOff({ product_name: 'Skyr naturalny', brands: 'Piątnica,Inna', product_quantity: '150', nutriments: { 'energy-kcal_100g': 64, proteins_100g: 12, fat_100g: 0, carbohydrates_100g: '4.1' } }, '5900531000010');
  assert.deepEqual(skyr, { code: '5900531000010', name: 'Skyr naturalny Piątnica', per100: { kcal: 64, p: 12, f: 0, c: 4.1 }, g: 150, pack: 150 });
  assert.deepEqual(N.portion(skyr.per100, 150), { kcal: 96, p: 18, f: 0, c: 6.2 });
  assert.equal(N.fromOff({ product_name: 'Mleko', quantity: '250 ml', nutriments: { 'energy-kcal_100g': 60, proteins_100g: 3, fat_100g: 3, carbohydrates_100g: 5 } }, '1').g, 250);
  assert.equal(N.fromOff({ product_name: 'X', nutriments: { 'energy-kcal_100g': 64 } }, '1'), null);
  assert.equal(N.rescale({ g: 200, kcal: 100, p: 10, f: 2, c: 4 }, 100).kcal, 50);
  const oil = { name: 'Oliwa', g: 10, per100: { kcal: 900, p: 0, f: 100, c: 0 } };
  assert.equal(N.bestFit([oil, skyr], { kcal: 500, p: 60 }).name, skyr.name);
});

const db = (o = {}) => ({
  profile, targets: { mode: 'auto' }, weights: { '2026-12-01': 80 }, foods: {}, products: [], sessions: [], sleep: {}, days: {},
  plan: [{ id: 'd', name: 'Góra', weekdays: [3], exercises: [ex()] }], ...o,
});
test('dzień: sen przez północ, spacer i odwołany trening zmieniają cel', () => {
  assert.equal(D.sleepMin({ from: '23:40', to: '07:10' }), 450);
  assert.equal(D.sleepMin({ from: '01:15', to: '08:00' }), 405);
  assert.equal(D.hm(405), '6 h 45 min');
  const W = '2026-12-23';
  assert.equal(D.burnOn(db(), W, W), 320);
  assert.equal(D.burnOn(db({ days: { [W]: { tags: ['bez_treningu'], walk: 0 } } }), W, W), 0);
  assert.equal(D.burnOn(db({ days: { [W]: { tags: ['bez_treningu', 'spacer'], walk: 60 } } }), W, W), 200);
  assert.equal(D.burnOn(db(), '2026-12-16', W), 0); // zaplanowany, ale niezrobiony
});

test('podpowiedzi: po nocce lżej, wieczorem brakujące białko', () => {
  const W = '2026-12-23';
  const night = db({ days: { '2026-12-22': { tags: ['nocka'], walk: 0 } } });
  assert.match(D.advice(night, W, 10)[0], /po nocce/);
  assert.equal(D.advice(db(), W, 10).length, 0);
  assert.match(D.advice(db(), W, 18)[0], /144 g białka/);
  assert.equal(D.lightReason(db({ sleep: { [W]: { from: '03:00', to: '07:00' } } }), W), 'po 4 h snu');
});

/* ---------- Kody kreskowe ---------- */
function picture(code, { scale = 3, blur = 0, noise = 0, flip = false, vertical = false, skew = 0, shade = 0 } = {}) {
  const bits = encodeWithQuiet(code);
  const w = Math.round(bits.length * scale) + 40;
  const h = 120;
  let seed = 42;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const sample = (x) => {
    const b = bits[Math.floor((x - 20) / scale)];
    return b === '1' ? 40 : 215;
  };
  const img = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      const n = 8;
      for (let k = 0; k < n; k++) v += sample(x + (y - h / 2) * skew + (k / n - 0.5) * (1 + blur));
      const X = flip ? w - 1 - x : x;
      img[y * w + X] = Math.min(255, Math.max(0, v / n - (shade * X) / w + rnd() * noise));
    }
  }
  if (!vertical) return [img, w, h];
  const rot = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rot[x * h + y] = img[y * w + x];
  return [rot, h, w];
}
const encodeWithQuiet = (c) => '0'.repeat(10) + B.encode(c) + '0'.repeat(10);

test('kod kreskowy: suma kontrolna i różne warunki', () => {
  assert.equal(B.checksumOk('5900531000010'), true);
  assert.equal(B.checksumOk('5900531000011'), false);
  const codes = ['5900531000010', '3017624010701', '4006381333931', '0012345678905', '9780201379624', '96385074'];
  const cases = {
    czysto: {}, malo_pikseli: { scale: 1.7 }, rozmycie: { scale: 3, blur: 3 }, szum: { noise: 50 }, cien: { shade: 120 },
    tyl: { flip: true }, pionowo: { vertical: true }, ukos: { skew: 0.15 }, razem: { scale: 2.4, blur: 1.6, noise: 25, shade: 60, skew: 0.05 },
  };
  for (const [name, o] of Object.entries(cases)) for (const c of codes) assert.equal(B.decodeImage(...picture(c, o)), c, `${name} ${c}`);
});

test('kod kreskowy: szum i gładki obraz nie dają fałszywych odczytów', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60; i++) assert.equal(B.decodeImage(Float32Array.from({ length: 400 * 80 }, () => rnd() * 255), 400, 80), null);
  assert.equal(B.decodeImage(new Float32Array(400 * 80).fill(128), 400, 80), null);
});
