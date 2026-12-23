// Zakładka Trening: siatka roku, plan, trening na żywo z przerwami i historia.
import { fmt, weekday } from './dates.js';
import * as T from './training.js';
import { attendance, lightReason, syncTrainingDays, tickTraining, trainingHabit, trainingOn, yearStats } from './day.js';
import { PLAN_PROMPT, PLAN_SCHEMA, cleanDays, nameExercise, syncLive } from './coach.js';
import * as ai from './ai.js';
import * as lock from './lock.js';
import * as phone from './native.js';
import { DAY_SHORT, cap, check, clock, dec, esc, field, header, icon, nf, numField, plural, radio, section } from './ui.js';

const reps = (e) => `${e.min === e.max ? e.max : `${e.min}–${e.max}`} ${e.kind === 'sek' ? 's' : 'powt.'}`;
const amount = (w, r, kind) => `${w ? `${nf(w)} kg × ` : ''}${r}${kind === 'sek' ? ' s' : ''}`;
const sets = (n) => `${n} ${plural(n, 'seria', 'serie', 'serii')}`;
const trainings = (n) => `${n} ${plural(n, 'trening', 'treningi', 'treningów')}`;
const duration = (s) => {
  const m = Math.round((s.end - s.start) / 60000);
  return m > 0 && m < 600 ? `${m >= 60 ? `${Math.floor(m / 60)} h ` : ''}${m % 60} min` : '';
};

/** Karta roku: 7 rzędów dni, kolumna to tydzień. */
export function yearCard(db, year, today) {
  const att = attendance(db, today);
  const s = yearStats(att, year);
  const lead = weekday(`${year}-01-01`) - 1;
  let cells = '<i></i>'.repeat(lead);
  let months = '';
  let n = lead;
  for (let m = 1; m <= 12; m++) {
    const ym = `${year}-${String(m).padStart(2, '0')}`;
    months += `<span style="grid-column:${Math.floor(n / 7) + 1}">${fmt(ym, 'monthShort')}</span>`;
    for (let d = 1; d <= new Date(Date.UTC(year, m, 0)).getUTCDate(); d++, n++) {
      const date = `${ym}-${String(d).padStart(2, '0')}`;
      cells += `<i class="${att.at(date)}${date === today ? ' this-day' : ''}"></i>`;
    }
  }
  const weeks = Math.ceil(n / 7);
  const label = `${year}: ${trainings(s.yes)}, opuszczone ${s.no}, z ważnym powodem ${s.free}. Otwórz kalendarz`;
  const nav = (dir, on) => (on ? `<button class="round" data-act="w-year" data-n="${dir}" data-key="year${dir}" aria-label="${dir < 0 ? 'Poprzedni rok' : 'Następny rok'}">${icon(dir < 0 ? 'left' : 'right')}</button>` : '');
  return `<div class="year"><div class="year-head"><h2>${year}</h2>${nav(-1, att.first.slice(0, 4) < year)}${nav(1, year < today.slice(0, 4))}<span>${trainings(s.yes)}</span></div>
    <button class="year-grid" data-act="w-calendar" data-key="year-grid" aria-label="${label}" style="--w:${weeks}"><div class="months" aria-hidden="true">${months}</div><div class="cells" aria-hidden="true">${cells}</div></button>
    <ul class="year-legend"><li><i class="yes"></i>Był</li><li><i class="no"></i>Opuszczony</li><li><i class="plan"></i>W planie</li><li><i class="free"></i>Ważny powód</li></ul>
    <dl class="facts"><div><dt>Passa</dt><dd>${att.streak.count} z rzędu</dd></div><div><dt>Opuszczone</dt><dd>${s.no}</dd></div><div><dt>Frekwencja</dt><dd>${s.no || s.free ? `${s.pct}%` : '–'}</dd></div></dl></div>`;
}

export function trainingFeature(ctx) {
  const { ui, store, handoff } = ctx;
  const player = document.querySelector('#player');
  let draft = null;
  let timer = null;
  let adding = null; // plan odczytany ze zdjęć, czeka na zatwierdzenie

  const db = () => store.db;
  const live = () => store.db.live;
  const findDay = (id) => db().plan.find((d) => d.id === id);
  const findEx = (id) => {
    for (const d of db().plan) for (const e of d.exercises) if (e.id === id) return { d, e };
    return null;
  };

  /* ---------- Ekran ---------- */
  function screen(_, today) {
    const { plan, sessions } = db();
    const due = trainingOn(db(), today);
    const done = sessions.filter((s) => s.date === today);
    const day = findDay(ui.planDay) || due || plan.find((d) => d.weekdays.some((w) => w > weekday(today))) || plan[0];
    const reason = lightReason(db(), today);
    const light = ui.light ?? !!reason;
    const sub = live() ? 'Trening trwa' : done.length ? `Dziś zrobione: ${nf(done.reduce((a, s) => a + T.tonnage(s), 0))} kg` : due ? `Dziś: ${esc(due.name)}` : 'Dziś bez treningu w planie';

    const start = live()
      ? `<button class="btn primary big" data-act="w-resume">Wróć do treningu</button>`
      : day && day.exercises.length ? `${reason || ui.light ? `<label class="switch"><input type="checkbox" data-change="w-light" ${light ? 'checked' : ''}><span>Lżej o 10%${reason ? ` (${reason})` : ''}</span></label>` : ''}
        <button class="btn big${done.length ? '' : ' primary'}" data-act="w-start" data-id="${day.id}">Zacznij: ${esc(day.name)}</button>` : '';

    const rows = day?.exercises.map((e) => {
      const s = T.suggest(e, sessions, 0, light);
      return `<li class="row"><button class="main" data-act="w-ex" data-id="${e.id}" data-key="ex-${e.id}"><span class="txt">${esc(e.name)}<small>${sets(e.sets)} · ${reps(e)} · przerwa ${clock(e.rest)}${e.note ? `<br>${esc(e.note)}` : ''}</small></span>
        <span class="when strong">${e.kind === 'sek' || !s.w ? amount(s.w, s.r, e.kind) : `${nf(s.w)} kg`}</span></button></li>`;
    }).join('');
    const pick = plan.length ? `<div class="chips days">${plan.map((d) => `<button data-act="w-day" data-id="${d.id}" data-key="d-${d.id}" aria-pressed="${d === day}">${d.weekdays.map((w) => DAY_SHORT[w]).join(', ') || esc(d.name)}</button>`).join('')}<button data-act="w-new-day" aria-label="Dodaj dzień treningowy">${icon('plus')}</button></div>` : '';

    const recent = [...sessions].reverse().slice(0, ui.allSessions ? 200 : 4);
    return `${header('Trening', sub, '', '')}
      ${start}
      ${yearCard(db(), ui.year || today.slice(0, 4), today)}
      ${plan.length ? section(esc(day.name), `${pick}<ul>${rows}</ul>
        <div class="actions"><button class="btn" data-act="w-ex" data-day="${day.id}">Dodaj ćwiczenie</button><button class="btn" data-act="w-edit-day" data-id="${day.id}">Edytuj dzień</button></div>`)
        : `<p class="empty">Nie masz jeszcze planu. Wczytaj go ze zrzutów innej aplikacji albo dodaj dzień ręcznie.</p><div class="actions"><button class="btn" data-act="w-new-day">Dodaj dzień</button></div>`}
      ${handoff.on() ? '<button class="btn wide" data-act="w-photos-app">Wczytaj plan ze zrzutów</button>' : '<label class="btn file wide">Wczytaj plan ze zrzutów<input type="file" accept="image/*" multiple data-change="w-photos"></label>'}
      ${section('Historia', recent.length ? `<ul>${recent.map((s) => `<li class="row"><button class="main" data-act="w-session" data-id="${s.id}"><span class="txt">${esc(s.name)}<small>${cap(fmt(s.date, 'short'))}${duration(s) ? ` · ${duration(s)}` : ''}${s.light ? ' · lżejszy' : ''}</small></span><span class="when">${nf(T.tonnage(s))} kg</span></button></li>`).join('')}</ul>` : '')}
      ${sessions.length > recent.length ? '<button class="link wide" data-act="w-all">Pokaż wszystkie</button>' : ''}`;
  }

  /* ---------- Trening na żywo ---------- */
  function ensureDraft() {
    const l = live();
    const it = l.items[l.cur];
    const key = `${it.ex.id}/${it.ex.name}/${it.ex.weight}/${it.done.length}`;
    if (draft?.key !== key) draft = { key, ...T.target(l, db().sessions) };
    return draft;
  }

  function lockInfo() {
    const l = live();
    const { ex, done } = l.items[l.cur];
    const d = ensureDraft();
    const what = `Seria ${done.length + 1} z ${ex.sets}: ${amount(d.w, d.r, ex.kind)}`;
    const big = d.w ? `${nf(d.w)} × ${d.r}` : String(d.r);
    return l.restUntil
      ? { title: `Przerwa. Dalej: ${ex.name}`, sub: what, big, small: 'po przerwie' }
      : { title: ex.name, sub: `${what} · dalej = zrobione`, big, small: `seria ${done.length + 1} z ${ex.sets}` };
  }
  function syncPhone() {
    const l = live();
    if (!l || !db().settings.lock) return phone.endWorkout();
    const { w, r } = ensureDraft();
    const sets = T.remaining(l, db().sessions, { w, r }).map((s) => ({
      exercise: s.ex.name, number: s.number, count: s.ex.sets, rest: s.ex.rest,
      goal: amount(s.w, s.r, s.ex.kind) + (s.ex.fail && s.number >= s.ex.sets ? ', do upadku' : ''),
    }));
    return phone.showWorkout({
      id: String(l.start), title: l.name, seen: l.phone || 0, ring: db().settings.ring !== false, sets,
      restStart: l.restUntil ? l.restUntil - l.restTotal * 1000 : null, restEnd: l.restUntil,
    });
  }

  /** Dopisuje serie zaliczone przyciskiem z ekranu blokady. */
  function fromPhone({ id, pressed }) {
    const l = live();
    if (!l || String(l.start) !== id || !Array.isArray(pressed) || pressed.length <= (l.phone || 0)) return;
    ctx.commit(() => {
      for (const at of pressed.slice(l.phone || 0)) {
        if (!Number.isFinite(at) || T.finished(l)) break;
        const { w, r } = ensureDraft();
        T.completeSet(l, { w, r }, at);
      }
      l.phone = pressed.length;
      if (l.restUntil && l.restUntil <= Date.now()) l.restUntil = null;
    });
    draw();
    syncPhone();
  }

  function syncLock() {
    if (phone.isNative()) {
      syncPhone();
      return;
    }
    if (!lock.active() || !live() || T.finished(live())) return;
    if (live().restUntil) lock.rest(live().restUntil, lockInfo());
    else lock.work(lockInfo());
  }

  function arm() {
    if (phone.isNative()) syncPhone();
    else if (db().settings.lock) {
      lock.start({
        next: () => (live()?.restUntil ? endRest(true) : finishSet()),
        back: undo,
        restEnd() {
          endRest(false);
        },
        blocked: () => ctx.toast('Telefon nie pozwolił włączyć odtwarzacza. Licznik działa na ekranie.'),
      });
      syncLock();
    } else {
      lock.stop();
      lock.prepareBeep();
    }
  }
  function openPlayer() {
    arm();
    lock.keepAwake(true);
    if (!player.open) player.showModal();
    draw();
    clearInterval(timer);
    timer = setInterval(tick, 250);
  }
  function closePlayer() {
    clearInterval(timer);
    lock.keepAwake(false);
    if (player.open) player.close();
    ctx.render();
  }

  function tick() {
    const l = live();
    if (!l || !player.open) return;
    const now = Date.now();
    const el = player.querySelector('[data-elapsed]');
    if (el) el.textContent = clock(Math.floor((now - l.start) / 1000));
    if (!l.restUntil) return;
    // Przy włączonym odtwarzaczu koniec przerwy ogłasza dźwięk; zegar jest tylko zabezpieczeniem.
    // W apce natywnej dzwoni i wibruje telefon.
    if (now >= l.restUntil + (lock.active() || phone.isNative() ? 700 : 0)) {
      if (!lock.active() && !phone.isNative()) lock.beep();
      endRest(false);
      return;
    }
    const left = T.restLeft(l, now);
    const num = player.querySelector('[data-rest]');
    if (num) num.textContent = clock(left);
    const bar = player.querySelector('[data-bar]');
    if (bar) bar.style.width = `${Math.min(100, ((l.restUntil - now) / 1000 / Math.max(1, l.restTotal)) * 100)}%`;
  }

  function finishSet() {
    const l = live();
    if (!l || T.finished(l)) return;
    const { w, r } = ensureDraft();
    ctx.commit(() => T.completeSet(l, { w, r }, Date.now()));
    phone.vibrate('done');
    if (T.finished(l)) lock.stop();
    if (phone.isNative() || !T.finished(l)) syncLock();
  }
  function endRest() {
    const l = live();
    if (!l?.restUntil) return;
    ctx.commit(() => (l.restUntil = null));
    syncLock();
  }
  function undo() {
    const l = live();
    if (!l) return;
    let back = null;
    ctx.commit(() => (back = T.undoSet(l)));
    if (back) {
      ensureDraft();
      Object.assign(draft, { w: back.w, r: back.r, why: 'popraw i zapisz jeszcze raz' });
      draw();
    }
    syncLock();
  }

  function draw() {
    const l = live();
    if (!l || !player.open) return;
    const all = T.finished(l);
    const it = l.items[l.cur];
    const { ex, done } = it;
    const now = Date.now();
    const d = ensureDraft();
    const no = done.length + 1;
    const unit = ex.kind === 'sek' ? 'sekundy' : 'powtórzenia';
    const step = ex.step || T.STEP;
    const knob = (k, label, value, n) => `<div class="knob"><span>${label}</span><div><button class="round" data-act="p-step" data-k="${k}" data-n="${-n}" aria-label="Mniej">−</button><input inputmode="decimal" data-change="p-${k}" value="${nf(value)}" aria-label="${label}"><button class="round" data-act="p-step" data-k="${k}" data-n="${n}" aria-label="Więcej">+</button></div></div>`;

    const body = all
      ? `<div class="now"><h2>Wszystkie serie zrobione</h2><p>${nf(T.volume(l.items.flatMap((i) => i.done)))} kg w sumie</p></div><button class="btn primary big" data-act="p-finish" data-sure="1">Zapisz trening</button>`
      : l.restUntil
        ? `<div class="rest"><p>Przerwa</p><b data-rest>${clock(T.restLeft(l, now))}</b><div class="bar"><i data-bar></i></div>
            <div class="rest-actions"><button class="btn" data-act="p-rest" data-n="-15">−15 s</button><button class="btn" data-act="p-rest" data-n="15">+15 s</button><button class="btn primary" data-act="p-skip">Pomiń</button></div></div>
           <div class="next"><p>Dalej</p><h2>${esc(ex.name)}</h2><p>Seria ${no} z ${ex.sets}, <b>${amount(d.w, d.r, ex.kind)}</b>${ex.fail && no >= ex.sets ? ', do upadku' : ''}</p></div>`
        : `<div class="now"><p>Seria ${no} z ${ex.sets}${ex.fail && no >= ex.sets ? ' · do upadku' : ''}</p><h2>${esc(ex.name)}</h2>${ex.note ? `<p class="note">${esc(ex.note)}</p>` : ''}</div>
           <div class="knobs">${knob('w', 'kg', d.w, step)}${knob('r', unit, d.r, ex.kind === 'sek' ? 5 : 1)}</div>
           <p class="why">Cel ${reps(ex)}, ${esc(d.why)}</p>
           <button class="btn primary big" data-act="p-done" data-key="p-done">Zrobione</button>`;

    const list = l.items.map((x, i) => `<li class="row${x.done.length >= x.ex.sets ? ' on' : ''}${i === l.cur && !all ? ' cur' : ''}"><button class="main" data-act="p-go" data-i="${i}" data-key="go-${i}"><span class="txt">${esc(x.ex.name)}<small>${x.done.map((s) => amount(s.w, s.r, x.ex.kind)).join(' · ') || `${sets(x.ex.sets)} · ${reps(x.ex)}`}</small></span><span class="when">${x.done.length}/${x.ex.sets}</span></button></li>`).join('');

    const top = player.scrollTop;
    player.innerHTML = `<div class="player"><div class="player-head"><button class="round" data-act="p-min" aria-label="Zwiń trening">${icon('dol')}</button>
        <p><b data-elapsed>${clock(Math.floor((now - l.start) / 1000))}</b> · ${T.doneCount(l)} z ${T.setCount(l)} serii${l.light ? ' · lżej' : ''}</p>
        <button class="link" data-act="p-finish">Zakończ</button></div>
      ${body}
      <div class="actions">${T.doneCount(l) ? '<button class="btn" data-act="p-undo">Popraw serię</button>' : ''}${all ? '' : `<button class="btn" data-act="w-ex" data-id="${ex.id}">Zmień ćwiczenie</button>`}</div>
      <ul class="all">${list}</ul>
      <label class="switch"><input type="checkbox" data-change="p-lock" ${db().settings.lock ? 'checked' : ''}><span>Przerwa na ekranie blokady<small>${phone.isNative() ? 'Okienko z odliczaniem i przyciskiem „Zrobione”. Muzyka gra dalej.' : 'Działa przez odtwarzacz, więc zatrzyma muzykę z innych aplikacji. Przycisk „następny” to „zrobione”.'}</small></span></label></div>`;
    player.scrollTop = top;
    tick();
  }

  function finish() {
    const l = live();
    lock.stop();
    phone.endWorkout();
    clearInterval(timer);
    lock.keepAwake(false);
    if (player.open) player.close();
    draft = null;
    ui.light = undefined;
    if (!T.doneCount(l)) {
      ctx.commit(() => (db().live = null), 'Trening przerwany bez zapisanych serii.');
      return;
    }
    const s = T.toSession(l, { id: store.newId(), date: ctx.today, now: Date.now() });
    const records = countRecords(s, db().sessions);
    const prev = [...db().sessions].reverse().find((x) => x.dayId === s.dayId);
    ctx.commit(() => {
      db().sessions.push(s);
      db().live = null;
      tickTraining(db(), ctx.today);
    });
    ctx.openSheet({ type: 'info' }, 'Trening zapisany', `${sessionFacts(s)}
      ${records ? `<p class="lead">${records} ${plural(records, 'rekord', 'rekordy', 'rekordów')} w tym treningu.</p>` : ''}
      ${prev ? `<p class="lead">Poprzednio ten dzień: ${nf(T.tonnage(prev))} kg.</p>` : ''}
      <button class="btn primary big" data-act="close">Gotowe</button>`);
  }
  function countRecords(s, before) {
    const best = (list, n) => list.filter((x) => x.n === n).reduce((a, x) => (x.w > a.w || (x.w === a.w && x.r > a.r) ? x : a), { w: -1, r: 0 });
    const old = before.flatMap((x) => x.sets);
    return [...new Set(s.sets.map((x) => x.n))].filter((n) => {
      const a = best(s.sets, n);
      const b = best(old, n);
      return b.w >= 0 && (a.w > b.w || (a.w === b.w && a.r > b.r));
    }).length;
  }

  /* ---------- Panele ---------- */
  const sessionFacts = (s) => `<dl class="facts"><div><dt>Czas</dt><dd>${duration(s) || '–'}</dd></div><div><dt>Ciężar</dt><dd>${nf(T.tonnage(s))} kg</dd></div><div><dt>Serie</dt><dd>${s.sets.length || '–'}</dd></div></dl>`;

  function sessionSheet(s) {
    const by = new Map();
    for (const x of s.sets) by.set(x.n, [...(by.get(x.n) || []), amount(x.w, x.r)]);
    ctx.openSheet({ type: 'session', id: s.id }, s.name, `<p class="lead">${cap(fmt(s.date, 'weekday'))}, ${fmt(s.date, 'dayMonth')}</p>${sessionFacts(s)}
      ${by.size ? `<ul>${[...by].map(([n, q]) => `<li class="row plain"><span class="txt">${esc(n)}<small>${q.join(' · ')}</small></span></li>`).join('')}</ul>` : '<p class="note">Na zrzucie nie było widać poszczególnych serii.</p>'}
      <div class="actions"><button class="btn danger" data-act="w-session-delete">Usuń</button></div>`);
  }

  function exerciseSheet(hit, dayId) {
    const e = hit?.e || { name: '', sets: 3, min: 8, max: 12, weight: 0, rest: 120, kind: 'powt', note: '' };
    ctx.openSheet({ type: 'exercise', id: hit?.e.id, dayId: hit?.d.id || dayId }, hit ? 'Ćwiczenie' : 'Nowe ćwiczenie', `<form id="exercise-form" novalidate>
      ${field('Nazwa', 'name', e.name, 'maxlength="80"')}
      <div class="trio">${numField('Serie', 'sets', e.sets)}${numField('Od', 'min', e.min)}${numField('Do', 'max', e.max)}</div>
      <div class="seg">${radio('kind', 'powt', 'Powtórzenia', e.kind !== 'sek')}${radio('kind', 'sek', 'Sekundy', e.kind === 'sek')}</div>
      <div class="trio">${numField('Ciężar, kg', 'weight', e.weight)}${numField('Skok, kg', 'step', e.step || T.STEP)}${numField('Przerwa, s', 'rest', e.rest)}</div>
      <label class="switch"><input type="checkbox" name="fail" ${e.fail ? 'checked' : ''}><span>Ostatnia seria do upadku</span></label>
      <label class="field"><span>Notatka</span><textarea name="note" rows="2" maxlength="200">${esc(e.note)}</textarea></label>
      <p class="error" data-error role="alert" hidden></p>
      <button class="btn primary" type="submit">Zapisz</button></form>
      ${hit ? `<div class="actions"><button class="btn" data-act="w-ask-swap">Zapytaj trenera o zamiennik</button><button class="btn" data-act="w-move" data-n="-1">Wyżej</button><button class="btn" data-act="w-move" data-n="1">Niżej</button><button class="btn danger" data-act="w-ex-delete">Usuń</button></div>` : ''}`);
  }

  function daySheet(d) {
    ctx.openSheet({ type: 'day', id: d?.id }, d ? 'Dzień treningowy' : 'Nowy dzień', `<form id="day-form" novalidate>${field('Nazwa', 'name', d?.name || '', 'maxlength="40"')}
      <fieldset><legend>Kiedy</legend><div class="week-pick">${DAY_SHORT.slice(1).map((n, i) => check('days', i + 1, n, d?.weekdays.includes(i + 1))).join('')}</div></fieldset>
      <p class="note">Te dni trafiają do nawyku treningu i na siatkę roku. Zmiana działa od dziś.</p>
      <p class="error" data-error role="alert" hidden></p><button class="btn primary" type="submit">Zapisz</button></form>
      ${d ? '<div class="actions"><button class="btn danger" data-act="w-day-delete">Usuń dzień</button></div>' : ''}`);
  }

  async function readPhotos(files) {
    if (!ai.ready()) return ctx.needKey();
    ctx.openSheet({ type: 'info' }, 'Czytam plan', '<p class="lead busy">Gemini przepisuje ćwiczenia ze zrzutów. To może potrwać do minuty.</p>');
    try {
      const images = [];
      for (const f of [...files].slice(0, 12)) images.push(await ai.photo(f, 1500));
      const r = await ai.ask({ system: PLAN_PROMPT, messages: [{ role: 'user', text: 'Przepisz ten plan.', images }], schema: PLAN_SCHEMA });
      reviewPlan(r);
    } catch (e) {
      ctx.fail('Nie udało się odczytać planu', e);
    }
  }

  /** Pokazuje odczytany plan do zatwierdzenia. */
  function reviewPlan(r) {
    adding = cleanDays(r?.days, store.newId, ctx.today);
    if (!adding.length) return ctx.openSheet({ type: 'info' }, 'Nie widzę planu', '<p class="lead">Na tych zdjęciach nie ma planu treningowego.</p>');
    return ctx.openSheet({ type: 'info' }, 'Sprawdź plan', `${r.note ? `<p class="lead">${esc(r.note)}</p>` : ''}${adding.map((d) => `<h3>${esc(d.name)}${d.weekdays.length ? ` (${d.weekdays.map((w) => DAY_SHORT[w]).join(', ')})` : ''}</h3><ul>${d.exercises.map((e) => `<li class="row plain"><span class="txt">${esc(nameExercise(e))}</span></li>`).join('')}</ul>`).join('')}
        <div class="actions"><button class="btn primary" data-act="w-plan-save" data-mode="add">Dodaj do planu</button><button class="btn" data-act="w-plan-save" data-mode="replace">Zastąp plan</button></div>`);
  }
  handoff.register('plan', reviewPlan);

  const error = (form, text, name) => {
    const box = form.querySelector('[data-error]');
    box.textContent = text;
    box.hidden = false;
    form.elements[name]?.focus?.();
  };

  return {
    screen,
    refresh: draw,
    close: closePlayer,
    onVisible() {
      if (live()) phone.askNews();
      if (player.open) {
        lock.keepAwake(true);
        tick();
      }
    },
    fromPhone,
    /** Po zmianie planu przez trenera okienko ma pokazać nowe ćwiczenie. */
    sync: () => live() && syncLock(),
    actions: {
      'w-year'(el) {
        ui.year = String(Number(ui.year || ctx.today.slice(0, 4)) + Number(el.dataset.n));
        ctx.render();
      },
      'w-calendar'() {
        const h = trainingHabit(db());
        if (h) ctx.openHabit(h.id);
      },
      'w-day'(el) {
        ui.planDay = el.dataset.id;
        ctx.render();
      },
      'w-start'(el) {
        const day = findDay(el.dataset.id);
        const light = ui.light ?? !!lightReason(db(), ctx.today);
        ctx.commit(() => (db().live = T.startLive(day, { light, now: Date.now() })));
        openPlayer();
      },
      'w-resume': openPlayer,
      'w-photos-app': () => handoff.start({ kind: 'plan', key: 'days', photo: true, system: PLAN_PROMPT, schema: PLAN_SCHEMA, text: 'Przepisz plan ze zdjęć.' }),
      'w-new-day': () => daySheet(null),
      'w-edit-day': (el) => daySheet(findDay(el.dataset.id)),
      'w-ex': (el) => exerciseSheet(el.dataset.id ? findEx(el.dataset.id) : null, el.dataset.day),
      'w-session': (el) => sessionSheet(db().sessions.find((s) => s.id === el.dataset.id)),
      'w-all'() {
        ui.allSessions = true;
        ctx.render();
      },
      'w-session-delete'() {
        const { id } = ctx.sheet();
        ctx.closeSheet();
        ctx.commit(() => (db().sessions = db().sessions.filter((s) => s.id !== id)), 'Usunięto trening.');
      },
      'w-ex-delete'() {
        const { d, e } = findEx(ctx.sheet().id);
        ctx.closeSheet();
        ctx.commit(() => {
          d.exercises = d.exercises.filter((x) => x !== e);
          syncLive(db(), e.id, null);
        }, `Usunięto: ${e.name}`);
      },
      'w-move'(el) {
        const { d, e } = findEx(ctx.sheet().id);
        const i = d.exercises.indexOf(e);
        const j = i + Number(el.dataset.n);
        if (j < 0 || j >= d.exercises.length) return;
        ctx.commit(() => ([d.exercises[i], d.exercises[j]] = [d.exercises[j], e]));
        ctx.closeSheet();
      },
      'w-ask-swap'() {
        const { e } = findEx(ctx.sheet().id);
        ctx.closeSheet();
        closePlayer();
        ctx.askCoach(`Zamień ćwiczenie „${e.name}” na inne na te same mięśnie, bo `);
      },
      'w-day-delete'(el) {
        if (!ctx.confirmTap(el, 'Na pewno usunąć?')) return;
        const { id } = ctx.sheet();
        ctx.closeSheet();
        ctx.commit(() => {
          db().plan = db().plan.filter((d) => d.id !== id);
          syncTrainingDays(db(), ctx.today);
        }, 'Usunięto dzień z planu.');
      },
      'w-plan-save'(el) {
        const days = adding;
        adding = null;
        ctx.closeSheet();
        ctx.commit(() => {
          db().plan = el.dataset.mode === 'replace' ? days : [...db().plan, ...days];
          syncTrainingDays(db(), ctx.today);
        }, 'Plan zapisany.');
      },
      'p-min': closePlayer,
      'p-done': finishSet,
      'p-skip': endRest,
      'p-undo': undo,
      'p-rest'(el) {
        ctx.commit(() => T.changeRest(live(), Number(el.dataset.n), Date.now()));
        syncLock();
      },
      'p-step'(el) {
        const d = ensureDraft();
        const k = el.dataset.k;
        d[k] = Math.max(k === 'r' ? 1 : 0, Math.round((d[k] + Number(el.dataset.n)) * 100) / 100);
        draw();
        syncLock();
      },
      'p-go'(el) {
        const i = Number(el.dataset.i);
        if (live().items[i].done.length >= live().items[i].ex.sets) return;
        ctx.commit(() => (live().cur = i));
        player.scrollTop = 0;
        syncLock();
      },
      'p-finish'(el) {
        if (T.doneCount(live()) && !T.finished(live()) && !ctx.confirmTap(el, 'Na pewno?')) return;
        finish();
      },
    },
    changes: {
      'w-light'(el) {
        ui.light = el.checked;
        ctx.render();
      },
      'w-photos'(el) {
        if (el.files.length) readPhotos(el.files);
      },
      'p-lock'(el) {
        ctx.commit(() => (db().settings.lock = el.checked));
        arm();
      },
      'p-w': (el) => setDraft('w', el.value, 0, 1000),
      'p-r': (el) => setDraft('r', el.value, 1, 3600),
    },
    submits: {
      'exercise-form'(form) {
        const f = form.elements;
        const v = { sets: dec(f.sets.value), min: dec(f.min.value), max: dec(f.max.value), weight: dec(f.weight.value), step: dec(f.step.value), rest: dec(f.rest.value) };
        const name = f.name.value.trim();
        if (!name) return error(form, 'Wpisz nazwę.', 'name');
        if (!(Number.isInteger(v.sets) && v.sets >= 1 && v.sets <= 12)) return error(form, 'Serie: od 1 do 12.', 'sets');
        if (!(v.min >= 1 && v.max >= v.min && v.max <= 3600 && Number.isInteger(v.min) && Number.isInteger(v.max))) return error(form, 'Podaj zakres, np. od 8 do 10.', 'min');
        if (!(v.weight >= 0 && v.weight <= 500)) return error(form, 'Ciężar: od 0 do 500 kg.', 'weight');
        if (!(v.step >= 0.25 && v.step <= 50)) return error(form, 'Skok: od 0,25 do 50 kg.', 'step');
        if (!(v.rest >= 0 && v.rest <= 900)) return error(form, 'Przerwa: od 0 do 900 sekund.', 'rest');
        const { id, dayId } = ctx.sheet();
        const old = id && findEx(id);
        const e = { ...(old?.e || { id: store.newId() }), ...v, rest: Math.round(v.rest), name, kind: f.kind.value, fail: f.fail.checked, note: f.note.value.trim() };
        // Sama poprawka nazwy przenosi się na historię; zmiana ciężaru to nowy start.
        const renamed = old && old.e.name !== name && old.e.weight === e.weight;
        if (old && old.e.weight !== e.weight) e.since = ctx.today;
        ctx.closeSheet();
        ctx.commit(() => {
          const d = findDay(dayId);
          if (renamed) for (const s of db().sessions) for (const q of s.sets) if (q.ex === id) q.n = name;
          if (old) d.exercises[d.exercises.indexOf(old.e)] = e;
          else d.exercises.push(e);
          syncLive(db(), e.id, e);
        });
        syncLock();
      },
      'day-form'(form) {
        const name = form.elements.name.value.trim();
        const weekdays = new FormData(form).getAll('days').map(Number);
        if (!name) return error(form, 'Wpisz nazwę, np. Nogi.', 'name');
        const { id } = ctx.sheet();
        ctx.closeSheet();
        ctx.commit(() => {
          const d = findDay(id);
          if (d) Object.assign(d, { name, weekdays });
          else {
            db().plan.push({ id: store.newId(), name, weekdays, exercises: [] });
            ui.planDay = db().plan.at(-1).id;
          }
          syncTrainingDays(db(), ctx.today);
        });
      },
    },
  };

  function setDraft(k, value, lo, hi) {
    const n = dec(value);
    if (n >= lo && n <= hi) ensureDraft()[k] = k === 'r' ? Math.round(n) : n;
    draw();
    syncLock();
  }
}
