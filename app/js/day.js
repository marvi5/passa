// Sen, zmiany dnia ("dziś inaczej") i podpowiedzi liczone bez AI.
import { addDays, diffDays } from './dates.js';
import * as L from './logic.js';
import { left, sum, targets, bestFit } from './nutrition.js';
import { planFor } from './training.js';

export const TAGS = {
  nocka: 'Nocka', spacer: 'Spacer', bez_treningu: 'Nie idę na trening',
  choroba: 'Choroba', wyjazd: 'Wyjazd', wazne: 'Ważny powód',
};
/** Te powody usprawiedliwiają trening: nie zrywają passy i nie liczą się jako opuszczenie. */
export const EXCUSED = ['choroba', 'wyjazd', 'wazne'];
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const sleepMin = ({ from, to }) => (mins(to) - mins(from) + 1440) % 1440;
export const hm = (m) => `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
export const hasTag = (db, date, tag) => !!db.days[date]?.tags.includes(tag);

/** Ostatnia znana waga na dany dzień. */
export function weightOn(db, date) {
  const known = Object.keys(db.weights).sort();
  const before = known.filter((d) => d <= date).at(-1) || known[0];
  return before ? db.weights[before] : null;
}

export const excused = (db, date) => EXCUSED.some((t) => hasTag(db, date, t));
export const noTraining = (db, date) => hasTag(db, date, 'bez_treningu') || excused(db, date);
export const trainingHabit = (db) => db.habits.find((h) => h.id === db.settings.trainingHabit && !h.archived) || null;

/*
  Stan dnia na siatce treningów:
  yes – był trening, no – był w planie i przepadł, free – ważny powód, plan – dopiero ma być, off – nic nie było w planie.
  Dni sprzed startu nawyku pokazują tylko treningi, które na pewno się odbyły.
*/
export function attendance(db, today) {
  const h = trainingHabit(db);
  const ev = h && L.evaluate(h, today);
  const trained = new Set(db.sessions.map((s) => s.date));
  const at = (d) => {
    const r = ev?.days.get(d);
    if (trained.has(d) || r?.state === 'done') return 'yes';
    if (!h || !L.isScheduled(h, ev, d, today)) return 'off';
    if (r?.state === 'skip' || excused(db, d)) return 'free';
    return d < today ? 'no' : 'plan';
  };
  return { at, streak: ev?.current || { count: 0, days: 0 }, first: [...trained].sort()[0] || (h && L.startOf(h)) || today };
}

export function yearStats(att, year) {
  const n = { yes: 0, no: 0, free: 0, plan: 0, off: 0 };
  for (let d = `${year}-01-01`; d <= `${year}-12-31`; d = addDays(d, 1)) n[att.at(d)]++;
  return { ...n, pct: n.yes + n.no ? Math.round((n.yes / (n.yes + n.no)) * 100) : null };
}

/** Dni treningowe z planu przechodzą do nawyku, więc siatka i passa liczą to samo; historia zostaje. */
export function syncTrainingDays(db, today) {
  const h = trainingHabit(db);
  const days = [...new Set(db.plan.flatMap((d) => d.weekdays))].sort();
  if (!h || !days.length) return;
  h.rules = L.changeRule(h.rules, { type: 'week', days, slots: L.currentRule(h).slots }, today);
}

/** Zalicza nawyk treningu w dniu, w którym zapisano trening. */
export function tickTraining(db, date) {
  const h = trainingHabit(db);
  if (h && date >= L.startOf(h)) h.log[date] = Object.fromEntries(L.ruleAt(h, date).slots.map((s) => [s, 1]));
}
/** Dzień treningowy z planu, o ile nie został odwołany. */
export const trainingOn = (db, date) => (noTraining(db, date) ? null : planFor(db.plan, date));

/** Spalone ponad codzienny ruch: trening ok. 4 kcal/kg/h, spacer ok. 2,5 kcal/kg/h. */
export function burnOn(db, date, today) {
  const kg = weightOn(db, date);
  if (!kg) return 0;
  const done = db.sessions.filter((s) => s.date === date);
  let hours = done.reduce((a, s) => a + Math.min(2.5, (s.end - s.start) / 3600000), 0);
  if (!done.length && date >= today && trainingOn(db, date)) hours = 1;
  return Math.round(kg * (hours * 4 + ((db.days[date]?.walk || 0) / 60) * 2.5));
}

export const targetsOn = (db, date, today) => targets(db, weightOn(db, date), burnOn(db, date, today));
export const eatenOn = (db, date) => sum(db.foods[date] || []);

export function sleepAvg(db, today, n = 7) {
  const list = Object.entries(db.sleep).filter(([d]) => d <= today && diffDays(d, today) < n).map(([, s]) => sleepMin(s));
  return { nights: list.length, avg: list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null };
}

/** Dopisuje kroki i sen ze Zdrowia. Sen wpisany ręcznie ma pierwszeństwo. Zwraca liczbę zmienionych dni. */
export function applyHealth(db, report) {
  const date = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const time = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  let changed = 0;
  for (const [d, n] of Object.entries(report?.steps || {})) {
    if (!date(d) || !Number.isInteger(n) || n < 0 || n > 200000 || db.steps[d] === n) continue;
    db.steps[d] = n;
    changed++;
  }
  for (const [d, s] of Object.entries(report?.sleep || {})) {
    const old = db.sleep[d];
    if (!date(d) || !time(s?.from) || !time(s?.to) || (old && old.src !== 'zdrowie') || (old?.from === s.from && old?.to === s.to)) continue;
    db.sleep[d] = { from: s.from, to: s.to, src: 'zdrowie' };
    changed++;
  }
  return changed;
}

/** Czy dziś ćwiczyć lżej: po nocce, krótkim śnie. Zwraca powód albo null. */
export function lightReason(db, date) {
  if (hasTag(db, addDays(date, -1), 'nocka')) return 'po nocce';
  const s = db.sleep[date];
  return s && sleepMin(s) < 330 ? `po ${hm(sleepMin(s))} snu` : null;
}

/** Najwyżej dwie krótkie podpowiedzi na dziś. */
export function advice(db, today, hour) {
  const out = [];
  const plan = trainingOn(db, today);
  const trained = db.sessions.some((s) => s.date === today);
  const reason = lightReason(db, today);
  if (plan && !trained && reason) out.push(`Trening ${reason} ustawię lżej o 10%. Możesz to zmienić przed startem.`);
  if (hasTag(db, today, 'nocka') && trainingOn(db, addDays(today, 1))) out.push('Dziś nocka, a jutro trening. Zaproponuję wtedy lżejszą wersję.');

  const goal = targetsOn(db, today, today);
  if (goal && hour >= 16) {
    const rest = left(goal, eatenOn(db, today));
    if (rest.p >= 25) {
      const fit = bestFit(db.products, rest);
      out.push(`Zostało ${rest.p} g białka${rest.kcal > 0 ? ` i ${rest.kcal} kcal` : ''}.${fit ? ` Pasuje ${fit.name}, ${fit.g} g.` : ''}`);
    }
  }
  const s = sleepAvg(db, today);
  if (s.nights >= 4 && s.avg < 390) out.push(`Średnio śpisz ${hm(s.avg)}. Przy treningach siłowych celuj w 7–9 godzin.`);
  return out.slice(0, 2);
}

