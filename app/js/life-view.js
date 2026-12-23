// Góra ekranu Dziś i panele: popędzanie, sen, zmiany dnia, cele, zestawy nawyków.
import { addDays, diffDays, fmt } from './dates.js';
import { EXCUSED, TAGS, advice, hm, sleepAvg, sleepMin, targetsOn, trainingOn, weightOn, eatenOn } from './day.js';
import { setTag } from './coach.js';
import { floorKcal, left } from './nutrition.js';
import { PACKS, addPack, existing, nudge } from './packs.js';
import { dec, esc, field, icon, nowTime, numField, radio } from './ui.js';

export function lifeFeature(ctx) {
  const { ui, store } = ctx;
  const db = () => store.db;
  let hidden = null; // popędzanie schowane na dziś, wraca przy następnym otwarciu apki

  /** Wszystko, co na ekranie Dziś jest nad listami. */
  function top(evs, day, today) {
    if (day > today) return '';
    const hour = ctx.hour();
    const goal = targetsOn(db(), day, today);
    const rest = goal && left(goal, eatenOn(db(), day));
    const s = db().sleep[day];
    const plan = trainingOn(db(), day);
    const trained = db().sessions.some((x) => x.date === day);
    const train = db().live && day === today ? 'trwa' : trained ? 'zrobiony' : plan ? (day === today ? 'czeka' : 'nie było') : 'wolne';
    const fact = (act, label, value, sub) => `<button data-act="${act}" data-key="${act}"><span>${label}</span><b>${value}</b><small>${sub}</small></button>`;
    const facts = `<div class="today-facts">
      ${fact('go-training', 'Trening', train, plan ? esc(plan.name) : 'brak w planie')}
      ${fact('go-food', rest && rest.kcal < 0 ? 'Ponad cel' : 'Zostało', rest ? `${Math.abs(rest.kcal)} kcal` : 'cele', rest ? (rest.p > 0 ? `${rest.p} g białka` : 'białko zrobione') : 'ustaw')}
      ${fact('sleep', 'Sen', s ? hm(sleepMin(s)) : 'wpisz', s ? `${s.from}–${s.to}` : 'od–do')}</div>`;
    const steps = db().steps[day] ? `<p class="read steps">Kroki: <b>${db().steps[day].toLocaleString('pl-PL')}</b></p>` : '';
    const tags = db().days[day]?.tags || [];
    const chips = `<div class="chips day-tags">${tags.map((t) => `<button data-act="day-sheet" aria-pressed="true">${TAGS[t]}${t === 'spacer' ? `, ${db().days[day].walk} min` : ''}</button>`).join('')}<button data-act="day-sheet" data-key="day-sheet">${tags.length ? 'Zmień' : day === today ? 'Dziś coś inaczej?' : 'Było coś inaczej?'}</button></div>`;
    if (day !== today) return `${facts}${steps}${chips}`;

    const n = hidden === today ? null : nudge(db(), evs, today, hour);
    const push = n ? `<aside class="nudge"><h2>${esc(n.title)}</h2><ul>${n.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>${n.promise ? `<blockquote>${esc(n.promise.text)}<small>Twoje słowa, ${n.promise.when}</small></blockquote>` : ''}${n.start ? `<p>${esc(n.start)}</p>` : ''}<button class="link" data-act="nudge-hide">Zrozumiano</button></aside>` : '';
    const tips = advice(db(), today, hour);
    const packs = !db().settings.packHint && PACKS.rano.items.some((i) => !existing(db(), i))
      ? `<div class="offer"><button class="main" data-act="pack" data-id="rano"><span class="txt">Poranna rutyna<small>Gotowy zestaw: twarz, prysznic, cera, śniadanie, włosy</small></span>${icon('right')}</button><button class="round" data-act="pack-hide" aria-label="Ukryj propozycję">${icon('close')}</button></div>` : '';
    return `${push}${facts}${steps}${chips}${tips.length ? `<ul class="tips">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}${packs}`;
  }

  /* ---------- Sen ---------- */
  const lastDays = (n) => Array.from({ length: n }, (_, i) => addDays(ctx.today, i - n + 1));
  function sleepBars(n) {
    const days = lastDays(n);
    const avg = sleepAvg(db(), ctx.today, n);
    if (!avg.nights) return '';
    return `<p class="read">Średnio <b>${hm(avg.avg)}</b> z ${avg.nights} nocy</p>
      <div class="bars plain mini" role="img" aria-label="Sen z ostatnich ${n} dni, średnio ${hm(avg.avg)}">${days.map((d) => { const s = db().sleep[d]; return `<span title="${fmt(d, 'short')}: ${s ? hm(sleepMin(s)) : 'brak'}"><i class="${s && sleepMin(s) < 360 ? 'late' : ''}" style="height:${s ? Math.min(100, (sleepMin(s) / 600) * 100) : 0}%"></i></span>`; }).join('')}</div>
      <div class="axis flat"><span>${fmt(days[0], 'shortDate')}</span><span>dziś</span></div>`;
  }
  function sleepSheet() {
    const day = ui.day > ctx.today ? ctx.today : ui.day;
    const s = db().sleep[day];
    const bed = db().bedAt && Date.now() - db().bedAt < 20 * 3600000 ? db().bedAt : null;
    ctx.openSheet({ type: 'sleep', day }, 'Sen', `${day === ctx.today ? `<button class="btn primary big" data-act="${bed ? 'wake' : 'bed'}">${bed ? 'Już nie śpię' : 'Idę spać'}</button>
      <p class="note">${bed ? `Zapisane zaśnięcie: ${nowTime(new Date(bed))}.` : 'Stuknij przed snem, a rano stuknij jeszcze raz. Godziny wpiszą się same.'}</p>` : ''}
      <form id="sleep-form" novalidate><p class="lead">Noc zakończona ${fmt(day, 'dayMonth')}</p><div class="pair"><label class="field"><span>Zaśnięcie</span><input type="time" name="from" value="${s?.from || ''}"></label><label class="field"><span>Pobudka</span><input type="time" name="to" value="${s?.to || ''}"></label></div>
      <p class="error" data-error role="alert" hidden></p><button class="btn" type="submit">Zapisz godziny</button></form>
      ${sleepBars(14)}`);
  }

  /* ---------- Dziś inaczej ---------- */
  function daySheet() {
    const day = ui.day;
    const rec = db().days[day];
    ctx.openSheet({ type: 'daytags', day }, day === ctx.today ? 'Dziś coś inaczej?' : `Co było inaczej, ${fmt(day, 'dayMonth')}?`, `
      <div class="chips">${['nocka', 'spacer', 'bez_treningu'].map((t) => `<button data-act="tag" data-tag="${t}" data-key="tag-${t}" aria-pressed="${!!rec?.tags.includes(t)}">${TAGS[t]}</button>`).join('')}</div>
      ${rec?.tags.includes('spacer') ? `<form id="walk-form" class="inline-form">${numField('Spacer, minuty', 'min', rec.walk)}<button class="btn" type="submit">Zapisz</button></form>` : ''}
      <h3>Ważny powód</h3><p class="note">Trening z tych dni nie zerwie passy i będzie na siatce niebieski. Samo „nie idę” liczy się jako opuszczony.</p>
      <div class="chips">${EXCUSED.map((t) => `<button data-act="tag" data-tag="${t}" data-key="tag-${t}" aria-pressed="${!!rec?.tags.includes(t)}">${TAGS[t]}</button>`).join('')}</div>
      <label class="field"><span>Do kiedy, jeśli dłużej niż jeden dzień</span><input type="date" id="until" min="${day}" max="${addDays(day, 90)}" value="${day}"></label>
      <button class="btn wide" data-act="tell-coach">Opowiedz trenerowi</button>`);
  }

  /* ---------- Cele ---------- */
  function goalsSheet() {
    const p = db().profile || {};
    const t = db().targets;
    const now = targetsOn(db(), ctx.today, ctx.today);
    const kg = weightOn(db(), ctx.today);
    ctx.openSheet({ type: 'goals' }, 'Cele', `<form id="goals-form" novalidate>
      <div class="seg">${radio('mode', 'auto', 'Policz za mnie', t.mode === 'auto' || !t.mode)}${radio('mode', 'own', 'Własne liczby', t.mode === 'own')}</div>
      <div data-when="mode=auto"><div class="seg">${radio('sex', 'm', 'Mężczyzna', p.sex === 'm')}${radio('sex', 'k', 'Kobieta', p.sex === 'k')}</div>
        <div class="trio">${numField('Wiek', 'age', p.age)}${numField('Wzrost, cm', 'height', p.height)}${numField('Waga, kg', 'kg', kg)}</div>
        <fieldset><legend>Cel</legend><div class="seg">${radio('goal', 'redukcja', 'Redukcja', p.goal === 'redukcja')}${radio('goal', 'utrzymanie', 'Utrzymanie', !p.goal || p.goal === 'utrzymanie')}${radio('goal', 'masa', 'Masa', p.goal === 'masa')}</div></fieldset>
        <fieldset><legend>Dzień bez treningu to głównie</legend><div class="seg">${radio('life', 'siedzacy', 'Siedzenie', !p.life || p.life === 'siedzacy')}${radio('life', 'ruch', 'Trochę ruchu', p.life === 'ruch')}${radio('life', 'fizyczny', 'Praca fizyczna', p.life === 'fizyczny')}</div></fieldset>
        <p class="note">Cel rośnie w dni z treningiem i spacerem, a maleje, gdy zaznaczysz, że nie idziesz. Poniżej 18 lat apka nie ustawia redukcji.</p></div>
      <div data-when="mode=own"><div class="quad">${numField('kcal', 'kcal', now?.kcal)}${numField('Białko', 'p', now?.p)}${numField('Tłuszcz', 'f', now?.f)}${numField('Węgl.', 'c', now?.c)}</div><p class="note">Cel będzie taki sam każdego dnia.</p></div>
      <p class="error" data-error role="alert" hidden></p><button class="btn primary" type="submit">Zapisz</button></form>`);
  }

  /* ---------- Zestawy ---------- */
  function packSheet(id) {
    const pack = PACKS[id];
    ctx.openSheet({ type: 'pack', id }, pack.name, `<form id="pack-form" novalidate><ul>${pack.items.map((i) => {
      const have = existing(db(), i);
      const when = i.rule.type === 'interval' ? `raz na ${i.rule.every} dni` : i.rule.slots.length > 1 ? 'rano i wieczorem' : 'codziennie';
      return `<li><label class="switch"><input type="checkbox" name="item" value="${esc(i.name)}" ${have ? 'disabled' : 'checked'}><span>${esc(i.name)}<small>${have ? `masz już: ${esc(have.name)}` : when}</small></span></label></li>`;
    }).join('')}</ul>
      ${field('Po co to robisz?', 'why', db().promise?.text || '', 'maxlength="160" placeholder="Jedno zdanie do siebie na gorszy dzień"')}
      <p class="note">Gdy zaczniesz odpuszczać, apka pokaże Ci to zdanie razem z listą tego, co przepadło.</p>
      <button class="btn primary" type="submit">Włącz</button></form>`);
  }
  const packList = () => `<ul>${Object.entries(PACKS).map(([id, p]) => `<li class="row"><button class="main" data-act="pack" data-id="${id}"><span class="txt">${p.name}<small>${p.items.map((i) => i.name).join(', ')}</small></span></button></li>`).join('')}</ul>`;

  const error = (form, text) => {
    const box = form.querySelector('[data-error]');
    box.textContent = text;
    box.hidden = false;
  };

  return {
    top, sleepBars, packList,
    actions: {
      'nudge-hide'() {
        hidden = ctx.today;
        ctx.render();
      },
      'pack-hide': () => ctx.commit(() => (db().settings.packHint = true), 'Zestawy znajdziesz w zakładce Progres, pod passami.'),
      pack: (el) => packSheet(el.dataset.id),
      'go-training': () => ctx.go('trening'),
      'go-food'() {
        ctx.go('jedzenie');
        ui.foodDay = ui.day < ctx.today ? ui.day : null;
        ctx.render();
      },
      goals: goalsSheet,
      sleep: sleepSheet,
      bed() {
        ctx.closeSheet();
        ctx.commit(() => (db().bedAt = Date.now()), 'Dobranoc. Rano stuknij „Już nie śpię”.');
      },
      wake() {
        const rec = { from: nowTime(new Date(db().bedAt)), to: nowTime() };
        ctx.closeSheet();
        ctx.commit(() => {
          db().sleep[ctx.today] = rec;
          db().bedAt = null;
        }, `Sen: ${hm(sleepMin(rec))}.`);
      },
      'day-sheet': daySheet,
      tag(el) {
        const { day } = ctx.sheet();
        const { tag } = el.dataset;
        const on = el.getAttribute('aria-pressed') !== 'true';
        const value = document.querySelector('#until').value;
        const until = EXCUSED.includes(tag) && value > day && diffDays(day, value) <= 90 ? value : day;
        ctx.commit(() => {
          for (let d = day; d <= until; d = addDays(d, 1)) setTag(db(), d, tag, on);
        });
        daySheet();
        document.querySelector('#until').value = until;
      },
      'tell-coach'() {
        ctx.closeSheet();
        ctx.askCoach('Dziś jest inaczej: ');
      },
    },
    changes: {},
    inputs: { 'goals-form': (form) => ctx.syncWhen(form) },
    submits: {
      'sleep-form'(form) {
        const from = form.elements.from.value;
        const to = form.elements.to.value;
        const { day } = ctx.sheet();
        if (!from || !to || from === to) return error(form, 'Podaj obie godziny.');
        ctx.closeSheet();
        ctx.commit(() => (db().sleep[day] = { from, to }), `Sen: ${hm(sleepMin({ from, to }))}.`);
      },
      'walk-form'(form) {
        const n = Math.round(dec(form.elements.min.value));
        const { day } = ctx.sheet();
        if (!(n >= 1 && n <= 1000)) return;
        ctx.closeSheet();
        ctx.commit(() => setTag(db(), day, 'spacer', true, n));
      },
      'goals-form'(form) {
        const f = new FormData(form);
        const num = (k) => dec(f.get(k));
        if (f.get('mode') === 'own') {
          const v = { kcal: num('kcal'), p: num('p'), f: num('f'), c: num('c') };
          if (!Object.values(v).every((n) => n >= 0 && n <= 10000)) return error(form, 'Uzupełnij wszystkie liczby.');
          const min = floorKcal(db().profile, weightOn(db(), ctx.today) || 70);
          if (v.kcal < min) return error(form, `Poniżej ${min} kcal to za mało. Niższy cel ustal z dietetykiem lub lekarzem.`);
          ctx.closeSheet();
          return ctx.commit(() => (db().targets = { mode: 'own', ...Object.fromEntries(Object.entries(v).map(([k, n]) => [k, Math.round(n)])) }));
        }
        const p = { sex: f.get('sex'), age: Math.round(num('age')), height: Math.round(num('height')), goal: f.get('goal'), life: f.get('life') };
        const kg = Math.round(num('kg') * 10) / 10;
        if (!p.sex) return error(form, 'Zaznacz płeć. Wzór na kalorie jej wymaga.');
        if (!(p.age >= 13 && p.age <= 100)) return error(form, 'Podaj wiek od 13 do 100 lat.');
        if (!(p.height >= 120 && p.height <= 230)) return error(form, 'Podaj wzrost w centymetrach, np. 180.');
        if (!(kg >= 30 && kg <= 300)) return error(form, 'Podaj wagę w kilogramach.');
        ctx.closeSheet();
        ctx.commit(() => {
          db().profile = p;
          if (weightOn(db(), ctx.today) !== kg) db().weights[ctx.today] = kg;
          db().targets = { mode: 'auto' };
        });
      },
      'pack-form'(form) {
        const f = new FormData(form);
        const why = f.get('why').trim();
        const { id } = ctx.sheet();
        ctx.closeSheet();

        const before = db().promise?.text;
        ctx.commit(() => {
          addPack(db(), id, f.getAll('item'), ctx.today, store.newId);
          if (why && why !== before) db().promise = { text: why, date: ctx.today };
          if (id === 'rano') db().settings.packHint = true;
        }, 'Zestaw włączony. Startujesz od dziś.');
      },
    },
  };
}
