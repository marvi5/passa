// Daty trzymamy jako tekst "RRRR-MM-DD" w czasie lokalnym telefonu.
// Obliczenia robimy na numerach dni, dzięki czemu zmiana czasu nic nie psuje.
const DAY = 86400000;

export const toNum = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};
export const toIso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (iso, n) => toIso(toNum(iso) + n);
export const diffDays = (from, to) => toNum(to) - toNum(from);
/** 1 = poniedziałek … 7 = niedziela */
export const weekday = (iso) => ((toNum(iso) + 3) % 7) + 1;
export const mondayOf = (iso) => addDays(iso, 1 - weekday(iso));
export const monthOf = (iso) => iso.slice(0, 7);
export const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const daysInMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Dzisiejszy dzień. dayEnd = 3 oznacza, że do 3:00 w nocy trwa jeszcze poprzedni dzień. */
export function todayIso(now = new Date(), dayEnd = 0) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (now.getHours() < dayEnd) d.setDate(d.getDate() - 1);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const formats = {
  weekday: { weekday: 'long' },
  dayMonth: { day: 'numeric', month: 'long' },
  short: { weekday: 'short', day: 'numeric', month: 'short' },
  shortDate: { day: 'numeric', month: 'short' },
  month: { month: 'long', year: 'numeric' },
  monthShort: { month: 'short' },
};
const cache = {};
export function fmt(iso, kind) {
  cache[kind] ??= new Intl.DateTimeFormat('pl-PL', { ...formats[kind], timeZone: 'UTC' });
  return cache[kind].format(new Date(toNum(iso.length === 7 ? iso + '-01' : iso) * DAY));
}

/** "dziś", "jutro", "za 5 dni", "3 dni temu" */
export function relative(iso, today) {
  const n = diffDays(today, iso);
  if (n === 0) return 'dziś';
  if (n === 1) return 'jutro';
  if (n === -1) return 'wczoraj';
  return n > 0 ? `za ${n} dni` : `${-n} dni temu`;
}
