import { addDays, diffDays, fmt, mondayOf, monthOf, relative, weekday } from './dates.js';
import * as L from './logic.js';
import { eatenOn, targetsOn } from './day.js';
import { isNative } from './native.js';
import { db } from './store.js';
import { progress } from './training.js';
import {
  DAY_SHORT, SLOT_NAME, cap, chain, dateWithDay, esc, header, icon, lateText, nf, plural, ring, ruleText,
  section, spanText, streakParts, timesText,
} from './ui.js';

export const active = () => db.habits.filter((h) => !h.archived);

/** Wyliczenia dla wszystkich nawyków; zakończone liczą się tylko do dnia zakończenia. */
export function evalAll(today) {
  return new Map(db.habits.map((h) => [h.id, L.evaluate(h, h.archived && h.archived < today ? h.archived : today)]));
}

const allPlans = '<button class="link" data-act="prog" data-p="plany">Wszystkie</button>';
/** Przełącznik wewnątrz zakładki Progres. */
const parts = (now) => `<div class="seg parts">${[['passy', 'Passy'], ['plany', 'Plany'], ['liczby', 'Liczby']].map(([k, n]) => `<button data-act="prog" data-p="${k}" data-key="prog-${k}" aria-pressed="${k === now}">${n}</button>`).join('')}</div>`;
const gear = () => `<button class="round" data-act="settings" data-key="settings" aria-label="Ustawienia i kopia zapasowa">${icon('gear')}</button>`;

/* ---------- Dziś ---------- */

function habitsOn(evs, day, today) {
  return active().filter((h) => {
    const r = evs.get(h.id).days.get(day);
    return L.isScheduled(h, evs.get(h.id), day, today) || (r && (r.doneSlots > 0 || r.state === 'skip'));
  });
}

export function dayCount(evs, day, today) {
  let done = 0;
  let total = 0;
  for (const h of habitsOn(evs, day, today)) {
    const r = evs.get(h.id).days.get(day);
    if (!r || r.state === 'skip') continue;
    done += r.doneSlots;
    total += r.total;
  }
  return { done, total };
}

const WEEKS_BACK = 4;
const WEEKS_AHEAD = 2;

function weekStrip(evs, day, today) {
  const first = addDays(mondayOf(today), -7 * WEEKS_BACK);
  let html = '';
  for (let w = 0; w <= WEEKS_BACK + WEEKS_AHEAD; w++) {
    html += '<div class="week">';
    for (let i = 0; i < 7; i++) {
      const d = addDays(first, w * 7 + i);
      const { done, total } = d <= today ? dayCount(evs, d, today) : { done: 0, total: 0 };
      const plan = db.tasks.some((t) => t.status === 'open' && (t.due === d || (L.doOn(t) === d && d >= today)));
      const label = `${fmt(d, 'weekday')}, ${fmt(d, 'dayMonth')}${total ? `, ${done} z ${total}` : ''}${plan ? ', jest plan' : ''}`;
      const cls = [d === day && 'sel', d === today && 'today', total && done === total && 'full'].filter(Boolean).join(' ');
      html += `<button class="${cls}" data-act="day" data-day="${d}" data-key="day-${d}" aria-label="${label}" aria-pressed="${d === day}">
        <small>${DAY_SHORT[weekday(d)]}</small><span>${total ? ring(done / total) : ''}<b>${+d.slice(8)}</b></span>${plan ? '<em></em>' : ''}</button>`;
    }
    html += '</div>';
  }
  return `<div class="strip" id="strip">${html}</div>`;
}

function habitRow(h, ev, slot, day, today, popped) {
  const r = ev.days.get(day);
  const on = !!h.log[day]?.[slot];
  const rule = L.ruleAt(h, day);
  const key = `${h.id}-${slot}`;
  let sub = '';
  if (r?.state === 'skip') sub = 'ważny powód';
  else if (rule.type === 'interval') {
    const overdue = day === today && r?.state === 'pending' ? diffDays(ev.due, today) : 0;
    sub = overdue > 0 ? `<span class="warn">${lateText(ev.due, today)}</span>` : ruleText({ ...rule, slots: ['dzien'] });
  } else if (rule.type === 'week') sub = ruleText({ ...rule, slots: ['dzien'] });
  const [n, unit] = streakParts(h, ev);
  return `<li class="row${on ? ' on' : ''}${popped === key ? ' pop' : ''}">
    <button class="main" data-act="tick" data-id="${h.id}" data-slot="${slot}" data-key="${key}" aria-pressed="${on}" ${day > today ? 'disabled' : ''}>
      <span class="box">${icon('check')}</span><span class="txt">${esc(h.name)}${sub ? `<small>${sub}</small>` : ''}</span></button>
    <button class="streak${ev.days.get(today)?.on ? ' live' : ''}" data-act="habit" data-id="${h.id}" aria-label="${esc(h.name)}, passa ${n} ${unit}, szczegóły"><b>${n}</b> ${unit}</button>
  </li>`;
}

function taskSub(t, today, day = today) {
  const o = L.outcome(t, today);
  const bits = [];
  if (o === 'open' && t.lead && day !== L.doOn(t) && L.doOn(t) > today) bits.push(`zrób ${dateWithDay(L.doOn(t))}`);
  if (t.status === 'done') bits.push(`zrobione ${dateWithDay(t.doneOn)}`);
  else if (t.kind === 'wizyta') bits.push(dateWithDay(t.due) + (t.time ? `, ${t.time}` : ''));
  else bits.push(`termin ${dateWithDay(t.due)}`);
  if (o === 'overdue') bits.push(`<span class="warn">${lateText(t.due, today)}</span>`);
  if (o === 'late') bits.push('po terminie');
  if (o === 'failed') bits.push('nie wyszło');
  if (t.moves) bits.push(`przełożone ${t.moves}×`);
  return bits.join(' · ');
}

export function taskRow(t, today, day, popped) {
  const o = L.outcome(t, today);
  const done = t.status === 'done';
  const right = o === 'open' ? relative(t.due, today) : '';
  return `<li class="row task${done ? ' on' : ''}${popped === t.id ? ' pop' : ''}">
    <button class="tick" data-act="task-tick" data-id="${t.id}" data-key="${t.id}" aria-pressed="${done}" aria-label="${esc(t.title)}: zrobione"><span class="box">${icon(t.status === 'failed' ? 'close' : 'check')}</span></button>
    <button class="main" data-act="task" data-id="${t.id}"><span class="txt">${esc(t.title)}<small>${taskSub(t, today, day)}</small></span>
    ${right ? `<span class="when">${right}</span>` : ''}</button>
    ${o === 'overdue' ? `<div class="quick"><button data-act="task-move" data-id="${t.id}">Przełóż na jutro</button><button data-act="task-fail" data-id="${t.id}">Nie wyszło</button></div>` : ''}
  </li>`;
}

export const byDate = (a, b) => (L.doOn(a) + (a.time || '')).localeCompare(L.doOn(b) + (b.time || ''));

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
export const installed = () => navigator.standalone === true || isNative() || matchMedia('(display-mode: standalone)').matches;

const installHint = () =>
  isIos && !installed() && !db.settings.hintClosed
    ? `<aside class="hint"><p><b>Najpierw dodaj Passę do ekranu początkowego.</b> W Safari stuknij Udostępnij, potem „Do ekranu początkowego”. Dane w Safari i w dodanej aplikacji są osobne, więc zacznij odhaczać dopiero tam.</p>
       <button data-act="hint-close" aria-label="Zamknij wskazówkę">${icon('close')}</button></aside>`
    : '';

export function todayScreen(ui, today, life) {
  const { day, popped } = ui;
  const evs = evalAll(today);
  const list = habitsOn(evs, day, today);
  const { done, total } = dayCount(evs, day, today);
  const tasks = L.tasksFor(db.tasks, day, today).sort((a, b) => (a.status === 'done') - (b.status === 'done') || byDate(a, b));

  const slots = L.SLOTS.map((slot) => {
    const here = list.filter((h) => L.ruleAt(h, day).slots.includes(slot));
    const open = here.filter((h) => !h.log[day]?.[slot] && !h.log[day]?.skip);
    const all = open.length > 1 && day <= today
      ? `<button class="link" data-act="tick-all" data-slot="${slot}" data-key="all-${slot}">Zalicz wszystko</button>` : '';
    return section(SLOT_NAME[slot], here.length ? `<ul>${here.map((h) => habitRow(h, evs.get(h.id), slot, day, today, popped)).join('')}</ul>` : '', all);
  }).join('');

  const soon = day === today
    ? db.tasks.filter((t) => t.status === 'open' && L.doOn(t) > today && diffDays(today, L.doOn(t)) <= 7).sort(byDate).slice(0, 3) : [];

  const sub = `${fmt(day, 'dayMonth')}${total && day <= today ? ` · ${done === total ? 'wszystko zaliczone' : `${done} z ${total}`}` : ''}`;
  const back = day !== today ? '<button class="link" data-act="day-today">Wróć do dziś</button>' : '';
  return `${header(cap(fmt(day, 'weekday')), sub, back)}
    ${installHint()}
    ${weekStrip(evs, day, today)}
    ${life.top(evs, day, today)}
    ${section('Plany', tasks.length ? `<ul>${tasks.map((t) => taskRow(t, today, day, popped)).join('')}</ul>` : '', allPlans)}
    ${slots}
    ${section('Nadchodzi', soon.length ? `<ul>${soon.map((t) => taskRow(t, today, today, popped)).join('')}</ul>` : '', tasks.length ? '' : allPlans)}
    ${!list.length && !tasks.length ? '<p class="empty">Na ten dzień nic nie ma.</p>' : ''}`;
}

/* ---------- Passy ---------- */

export function streaksScreen(ui, today, life) {
  const evs = evalAll(today);
  const items = active().map((h) => {
    const ev = evs.get(h.id);
    const [n, unit] = streakParts(h, ev);
    const next = L.nextDay(h, ev, today);
    const rule = L.currentRule(h);
    const when = rule.type !== 'daily' && next && next !== today ? ` · następny raz ${relative(next, today)}` : '';
    return `<li><button class="card" data-act="habit" data-id="${h.id}" data-key="card-${h.id}">
      <span class="txt">${esc(h.name)}<small>${ruleText(rule)}${when}</small></span>
      <span class="num${ev.days.get(today)?.on ? ' live' : ''}"><b>${n}</b><small>${unit}</small></span>
      ${chain(ev, today, 21)}</button></li>`;
  }).join('');
  const done = db.habits.filter((h) => h.archived);
  return `${header('Passy', 'Ostatnie 3 tygodnie, dzień po dniu', gear())}${parts('passy')}
    ${items ? `<ul class="cards">${items}</ul>` : '<p class="empty">Dodaj pierwszy nawyk przyciskiem plus.</p>'}
    ${section('Gotowe zestawy', life.packList())}
    ${section('Zakończone', done.length ? `<ul>${done.map((h) => `<li class="row"><button class="main" data-act="habit" data-id="${h.id}"><span class="txt">${esc(h.name)}<small>do ${fmt(h.archived, 'dayMonth')}</small></span></button></li>`).join('')}</ul>` : '')}`;
}

/* ---------- Plany ---------- */

export function plansScreen(ui, today) {
  const open = db.tasks.filter((t) => t.status === 'open').sort(byDate);
  const closed = db.tasks.filter((t) => t.status !== 'open')
    .sort((a, b) => (b.doneOn || b.failedOn).localeCompare(a.doneOn || a.failedOn));
  const ul = (items) => (items.length ? `<ul>${items.map((t) => taskRow(t, today, today, ui.popped)).join('')}</ul>` : '');
  const late = open.filter((t) => t.due < today);
  const rest = open.filter((t) => t.due >= today);
  const now = rest.filter((t) => L.doOn(t) <= today);
  const later = rest.filter((t) => L.doOn(t) > today);
  const week = later.filter((t) => diffDays(today, L.doOn(t)) <= 7);
  const shown = ui.allClosed ? closed : closed.slice(0, 5);
  const s = L.planStats(db.tasks, today);
  return `${header('Plany', s.total ? `${s.kept} z ${s.total} dotrzymanych` : 'Zadania z terminem i wizyty', gear())}${parts('plany')}
    ${section('Po terminie', ul(late))}
    ${section('Na dziś', ul(now))}
    ${section('Najbliższe 7 dni', ul(week))}
    ${section('Później', ul(later.filter((t) => !week.includes(t))))}
    ${section('Zamknięte', ul(shown))}
    ${closed.length > shown.length ? '<button class="link wide" data-act="all-closed">Pokaż wszystkie</button>' : ''}
    ${!db.tasks.length ? '<p class="empty">Nic jeszcze nie zaplanowano. Dodaj zadanie z terminem, na przykład prezent, albo wizytę u fryzjera.</p>' : ''}`;
}

/* ---------- Progres ---------- */

const diffText = (now, before) => {
  if (before === null) return '';
  const d = now - before;
  if (!d) return 'tyle samo co 30 dni wcześniej';
  return `${d > 0 ? '+' : '−'}${Math.abs(d)} pkt proc. względem poprzednich 30 dni`;
};

function weekChart(weeks, sel) {
  const s = weeks[sel];
  const info = s.pct === null ? 'brak danych' : `<b>${s.pct}%</b> · ${s.score} z ${s.weight} odhaczeń`;
  const bars = weeks.map((w, i) => {
    const range = `${fmt(w.from, 'shortDate')} – ${fmt(w.to, 'shortDate')}`;
    return `<button data-act="week" data-i="${i}" data-key="week-${i}" class="${i === sel ? 'sel' : ''}" aria-pressed="${i === sel}" aria-label="${range}: ${w.pct === null ? 'brak danych' : `${w.pct}%`}">
      <i style="height:${w.pct ?? 0}%"></i></button>`;
  }).join('');
  return `<p class="read">${fmt(s.from, 'shortDate')} – ${fmt(s.to, 'shortDate')}: ${info}</p>
    <div class="chart"><div class="grid" aria-hidden="true"><span>100%</span><span>50%</span><span>0</span></div><div class="bars">${bars}</div></div>
    <div class="axis"><span>${fmt(weeks[0].from, 'shortDate')}</span><span>ten tydzień</span></div>`;
}

const PARTS = [['kept', 'W terminie'], ['late', 'Po terminie'], ['lost', 'Nie wyszło']];
const withLost = (s) => ({ ...s, lost: s.failed + s.overdue });

function monthChart(months, sel) {
  const max = Math.max(1, ...months.map((m) => m.total));
  const s = withLost(months[sel]);
  const cols = months.map((m, i) => {
    const v = withLost(m);
    const segs = [...PARTS].reverse().filter(([k]) => v[k]).map(([k]) => `<i class="${k}" style="flex:${v[k]}"></i>`).join('');
    return `<button data-act="month-bar" data-i="${i}" data-key="mb-${i}" class="${i === sel ? 'sel' : ''}" aria-pressed="${i === sel}" aria-label="${fmt(m.month, 'month')}: ${v.kept} z ${v.total} w terminie">
      <span class="stack" style="height:${(m.total / max) * 100}%">${segs}</span></button>`;
  }).join('');
  return `<p class="read">${cap(fmt(s.month, 'month'))}: ${s.total ? `<b>${s.pct}%</b> · ${s.kept} z ${s.total} w terminie` : 'brak planów'}</p>
    <div class="bars plain">${cols}</div>
    <div class="labels">${months.map((m) => `<span>${fmt(m.month, 'monthShort')}</span>`).join('')}</div>`;
}

export function progressScreen(ui, today, life) {
  const evs = evalAll(today);
  const all = [...evs.values()];
  const from = addDays(today, -29);
  const now = L.adherence(all, from, today);
  const before = L.adherence(all, addDays(today, -59), addDays(today, -30));
  const weeks = L.weeklyAdherence(all, today, 12);
  const per = active()
    .map((h) => ({ h, ev: evs.get(h.id), a: L.adherence([evs.get(h.id)], from, today) }))
    .filter((x) => x.a.pct !== null)
    .sort((x, y) => x.a.pct - y.a.pct);
  const s = withLost(L.planStats(db.tasks, today));

  const habits = now.pct === null
    ? '<p class="empty">Pierwsze liczby pojawią się tu, gdy zaliczysz cały dzień dowolnego nawyku.</p>'
    : `<div class="hero"><b>${now.pct}%</b><p>odhaczonych nawyków w ostatnich 30 dniach${diffText(now.pct, before.pct) ? `<br>${diffText(now.pct, before.pct)}` : ''}</p></div>
      ${section('Tydzień po tygodniu', weekChart(weeks, ui.week ?? weeks.length - 1))}
      ${section('Nawyki od najsłabszego', `<ul>${per.map(({ h, ev, a }) => {
        const miss = ev.missedDays.filter((d) => d >= from).length;
        return `<li class="row"><button class="main meter" data-act="habit" data-id="${h.id}" data-key="m-${h.id}"><span class="txt">${esc(h.name)}<small>${miss ? `${miss} ${plural(miss, 'pominięcie', 'pominięcia', 'pominięć')} w 30 dni` : 'bez pominięć'}</small></span><span class="when">${a.pct}%</span><span class="track"><i style="width:${a.pct}%"></i></span></button></li>`;
      }).join('')}</ul>`)}`;

  const plans = s.total
    ? `<div class="hero small"><b>${s.pct}%</b><p>planów dotrzymanych w terminie<br>${s.kept} z ${s.total}${s.moved ? `, przekładane: ${s.moved}` : ''}</p></div>
      <div class="split" aria-hidden="true">${PARTS.filter(([k]) => s[k]).map(([k]) => `<i class="${k}" style="flex:${s[k]}"></i>`).join('')}</div>
      <ul class="legend">${PARTS.map(([k, n]) => `<li><i class="${k}"></i>${n} <b>${s[k]}</b></li>`).join('')}</ul>
      ${monthChart(L.planMonths(db.tasks, today, 6), ui.monthBar ?? 5)}`
    : '<p class="empty">Gdy zamkniesz pierwsze zadanie albo wizytę, zobaczysz tu, ile planów udaje się dotrzymać.</p>';

  return `${header('Liczby', 'Wszystko w czasie', gear())}${parts('liczby')}${habits}${bodyNumbers(today, life)}${section('Zadania i wizyty', plans)}`;
}

/* Siła, jedzenie, sen i waga */
function bodyNumbers(today, life) {
  const lifts = progress(db.sessions, addDays(today, -90)).filter((x) => x.times > 1);
  const set = (q) => `${q.w ? `${nf(q.w)} kg × ` : ''}${q.r}`;
  const strength = lifts.length ? `<ul>${lifts.map((x) => {
    const up = x.last.w - x.first.w || x.last.r - x.first.r;
    const unit = x.last.w !== x.first.w ? 'kg' : 'powt.';
    return `<li class="row plain"><span class="txt">${esc(x.name)}<small>${set(x.first)} → ${set(x.last)}</small></span><span class="when">${up ? `${up > 0 ? '+' : '−'}${nf(Math.abs(up))} ${unit}` : 'bez zmian'}</span></li>`;
  }).join('')}</ul>` : '';

  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const eaten = days.map((d) => (db.foods[d]?.length ? { d, e: eatenOn(db, d), g: targetsOn(db, d, today) } : null));
  const full = eaten.filter((x) => x && x.d < today);
  const max = Math.max(1, ...eaten.filter(Boolean).map((x) => Math.max(x.e.kcal, x.g?.kcal || 0)));
  const mean = (k) => Math.round(full.reduce((a, x) => a + x.e[k], 0) / full.length);
  const hit = full.filter((x) => x.g && x.e.p >= x.g.p * 0.9).length;
  const food = full.length ? `<p class="read">Średnio <b>${mean('kcal')} kcal</b> i ${mean('p')} g białka. Białko domknięte ${hit} z ${full.length} dni.</p>
    <div class="bars plain mini" role="img" aria-label="Kalorie z ostatnich 14 dni">${eaten.map((x, i) => `<span title="${fmt(days[i], 'short')}: ${x ? `${Math.round(x.e.kcal)} kcal` : 'brak wpisów'}"><i style="height:${x ? (x.e.kcal / max) * 100 : 0}%"></i></span>`).join('')}</div>
    <div class="axis flat"><span>${fmt(days[0], 'shortDate')}</span><span>dziś</span></div>` : '';

  const w = Object.entries(db.weights).sort(([a], [b]) => a.localeCompare(b));
  const change = w.length > 1 ? w.at(-1)[1] - w[0][1] : 0;
  const weight = w.length ? `<p class="read"><b>${nf(w.at(-1)[1])} kg</b>, ${fmt(w.at(-1)[0], 'dayMonth')}${w.length > 1 ? `. Zmiana od ${fmt(w[0][0], 'dayMonth')}: ${change > 0 ? '+' : change < 0 ? '−' : ''}${nf(Math.abs(change))} kg` : ''}</p>` : '';
  return section('Siła, 3 miesiące', strength) + section('Jedzenie, 14 dni', food) + section('Sen, 14 dni', life.sleepBars(14)) + section('Waga', weight);
}

/* ---------- Szczegóły nawyku ---------- */

function calendar(ev, ym, day, today) {
  const first = `${ym}-01`;
  let html = '<i></i>'.repeat(weekday(first) - 1);
  for (let d = first; monthOf(d) === ym; d = addDays(d, 1)) {
    const r = ev.days.get(d);
    const joined = r?.on && weekday(d) !== 1 && d !== first && ev.days.get(addDays(d, -1))?.on;
    const cls = [r ? r.state : 'none', r?.on && 'on', joined && 'joined', d === day && 'sel'].filter(Boolean).join(' ');
    html += `<button class="${cls}" data-act="cal-day" data-day="${d}" data-key="cal-${d}" ${d > today ? 'disabled' : ''} aria-pressed="${d === day}" aria-label="${fmt(d, 'dayMonth')}, ${r ? stateLabel(r) : 'poza okresem'}"><b>${+d.slice(8)}</b></button>`;
  }
  return html;
}
const LABELS = { done: 'zaliczone', missed: 'pominięte', late: 'zaległe', pending: 'do zrobienia', skip: 'ważny powód', rest: 'dzień wolny' };
const stateLabel = (r) => (r.state === 'missed' && r.doneSlots ? `pominięte, zrobione ${r.doneSlots} z ${r.total}` : LABELS[r.state]);

function streakLines(h, ev, n, unit) {
  const { count, days } = ev.current;
  if (!count) return `${unit} passy<br>${h.archived ? 'nawyk zakończony' : 'dziś możesz zacząć nową'}`;
  if (unit === 'tyg.') return `${plural(n, 'tydzień', 'tygodnie', 'tygodni')} passy<br>${timesText(count)}`;
  if (L.currentRule(h).type !== 'daily') return `${unit} passy<br>${timesText(count)}`;
  return `${unit} passy${days >= 7 ? `<br>czyli ${spanText(days)}` : ''}`;
}

export function habitSheet(h, view, today) {
  const end = h.archived && h.archived < today ? h.archived : today;
  const ev = L.evaluate(h, end);
  const { day, month } = view;
  const [n, unit] = streakParts(h, ev);
  const pct = L.adherence([ev], L.startOf(h), end).pct;
  const rule = L.ruleAt(h, day);
  const r = ev.days.get(day);
  const editor = r && !h.archived
    ? `<div class="chips">${rule.slots.map((s) => `<button data-act="cal-slot" data-slot="${s}" data-key="cs-${s}" aria-pressed="${!!h.log[day]?.[s]}">${icon('check')}${rule.slots.length === 1 ? 'Zaliczone' : SLOT_NAME[s]}</button>`).join('')}
       ${r.scheduled || r.state === 'skip' ? `<button data-act="cal-skip" data-key="cs-skip" aria-pressed="${r.state === 'skip'}">Ważny powód</button>` : ''}</div>` : '';
  const last = ev.missedDays.slice(-6).reverse();
  return `
    <p class="lead">${ruleText(L.currentRule(h))}, od ${fmt(L.startOf(h), 'dayMonth')}</p>
    <div class="hero"><b>${n}</b><p>${streakLines(h, ev, n, unit)}</p></div>
    <dl class="facts">
      <div><dt>Najlepsza</dt><dd>${ev.best.days} ${plural(ev.best.days, 'dzień', 'dni', 'dni')}</dd></div>
      <div><dt>Skuteczność</dt><dd>${pct === null ? '–' : `${pct}%`}</dd></div>
      <div><dt>Pominięte</dt><dd>${ev.missed}</dd></div>
    </dl>
    <div class="monthbar"><button class="round" data-act="cal-month" data-n="-1" data-key="cm-prev" aria-label="Poprzedni miesiąc">${icon('left')}</button>
      <h3>${cap(fmt(month, 'month'))}</h3>
      <button class="round" data-act="cal-month" data-n="1" data-key="cm-next" aria-label="Następny miesiąc" ${month >= monthOf(today) ? 'disabled' : ''}>${icon('right')}</button></div>
    <div class="cal head" aria-hidden="true">${DAY_SHORT.slice(1).map((d) => `<small>${d}</small>`).join('')}</div>
    <div class="cal">${calendar(ev, month, day, end)}</div>
    <div class="dayedit"><p><b>${cap(dateWithDay(day))}</b> ${r ? stateLabel(r) : 'przed startem nawyku'}</p>${editor}
      ${editor ? '<small>Dzień z ważnym powodem nie zrywa passy i nie liczy się jako pominięty. Na przykład choroba, wyjazd, pogrzeb.</small>' : ''}</div>
    ${last.length ? `<h3>Ostatnie pominięcia</h3><p class="missed-list">${last.map((d) => dateWithDay(d)).join(' · ')}</p>` : ''}
    <div class="actions">${h.archived
      ? '<button class="btn" data-act="habit-restore">Przywróć nawyk</button>'
      : '<button class="btn" data-act="habit-edit">Edytuj</button><button class="btn" data-act="habit-archive">Zakończ nawyk</button>'}
      <button class="btn danger" data-act="habit-delete">Usuń z historią</button></div>`;
}
