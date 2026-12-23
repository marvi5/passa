// Zakładka Jedzenie: ile zostało, wpis tekstem, zdjęciem i kodem, znane produkty.
import { addDays, fmt, relative } from './dates.js';
import * as N from './nutrition.js';
import { eatenOn, targetsOn } from './day.js';
import { FOOD_PROMPT, FOOD_SCHEMA, LABEL_PROMPT, LABEL_SCHEMA, addFood, cleanFood } from './coach.js';
import * as ai from './ai.js';
import { scan } from './scan.js';
import { checksumOk } from './barcode.js';
import { cap, dec, esc, field, header, icon, nf, nowTime, numField, section } from './ui.js';

const MACRO = [['p', 'Białko'], ['f', 'Tłuszcz'], ['c', 'Węglowodany']];
const line = (e) => `B ${nf(e.p)} · T ${nf(e.f)} · W ${nf(e.c)}`;

export function foodFeature(ctx) {
  const { ui, store, handoff } = ctx;
  const db = () => store.db;
  const day = () => ui.foodDay || ctx.today;
  let jobs = []; // zapytania w toku: { id, label, day, error, input }

  function screen(_, today) {
    const d = day();
    const goal = targetsOn(db(), d, today);
    const eaten = eatenOn(db(), d);
    const list = db().foods[d] || [];
    const nav = `<button class="round" data-act="f-day" data-n="-1" data-key="f-prev" aria-label="Poprzedni dzień">${icon('left')}</button><button class="round" data-act="f-day" data-n="1" data-key="f-next" aria-label="Następny dzień" ${d >= today ? 'disabled' : ''}>${icon('right')}</button>`;
    let top = `<div class="hero"><b>${nf(Math.round(eaten.kcal))}</b><p>kcal zjedzone<br><button class="link inline" data-act="goals">Ustaw cele</button></p></div>`;
    if (goal) {
      const rest = N.left(goal, eaten);
      const word = d === today ? (rest.kcal >= 0 ? 'zostało na dziś' : 'ponad cel') : rest.kcal >= 0 ? 'poniżej celu' : 'ponad cel';
      top = `<div class="hero"><b>${Math.abs(rest.kcal)}</b><p>kcal ${word}<br>zjedzone ${Math.round(eaten.kcal)} z ${goal.kcal}${goal.burn ? `, w tym ${goal.burn} za ruch` : ''}<br><button class="link inline" data-act="goals">Zmień cele</button></p></div>
        <div class="macros">${MACRO.map(([k, n]) => `<div><span>${n}</span><b>${rest[k] >= 0 ? `jeszcze ${rest[k]} g` : `${-rest[k]} g ponad`}</b><div class="track"><i style="width:${Math.min(100, goal[k] ? (eaten[k] / goal[k]) * 100 : 0)}%"></i></div><small>${Math.round(eaten[k])} z ${goal[k]} g</small></div>`).join('')}</div>`;
    }
    const known = sorted().slice(0, 6);
    const waiting = jobs.filter((j) => j.day === d).map((j) => `<li class="row plain job"><span class="txt">${esc(j.label)}<small>${j.error ? `<span class="warn">${esc(j.error)}</span>` : '<span class="busy">Liczę kalorie i makro</span>'}</small></span>${j.error ? `<button class="link" data-act="f-retry" data-id="${j.id}">Ponów</button><button class="link" data-act="f-drop" data-id="${j.id}">Usuń</button>` : ''}</li>`).join('');
    const rows = [...list].reverse().map((e) => `<li class="row"><button class="main" data-act="f-edit" data-id="${e.id}" data-key="f-${e.id}"><span class="txt">${esc(e.name)}<small>${nf(e.g)} g · ${line(e)}${e.rough ? '<br>szacunek, sprawdź ilość' : ''}</small></span><span class="when strong">${Math.round(e.kcal)}</span></button></li>`).join('');

    return `${header('Jedzenie', d === today ? cap(fmt(d, 'dayMonth')) : `${cap(fmt(d, 'weekday'))}, ${relative(d, today)}`, nav, '')}
      ${top}
      <form id="food-form" class="composer"><textarea name="text" rows="1" maxlength="600" placeholder="np. 2 jajka i kromka chleba" aria-label="Co było jedzone" enterkeyhint="send"></textarea><button class="round ink" type="submit" aria-label="Dodaj">${icon('wyslij')}</button></form>
      <div class="ways">${handoff.on() ? `<button class="btn" data-act="f-photo-app">${icon('aparat')}Zdjęcie</button>` : `<label class="btn file">${icon('aparat')}Zdjęcie<input type="file" accept="image/*" data-change="f-photo"></label>`}
        <button class="btn" data-act="f-scan">${icon('kod')}Kod</button><button class="btn" data-act="f-new">${icon('plus')}Ręcznie</button></div>
      ${known.length ? section('Ulubione i znane', `<div class="chips known">${known.map((x) => `<button data-act="f-quick" data-id="${x.id}" data-key="q-${x.id}">${x.fav ? icon('gwiazdka') : ''}${esc(x.name)} <small>${N.portion(x.per100, x.g).kcal} kcal</small></button>`).join('')}</div>`, '<button class="link" data-act="f-known">Wszystkie</button>') : ''}
      ${section(d === today ? 'Zjedzone dziś' : 'Zjedzone', waiting || rows ? `<ul>${waiting}${rows}</ul>` : '')}
      ${d === today && goal ? '<button class="btn wide" data-act="f-ideas">Co jeszcze zjeść?</button>' : ''}`;
  }
  const sorted = () => [...db().products].sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || (b.count || 0) - (a.count || 0));

  /* ---------- Szacowanie przez Gemini ---------- */
  async function run(job) {
    job.error = null;
    ctx.render();
    try {
      const images = job.file ? [await ai.photo(job.file)] : [];
      const r = await ai.ask({ system: FOOD_PROMPT, messages: [{ role: 'user', text: job.text || 'Oszacuj ten posiłek.', images }], schema: FOOD_SCHEMA });
      const items = clean(r);
      if (!items.length) throw new ai.AiError(nothing(r));
      jobs = jobs.filter((j) => j !== job);
      save(r, items, job);
    } catch (e) {
      job.error = e instanceof ai.AiError ? e.message : 'Coś poszło nie tak. Spróbuj jeszcze raz.';
      ctx.render();
    }
  }
  const clean = (r) => (Array.isArray(r?.items) ? r.items : []).map((x) => cleanFood(x, store.newId())).filter(Boolean);
  const nothing = (r) => (typeof r?.note === 'string' && r.note ? r.note : 'Nie widzę tu jedzenia.');
  const save = (r, items, { day: d, at }) => ctx.commit(
    () => items.forEach((x) => addFood(db(), d, { ...x, ...(r.sure === false && { rough: true }) }, at, 'ai')),
    `Dodano ${N.sum(items).kcal} kcal i ${nf(Math.round(N.sum(items).p))} g białka.`,
  );
  const viaApp = (text, photo) => handoff.start({
    kind: 'food', key: 'items', meta: { day: day(), at: nowTime() }, photo, system: FOOD_PROMPT, schema: FOOD_SCHEMA,
    text: photo ? `Oszacuj posiłek ze zdjęcia.${text ? ` Podpowiedź: ${text}` : ''}` : `Posiłek: ${text}`,
  });
  handoff.register('food', (r, _, meta) => {
    ctx.go('jedzenie');
    const items = clean(r);
    if (items.length) save(r, items, meta);
    else ctx.toast(nothing(r));
  });
  handoff.register('label', (r, _, meta) => labelRead(r, meta.code));

  function estimate(text, file) {
    if (handoff.on()) return viaApp(text, false);
    if (!ai.ready()) return ctx.needKey();
    const job = { id: store.newId(), label: text || 'Zdjęcie posiłku', text, file, day: day(), at: nowTime() };
    jobs.push(job);
    run(job);
  }

  /* ---------- Produkty ---------- */
  function productSheet(p, { title = 'Produkt', note = '', add = true } = {}) {
    const v = p.per100 || {};
    const packs = [...new Set([p.g, p.pack, 100].filter(Boolean))];
    ctx.openSheet({ type: 'product', id: p.id, code: p.code, pack: p.pack, add }, title, `<form id="product-form" novalidate>
      ${note ? `<p class="lead">${note}</p>` : ''}
      ${field('Nazwa', 'name', p.name || '', 'maxlength="80"')}
      ${numField('Ile, w gramach lub ml', 'g', p.g || 100)}
      <div class="chips">${packs.map((g) => `<button type="button" data-act="f-g" data-g="${g}">${g === p.pack ? `Całe opakowanie, ${g} g` : `${g} g`}</button>`).join('')}</div>
      <p class="total" data-total></p>
      <fieldset><legend>Na 100 g</legend><div class="quad">${numField('kcal', 'kcal', v.kcal)}${numField('Białko', 'p', v.p)}${numField('Tłuszcz', 'f', v.f)}${numField('Węgl.', 'c', v.c)}</div></fieldset>
      <label class="switch"><input type="checkbox" name="fav" ${p.fav ? 'checked' : ''}><span>Ulubiony</span></label>
      <p class="error" data-error role="alert" hidden></p>
      <button class="btn primary" type="submit">${add ? 'Dodaj do dnia' : 'Zapisz'}</button></form>
      ${p.id ? '<div class="actions"><button class="btn danger" data-act="f-product-delete">Usuń ze znanych</button></div>' : ''}`);
    total();
  }
  function readProduct(form) {
    const f = form.elements;
    const per100 = { kcal: dec(f.kcal.value), p: dec(f.p.value), f: dec(f.f.value), c: dec(f.c.value) };
    return { name: f.name.value.trim(), g: Math.round(dec(f.g.value)), per100, fav: f.fav.checked };
  }
  function total() {
    const form = document.querySelector('#product-form');
    if (!form) return;
    const x = readProduct(form);
    const ok = Object.values(x.per100).every((n) => n >= 0) && x.g > 0;
    const t = ok && N.portion(x.per100, x.g);
    form.querySelector('[data-total]').innerHTML = t ? `<b>${t.kcal} kcal</b> · ${line(t)}` : '';
  }

  function scanSheet() {
    let stop = null;
    let closed = false;
    ctx.openSheet({ type: 'scan', onClose: () => { closed = true; stop?.(); } }, 'Zeskanuj kod kreskowy', `<div class="camera"><video playsinline muted></video><i></i></div>
      <p class="note" data-status>Ustaw kod kreskowy w ramce.</p>
      <form id="code-form" class="composer"><input name="code" type="text" inputmode="numeric" maxlength="14" placeholder="albo wpisz cyfry spod kodu" aria-label="Cyfry spod kodu"><button class="round ink" type="submit" aria-label="Szukaj">${icon('wyslij')}</button></form>`);
    const status = document.querySelector('[data-status]');
    if (!navigator.mediaDevices?.getUserMedia) {
      status.textContent = 'Ta przeglądarka nie daje dostępu do aparatu. Wpisz cyfry spod kodu.';
      return;
    }
    scan(document.querySelector('.camera video'), lookup).then((s) => {
      stop = s;
      if (closed) s();
    }).catch(() => {
      status.textContent = 'Brak dostępu do aparatu. Zezwól na niego w ustawieniach telefonu albo wpisz cyfry spod kodu.';
    });
  }

  async function lookup(code) {
    const mine = db().products.find((x) => x.code === code);
    if (mine) return productSheet(mine, { title: 'Znany produkt' });
    ctx.openSheet({ type: 'info' }, 'Szukam produktu', `<p class="lead busy">Kod ${code}</p>`);
    let found = null;
    let problem = 'Tego kodu nie ma w bazie Open Food Facts albo brakuje przy nim wartości odżywczych.';
    try {
      const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_pl,brands,quantity,product_quantity,serving_size,serving_quantity,nutriments`);
      if (res.ok) {
        const data = await res.json();
        found = data.product && N.fromOff(data.product, code);
      } else if (res.status !== 404) problem = 'Baza produktów chwilowo nie odpowiada.';
    } catch {
      problem = 'Nie ma połączenia z bazą produktów.';
    }
    if (found) return productSheet(found, { title: 'Znaleziono', note: 'Dane z Open Food Facts. Porównaj je z etykietą.' });
    ctx.openSheet({ type: 'missing', code }, 'Nie znam tego kodu', `<p class="lead">${problem}</p>
      <div class="actions">${handoff.on() ? '<button class="btn primary" data-act="f-label-app">Zdjęcie tabeli wartości</button>' : '<label class="btn primary file">Zdjęcie tabeli wartości<input type="file" accept="image/*" data-change="f-label"></label>'}<button class="btn" data-act="f-new">Wpisz ręcznie</button></div>
      <p class="note">Po dodaniu apka zapamięta ten kod.</p>`);
  }

  function labelRead(r, code) {
    const x = r?.found && cleanFood({ ...r, g: r.g || 100 }, 'x');
    if (!x) return ctx.openSheet({ type: 'missing', code }, 'Nie udało się odczytać', '<p class="lead">Tabela jest nieczytelna. Zrób zdjęcie z bliska i prosto albo wpisz wartości ręcznie.</p><button class="btn primary big" data-act="f-new">Wpisz ręcznie</button>');
    return productSheet({ code, name: x.name, per100: { kcal: x.kcal, p: x.p, f: x.f, c: x.c }, g: x.g }, { title: 'Sprawdź i dodaj' });
  }

  async function readLabel(file) {
    const { code } = ctx.sheet();
    if (!ai.ready()) return ctx.needKey();
    ctx.openSheet({ type: 'info' }, 'Czytam etykietę', '<p class="lead busy">Gemini odczytuje wartości</p>');
    try {
      const r = await ai.ask({ system: LABEL_PROMPT, messages: [{ role: 'user', text: 'Odczytaj etykietę.', images: [await ai.photo(file, 1500)] }], schema: LABEL_SCHEMA });
      labelRead(r, code);
    } catch (e) {
      ctx.fail('Nie udało się odczytać', e);
    }
  }

  function editSheet(e) {
    ctx.openSheet({ type: 'food', id: e.id, base: { ...e } }, e.name, `<form id="food-edit" novalidate>
      ${numField('Ilość, g lub ml', 'g', e.g)}
      <div class="quad">${numField('kcal', 'kcal', e.kcal)}${numField('Białko', 'p', e.p)}${numField('Tłuszcz', 'f', e.f)}${numField('Węgl.', 'c', e.c)}</div>
      ${e.pid ? '' : '<label class="switch"><input type="checkbox" name="keep"><span>Zapamiętaj jako znany produkt</span></label>'}
      <p class="error" data-error role="alert" hidden></p><button class="btn primary" type="submit">Zapisz</button></form>
      <div class="actions"><button class="btn danger" data-act="f-delete">Usuń</button></div>`);
  }
  const error = (form, text) => {
    const box = form.querySelector('[data-error]');
    box.textContent = text;
    box.hidden = false;
  };

  return {
    screen,
    actions: {
      'f-day'(el) {
        const d = addDays(day(), Number(el.dataset.n));
        ui.foodDay = d >= ctx.today ? null : d;
        ctx.render();
      },
      'f-scan': scanSheet,
      'f-photo-app': () => viaApp(document.querySelector('#food-form').elements.text.value.trim(), true),
      'f-label-app': () => handoff.start({ kind: 'label', key: 'found', meta: { code: ctx.sheet().code }, photo: true, system: LABEL_PROMPT, schema: LABEL_SCHEMA, text: 'Odczytaj etykietę ze zdjęcia.' }),
      'f-new': () => productSheet({ code: ctx.sheet()?.type === 'missing' ? ctx.sheet().code : undefined, g: 100 }, { title: 'Nowy produkt' }),
      'f-g'(el) {
        document.querySelector('#product-form').elements.g.value = el.dataset.g;
        total();
      },
      'f-quick'(el) {
        const p = db().products.find((x) => x.id === el.dataset.id);
        ctx.commit(() => {
          p.count = (p.count || 0) + 1;
          addFood(db(), day(), { id: store.newId(), name: p.name, g: p.g, ...N.portion(p.per100, p.g) }, nowTime(), 'znane', p.id);
        }, `Dodano: ${p.name}, ${p.g} g`);
      },
      'f-known'() {
        ctx.openSheet({ type: 'known' }, 'Znane produkty', `<ul>${sorted().map((x) => `<li class="row"><button class="main" data-act="f-product" data-id="${x.id}"><span class="txt">${esc(x.name)}<small>na 100 g: ${Math.round(x.per100.kcal)} kcal · ${line(x.per100)}</small></span>${x.fav ? icon('gwiazdka') : ''}</button></li>`).join('')}</ul>`);
      },
      'f-product': (el) => productSheet(db().products.find((x) => x.id === el.dataset.id)),
      'f-product-delete'() {
        const { id } = ctx.sheet();
        ctx.closeSheet();
        ctx.commit(() => (db().products = db().products.filter((x) => x.id !== id)), 'Usunięto ze znanych.');
      },
      'f-edit': (el) => editSheet(db().foods[day()].find((e) => e.id === el.dataset.id)),
      'f-delete'() {
        const { id } = ctx.sheet();
        ctx.closeSheet();
        ctx.commit(() => (db().foods[day()] = db().foods[day()].filter((e) => e.id !== id)), 'Usunięto wpis.');
      },
      'f-retry': (el) => run(jobs.find((j) => j.id === el.dataset.id)),
      'f-drop'(el) {
        jobs = jobs.filter((j) => j.id !== el.dataset.id);
        ctx.render();
      },
      'f-ideas': () => ctx.askCoach('Co mogę dziś jeszcze zjeść, żeby domknąć makro? Podaj 2–3 konkretne propozycje z ilościami.', true),
    },
    changes: {
      'f-photo'(el) {
        const file = el.files[0];
        const box = document.querySelector('#food-form').elements.text;
        if (file) estimate(box.value.trim(), file);
      },
      'f-label': (el) => el.files[0] && readLabel(el.files[0]),
    },
    inputs: {
      'product-form': total,
      'food-edit'(form, el) {
        if (el.name !== 'g') return;
        const g = dec(el.value);
        if (!(g > 0)) return;
        const r = N.rescale(ctx.sheet().base, g);
        for (const k of N.MACROS) form.elements[k].value = nf(r[k]);
      },
    },
    submits: {
      'food-form'(form) {
        const text = form.elements.text.value.trim();
        if (!text) return form.elements.text.focus();
        if (handoff.on() || ai.ready()) form.elements.text.value = '';
        estimate(text);
      },
      'code-form'(form) {
        const code = form.elements.code.value.replace(/\D/g, '');
        if (![8, 12, 13].includes(code.length) || !checksumOk(code)) {
          document.querySelector('[data-status]').textContent = 'Te cyfry nie tworzą poprawnego kodu. Sprawdź, czy są wszystkie.';
          return;
        }
        lookup(code.length === 12 ? `0${code}` : code);
      },
      'product-form'(form) {
        const x = readProduct(form);
        if (!x.name) return error(form, 'Wpisz nazwę.');
        if (!(x.g >= 1 && x.g <= 5000)) return error(form, 'Podaj ilość od 1 do 5000 g.');
        if (!Object.values(x.per100).every((n) => n >= 0 && n <= 1000)) return error(form, 'Uzupełnij kalorie, białko, tłuszcz i węglowodany na 100 g.');
        const s = ctx.sheet();
        ctx.closeSheet();
        ctx.commit(() => {
          let p = db().products.find((y) => y.id === s.id);
          if (!p) db().products.push((p = { id: store.newId(), count: 0, ...(s.code && { code: s.code }), pack: s.pack || null }));
          Object.assign(p, x);
          p.count = (p.count || 0) + 1;
          addFood(db(), day(), { id: store.newId(), name: x.name, g: x.g, ...N.portion(x.per100, x.g) }, nowTime(), s.code ? 'kod' : 'reczne', p.id);
        }, `Dodano: ${x.name}`);
      },
      'food-edit'(form) {
        const f = form.elements;
        const { id } = ctx.sheet();
        const e = cleanFood({ name: ctx.sheet().base.name, g: dec(f.g.value), kcal: dec(f.kcal.value), p: dec(f.p.value), f: dec(f.f.value), c: dec(f.c.value) }, id);
        if (!e) return error(form, 'Sprawdź liczby: ilość musi być większa od zera, a reszta nie może być pusta.');
        const keep = f.keep?.checked;
        ctx.closeSheet();
        ctx.commit(() => {
          const list = db().foods[day()];
          const i = list.findIndex((x) => x.id === id);
          list[i] = { ...list[i], ...e };
          delete list[i].rough;
          if (keep) {
            const per = N.toPer100(e);
            const p = { id: store.newId(), name: e.name, per100: { kcal: Math.round(per.kcal), p: Math.round(per.p * 10) / 10, f: Math.round(per.f * 10) / 10, c: Math.round(per.c * 10) / 10 }, g: e.g, pack: null, fav: true, count: 1 };
            db().products.push(p);
            list[i].pid = p.id;
          }
        });
      },
    },
  };
}
