// Gotowe zestawy nawyków i popędzanie, gdy coś zaczyna się sypać.
import { addDays, diffDays, fmt, relative } from './dates.js';
import * as L from './logic.js';
import { excused, trainingHabit } from './day.js';

const daily = (...slots) => ({ type: 'daily', slots });
export const PACKS = {
  rano: {
    name: 'Poranna rutyna',
    items: [
      { name: 'Mycie zębów', rule: daily('rano', 'wieczor'), same: /z[ęe]b/i },
      { name: 'Mycie twarzy', rule: daily('rano'), same: /twarz/i },
      { name: 'Prysznic', rule: daily('rano'), same: /prysznic/i },
      { name: 'Sprawdzenie cery i maść', rule: daily('rano'), same: /cer[ayę]|ma[śs][ćc]|pryszcz/i },
      { name: 'Śniadanie', rule: daily('rano'), same: /[śs]niadani/i },
      { name: 'Mycie włosów szamponem', rule: { type: 'interval', every: 3, slots: ['rano'] }, same: /w[łl]os/i },
    ],
  },
  wieczor: {
    name: 'Wieczorna rutyna',
    items: [
      { name: 'Mycie twarzy wieczorem', rule: daily('wieczor'), same: /twarz.*wiecz/i },
      { name: 'Rzeczy na jutro gotowe', rule: daily('wieczor'), same: /na jutro/i },
      { name: 'Telefon odłożony przed snem', rule: daily('wieczor'), same: /telefon/i },
    ],
  },
};
export const existing = (db, item) => db.habits.find((h) => !h.archived && item.same.test(h.name)) || null;

export function addPack(db, packId, names, today, newId) {
  let n = 0;
  for (const item of PACKS[packId].items) {
    if (!names.includes(item.name) || existing(db, item)) continue;
    db.habits.push({ id: newId(), name: item.name, archived: null, rules: [{ from: today, ...item.rule, slots: [...item.rule.slots] }], log: {} });
    n++;
  }
  return n;
}

/** Nawyki odpuszczone ostatnio (od wczoraj wstecz) i niezrobione dziś, od najdłużej zaniedbanych. */
export function slips(db, evs, today) {
  const out = [];
  for (const h of db.habits) {
    if (h.archived) continue;
    const ev = evs.get(h.id);
    if (ev.days.get(today)?.state === 'done') continue;
    let missed = 0;
    let last = null;
    for (let d = addDays(today, -1); d >= L.startOf(h); d = addDays(d, -1)) {
      const s = ev.days.get(d)?.state;
      if (s === 'done') {
        last = d;
        break;
      }
      if (s === 'missed') missed++;
    }
    if (missed) out.push({ h, missed, days: diffDays(last || addDays(L.startOf(h), -1), today) - 1, today: ev.days.get(today)?.state === 'pending' });
  }
  return out.sort((a, b) => b.missed - a.missed || b.days - a.days);
}

const times = (n) => `${n} ${n === 1 ? 'raz' : 'razy'}`;
/** Treść popędzania albo null. Mówi wprost, ale nie dobija w chorobie ani na wyjeździe. */
export function nudge(db, evs, today, hour) {
  if (excused(db, today)) return null;
  const list = slips(db, evs, today);
  const training = trainingHabit(db);
  if (list.length) {
    const worst = list[0].missed;
    const lines = list.slice(0, 3).map(({ h, missed, days }) => {
      if (L.currentRule(h).type === 'daily') return `${h.name}: ${days === 1 ? 'wczoraj przepadło' : `${days} dni przerwy`}`;
      return `${h.name}: ${missed === 1 ? (h === training ? 'ostatni trening opuszczony' : 'ostatni raz przepadł') : `opuszczone ${times(missed)} z rzędu`}`;
    });
    if (list.length > 3) lines.push(`i jeszcze ${list.length - 3}`);
    const first = list.find((x) => x.today);
    return {
      title: worst === 1 ? 'Wczoraj odpuszczone. Dziś wracasz.' : worst <= 3 ? 'Drugi dzień to moment, w którym się sypie.' : 'Umowa była inna.',
      lines,
      start: first ? `Zacznij od jednej rzeczy: ${first.h.name}.` : '',
      promise: db.promise ? { when: fmt(db.promise.date, 'dayMonth'), text: db.promise.text } : null,
    };
  }
  if (hour < 20) return null;
  const open = db.habits.filter((h) => !h.archived && evs.get(h.id).days.get(today)?.state === 'pending');
  if (!open.length) return null;
  return { title: 'Dzień się kończy, a to jeszcze czeka.', lines: [open.map((h) => h.name).join(', ')], start: '', promise: null };
}

export const REMIND = { on: true, rano: '09:00', wieczor: '20:30' };
const at = (day, time) => new Date(`${day}T${time}:00`).getTime();

/**
 * Powiadomienia na kilka dni do przodu, liczone tak, jakby nic więcej nie zostało odhaczone.
 * Każda zmiana w apce układa je od nowa, więc zrobione rzeczy znikają z listy.
 */
export function reminders(db, today, now, days = 4) {
  const conf = { ...REMIND, ...db.settings.remind };
  if (!conf.on) return [];
  const out = [];
  const push = (id, time, title, body) => time > now + 1000 && out.push({ id: `nudge-${id}`, title, body: body.slice(0, 300), at: time });
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    if (excused(db, day)) continue;
    const evs = new Map(db.habits.map((h) => [h.id, L.evaluate(h, h.archived && h.archived < day ? h.archived : day)]));
    const n = nudge(db, evs, day, 9);
    if (n) push(`${day}-rano`, at(day, conf.rano), n.title, [...n.lines, n.promise ? `„${n.promise.text}”` : n.start].filter(Boolean).join('\n'));
    const open = db.habits.filter((h) => !h.archived && evs.get(h.id).days.get(day)?.state === 'pending').map((h) => h.name);
    if (open.length) push(`${day}-wieczor`, at(day, conf.wieczor), 'Dzień się kończy, a to jeszcze czeka.', open.slice(0, 5).join(', ') + (open.length > 5 ? ` i jeszcze ${open.length - 5}` : ''));
  }
  for (const t of db.tasks) {
    if (t.status !== 'open' || diffDays(today, t.due) > 60) continue;
    if (t.kind === 'wizyta' && t.time) push(`${t.id}-wizyta`, at(t.due, t.time) - 2 * 3600000, t.title, `Dziś o ${t.time}`);
    else if (t.kind === 'wizyta') push(`${t.id}-wizyta`, at(t.due, conf.rano), t.title, 'To dziś');
    else {
      const start = L.doOn(t);
      push(`${t.id}-start`, at(start, conf.rano), t.title, start === t.due ? 'Termin mija dziś' : `Zrób to dziś, termin ${relative(t.due, start)}`);
      if (start !== t.due) push(`${t.id}-termin`, at(t.due, conf.rano), t.title, 'Termin mija dziś');
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 40);
}
