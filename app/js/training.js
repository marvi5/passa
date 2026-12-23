// Czysta logika treningu: podpowiedź ciężaru, przebieg serii i przerw, statystyki.
import { weekday } from './dates.js';

/*
  Plan:    [{ id, name, weekdays: [2], exercises: [{ id, name, sets, min, max, weight, rest, kind, note, since, step, fail }] }]
           kind: 'powt' | 'sek'; since – dzień ręcznej zmiany ciężaru (ważniejszy niż starsza historia)
           step – o ile kg rośnie ciężar; fail – ostatnia seria do upadku
  Trening: { id, date, dayId, name, start, end, light, sets: [{ ex, n, w, r }] }
*/
export const STEP = 2.5;
const norm = (s) => s.trim().toLocaleLowerCase('pl');
export const roundTo = (n, step = STEP) => Math.round(n / step) * step;
export const volume = (sets) => Math.round(sets.reduce((a, s) => a + s.w * s.r, 0));
/** Tonaż treningu; starsze wpisy ze zrzutów mają tylko sumę bez serii. */
export const tonnage = (s) => s.total ?? volume(s.sets);

export const planFor = (plan, date) => plan.find((d) => d.weekdays.includes(weekday(date))) || null;

/** Serie z ostatniego normalnego (nie lżejszego) treningu, w którym było to ćwiczenie. Po zamianie liczy się tylko nowa nazwa. */
export function lastTime(ex, sessions) {
  for (let i = sessions.length - 1; i >= 0; i--) {
    if (sessions[i].light) continue;
    const sets = sessions[i].sets.filter((s) => norm(s.n) === norm(ex.name) || (s.ex === ex.id && !ex.since));
    if (sets.length) return { date: sessions[i].date, sets };
  }
  return null;
}

/*
  Podwójna progresja: najpierw dokładamy powtórzenia do górnej granicy,
  a gdy wszystkie serie ją osiągną – dokładamy ciężar i wracamy do dolnej.
  Każda seria patrzy na tę samą serię z ostatniego razu, więc 70/70/60 kg zostaje 70/70/60.
*/
export function suggest(ex, sessions, setNo, light = false) {
  const last = lastTime(ex, sessions);
  const inc = ex.kind === 'sek' ? 5 : 1;
  const step = ex.step || STEP;
  let w = ex.weight;
  let r = ex.max;
  let why = 'z planu';
  if (last) {
    const same = last.sets[Math.min(setNo, last.sets.length - 1)];
    if (ex.since && ex.since > last.date) {
      // Ciężar zmieniony ręcznie po ostatnim treningu; gdy większy, zaczynamy od dolnej granicy.
      if (w > Math.max(...last.sets.map((s) => s.w))) r = ex.min;
      why = 'nowy ciężar';
    } else if (last.sets.length >= ex.sets && last.sets.every((s) => s.r >= ex.max)) {
      w = same.w ? same.w + step : 0;
      r = same.w ? ex.min : same.r + inc;
      why = same.w ? `ostatnio komplet, więc +${String(step).replace('.', ',')} kg` : 'ostatnio komplet, więc trochę więcej';
    } else {
      w = same.w;
      r = Math.max(ex.min, Math.min(ex.max, same.r + inc));
      why = `ostatnio ${same.w ? `${String(same.w).replace('.', ',')} kg × ` : ''}${same.r}`;
    }
  }
  if (light && w > 0) {
    w = roundTo(w * 0.9);
    why = 'lżej o 10%';
  }
  return { w, r, why };
}

/* ---------- Trening na żywo ---------- */

export function startLive(day, { light = false, now }) {
  return {
    dayId: day.id, name: day.name, start: now, light, cur: 0, restUntil: null, restTotal: 0,
    items: day.exercises.map((ex) => ({ ex: { ...ex }, done: [] })),
  };
}
const complete = (it) => it.done.length >= it.ex.sets;
export const finished = (live) => live.items.every(complete);
export const doneCount = (live) => live.items.reduce((a, i) => a + i.done.length, 0);
export const setCount = (live) => live.items.reduce((a, i) => a + Math.max(i.ex.sets, i.done.length), 0);

function advance(live) {
  if (!complete(live.items[live.cur])) return;
  const n = live.items.length;
  for (let k = 1; k < n; k++) {
    const i = (live.cur + k) % n;
    if (!complete(live.items[i])) {
      live.cur = i;
      return;
    }
  }
}

/** Cel bieżącej serii; jeśli w tym treningu zmieniono ciężar, następna seria go utrzymuje. */
export function target(live, sessions, i = live.cur) {
  const { ex, done } = live.items[i];
  const now = suggest(ex, sessions, done.length, live.light);
  if (!done.length) return now;
  const prev = done[done.length - 1];
  if (prev.w === suggest(ex, sessions, done.length - 1, live.light).w) return now;
  return { ...now, w: prev.w, why: 'jak w poprzedniej serii' };
}

/** Zapisuje serię, przechodzi dalej i uruchamia przerwę. */
export function completeSet(live, { w, r }, now) {
  const it = live.items[live.cur];
  it.done.push({ w, r, at: now });
  advance(live);
  const rest = finished(live) ? 0 : it.ex.rest;
  live.restTotal = rest;
  live.restUntil = rest ? now + rest * 1000 : null;
}

/** Cofa ostatnio zapisaną serię i zwraca ją (albo null). */
export function undoSet(live) {
  let best = -1;
  let at = -1;
  live.items.forEach((it, i) => {
    const s = it.done[it.done.length - 1];
    if (s && s.at >= at) {
      best = i;
      at = s.at;
    }
  });
  if (best < 0) return null;
  live.cur = best;
  live.restUntil = null;
  return live.items[best].done.pop();
}

/** Serie, które zostały, w kolejności wykonywania. first = ciężar i powtórzenia bieżącej serii. */
export function remaining(live, sessions, first = null) {
  const copy = structuredClone(live);
  const out = [];
  while (!finished(copy) && out.length < 100) {
    const { ex, done } = copy.items[copy.cur];
    const { w, r } = (!out.length && first) || target(copy, sessions);
    out.push({ ex, number: done.length + 1, w, r });
    completeSet(copy, { w, r }, 0);
  }
  return out;
}

export function changeRest(live, delta, now) {
  const left = Math.max(0, live.restUntil - now) + delta * 1000;
  live.restUntil = left > 0 ? now + left : null;
  live.restTotal = Math.max(0, live.restTotal + delta);
}
export const restLeft = (live, now) => (live.restUntil ? Math.max(0, Math.ceil((live.restUntil - now) / 1000)) : 0);

export function toSession(live, { id, date, now }) {
  return {
    id, date, dayId: live.dayId, name: live.name, start: live.start, end: now, light: live.light,
    sets: live.items.flatMap((it) => it.done.map((s) => ({ ex: it.ex.id, n: it.ex.name, w: s.w, r: s.r }))),
  };
}

/** Najlepsza seria każdego ćwiczenia: ostatnio i na początku okresu. */
export function progress(sessions, from) {
  const map = new Map();
  for (const s of sessions) {
    if (s.date < from || s.light) continue;
    const best = new Map();
    for (const set of s.sets) {
      const b = best.get(norm(set.n));
      if (!b || set.w > b.w || (set.w === b.w && set.r > b.r)) best.set(norm(set.n), set);
    }
    for (const [k, set] of best) {
      if (!map.has(k)) map.set(k, { name: set.n, first: set, last: set, times: 0 });
      const m = map.get(k);
      m.last = set;
      m.name = set.n;
      m.times++;
    }
  }
  return [...map.values()];
}
