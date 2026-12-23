// Czysta logika: passy, pominięcia, plany. Bez DOM i bez zapisu, żeby dało się ją testować.
import { toNum, toIso, addDays, diffDays, weekday, mondayOf, monthOf, addMonths } from './dates.js';

export const SLOTS = ['rano', 'dzien', 'wieczor'];

/*
  Nawyk:
  { id, name, archived, rules: [{ from, type, days, every, slots }], log: { data: { rano: 1, skip: 1 } } }

  type: 'daily'    – codziennie
        'week'     – w wybrane dni tygodnia (days: 1..7)
        'interval' – raz na `every` dni, liczone od ostatniego wykonania

  Reguł może być kilka: zmiana planu obowiązuje od danego dnia i nie przepisuje historii.
*/
export const startOf = (habit) => habit.rules[0].from;
export const currentRule = (habit) => habit.rules[habit.rules.length - 1];

export function ruleAt(habit, day) {
  let found = habit.rules[0];
  for (const r of habit.rules) if (r.from <= day) found = r;
  return found;
}

const sameRule = (a, b) =>
  a.type === b.type &&
  a.slots.join() === b.slots.join() &&
  (a.type !== 'week' || a.days.join() === b.days.join()) &&
  (a.type !== 'interval' || a.every === b.every);

/** Zwraca nową listę reguł po zmianie planu w dniu `today`. */
export function changeRule(rules, next, today) {
  const last = rules[rules.length - 1];
  if (sameRule(last, next)) return rules;
  if (last.from >= today) return [...rules.slice(0, -1), { ...next, from: last.from }];
  return [...rules, { ...next, from: today }];
}

/** Zmienia dzień startu; wcześniejsze reguły, które w całości wypadły, znikają. */
export function changeStart(rules, start) {
  const kept = rules.filter((r, i) => i === rules.length - 1 || rules[i + 1].from > start);
  return kept.map((r, i) => (i === 0 ? { ...r, from: start } : r));
}

const matches = (rule, day) => rule.type === 'daily' || (rule.type === 'week' && rule.days.includes(weekday(day)));

/*
  Przechodzi dzień po dniu od startu do dziś. Stan dnia:
  done    – wszystko odhaczone
  missed  – trzeba było, a nie ma
  late    – kolejne dni zwłoki przy "raz na X dni" (pominięcie policzone raz na cykl)
  pending – dziś, jeszcze do zrobienia
  skip    – odpuszczone świadomie, nie zrywa passy
  rest    – dzień wolny
  `on` mówi, czy dzień należy do trwającej passy (rysujemy wtedy ciągłą wstęgę).
*/
export function evaluate(habit, today) {
  const days = new Map();
  const missedDays = [];
  let run = { count: 0, start: null };
  let best = { count: 0, days: 0 };
  let done = 0;
  let due = null;
  let lastDone = null;
  let prevRule = null;

  const close = (lastDay) => {
    if (!run.count) return { count: 0, days: 0, start: null };
    const res = { count: run.count, start: run.start, days: diffDays(run.start, lastDay) + 1 };
    if (res.days > best.days) best = { count: res.count, days: res.days };
    return res;
  };

  const first = toNum(startOf(habit));
  const last = toNum(today);
  for (let n = first; n <= last; n++) {
    const d = toIso(n);
    const rule = ruleAt(habit, d);
    const entry = habit.log[d] || {};
    const total = rule.slots.length;
    const doneSlots = rule.slots.filter((s) => entry[s]).length;
    const interval = rule.type === 'interval';

    if (interval && rule !== prevRule) due = lastDone === null ? n : Math.max(n, lastDone + rule.every);
    prevRule = rule;

    const scheduled = interval ? n >= due : matches(rule, d);
    // Powrót zakończonego nawyku: przerwa nie liczy się jako pominięcia, ale zaczyna nową passę.
    if (entry.cut) {
      close(toIso(n - 1));
      run = { count: 0, start: null };
    }
    let state;
    if (doneSlots === total) {
      state = 'done';
      done++;
      if (!run.count) run = { count: 0, start: d };
      run.count++;
      lastDone = n;
      if (interval) due = n + rule.every;
    } else if (entry.skip) {
      state = 'skip';
      if (interval && scheduled) due = n + 1;
    } else if (!scheduled) {
      state = 'rest';
    } else if (n === last) {
      state = 'pending';
    } else if (interval && (n - due) % rule.every !== 0) {
      state = 'late';
    } else {
      state = 'missed';
      missedDays.push(d);
      close(toIso(n - 1));
      run = { count: 0, start: null };
    }

    const counted = state === 'done' ? interval || scheduled : state === 'missed';
    days.set(d, {
      state,
      doneSlots,
      total,
      scheduled,
      on: state === 'done' || ((state === 'rest' || state === 'skip') && run.count > 0),
      weight: counted ? total : 0,
      score: counted ? doneSlots : 0,
    });
  }

  const pendingToday = days.get(today)?.state === 'pending';
  const current = close(pendingToday ? addDays(today, -1) : today);
  return { days, missedDays, done, missed: missedDays.length, current, best, due: due === null ? null : toIso(due) };
}

/** Dni do odhaczenia między `from` a `to` – do uzupełnienia passy, którą ktoś już miał przed instalacją. */
export function plannedDays(rule, from, to) {
  const out = [];
  for (let d = from, i = 0; d <= to; d = addDays(d, 1), i++) {
    if (rule.type === 'interval' ? i % rule.every === 0 : matches(rule, d)) out.push(d);
  }
  return out;
}

/** Czy nawyk przypada na dany dzień (także w przyszłości). */
export function isScheduled(habit, ev, day, today) {
  if (day < startOf(habit)) return false;
  if (day <= today) return !!ev.days.get(day)?.scheduled;
  const rule = ruleAt(habit, day);
  if (rule.type !== 'interval') return matches(rule, day);
  // Jeszcze niezaczęty nawyk nie ma wyliczonego terminu – startuje w dniu reguły.
  const due = ev.due === null ? startOf(habit) : ev.due > today ? ev.due : today;
  return day >= due && diffDays(due, day) % rule.every === 0;
}

/** Najbliższy dzień (od dziś), w którym nawyk wypada. */
export function nextDay(habit, ev, today) {
  for (let i = 0; i <= 400; i++) {
    const d = addDays(today, i);
    if (isScheduled(habit, ev, d, today) && ev.days.get(d)?.state !== 'done') return d;
  }
  return null;
}

/** Skuteczność w zakresie dni: ile odhaczeń z wymaganych. pct = null, gdy nie było czego liczyć. */
export function adherence(evals, from, to) {
  let score = 0;
  let weight = 0;
  for (const ev of evals) {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const r = ev.days.get(d);
      if (r) {
        score += r.score;
        weight += r.weight;
      }
    }
  }
  return { score, weight, pct: weight ? Math.round((score / weight) * 100) : null };
}

/** Ostatnie `count` tygodni, od najstarszego; bieżący tydzień jest niepełny. */
export function weeklyAdherence(evals, today, count) {
  const monday = mondayOf(today);
  return Array.from({ length: count }, (_, i) => {
    const from = addDays(monday, (i - count + 1) * 7);
    const end = addDays(from, 6);
    const to = end > today ? today : end;
    return { from, to: end, ...adherence(evals, from, to) };
  });
}

/*
  Plan:
  { id, kind: 'zadanie'|'wizyta', title, due, time, lead, note, status: 'open'|'done'|'failed', doneOn, failedOn, moves }
  lead = zapas w dniach: zadanie pojawia się na liście o tyle dni przed terminem.
*/
export const doOn = (t) => (t.kind === 'zadanie' && t.lead ? addDays(t.due, -t.lead) : t.due);

/** kept – dotrzymane, late – zrobione po terminie, failed – nie wyszło, overdue – otwarte po terminie, open */
export function outcome(t, today) {
  if (t.status === 'done') return t.kind === 'wizyta' || t.doneOn <= t.due ? 'kept' : 'late';
  if (t.status === 'failed') return 'failed';
  return t.due < today ? 'overdue' : 'open';
}

const settledOn = (t) => (t.status === 'done' ? t.doneOn : t.status === 'failed' ? t.failedOn : t.due);

function tally(tasks, today) {
  const r = { kept: 0, late: 0, failed: 0, overdue: 0, open: 0 };
  for (const t of tasks) r[outcome(t, today)]++;
  const total = r.kept + r.late + r.failed + r.overdue;
  return { ...r, total, pct: total ? Math.round((r.kept / total) * 100) : null };
}

export const planStats = (tasks, today) => ({ ...tally(tasks, today), moved: tasks.filter((t) => t.moves > 0).length });

export function planMonths(tasks, today, count) {
  const now = monthOf(today);
  return Array.from({ length: count }, (_, i) => {
    const month = addMonths(now, i - count + 1);
    return { month, ...tally(tasks.filter((t) => monthOf(settledOn(t)) === month && outcome(t, today) !== 'open'), today) };
  });
}

/** Plany widoczne na ekranie danego dnia. */
export function tasksFor(tasks, day, today) {
  return tasks.filter((t) => {
    if (t.status === 'done') return t.doneOn === day;
    if (t.status === 'failed') return false;
    if (day === today) return doOn(t) <= today;
    return doOn(t) === day || t.due === day;
  });
}
