// Ramka iPhone'a: to, co na telefonie robi część natywna, plus zbieranie uwag do wyglądu.
const $ = (s) => document.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const passa = () => app.contentWindow;

/* ---------- Ekran ---------- */
const fit = () => document.documentElement.style.setProperty('--k', Math.min(1, Math.max(0.55, (innerHeight - 48) / 924)));
addEventListener('resize', fit);
fit();
let dark = true;
/** Wygląd wybrany obok telefonu ma pierwszeństwo przed ustawieniem Windowsa. */
function theme() {
  const doc = app.contentDocument;
  doc.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  for (const sheet of doc.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (!rule.isDark && !rule.media?.mediaText.includes('prefers-color-scheme: dark')) continue;
      rule.isDark = true;
      rule.media.mediaText = dark ? 'all' : 'not all';
    }
  }
  $('#screen').classList.toggle('light', !dark);
  $('#theme').textContent = dark ? 'Jasny wygląd' : 'Ciemny wygląd';
}
function clock() {
  const now = new Date();
  document.querySelectorAll('[data-clock]').forEach((e) => (e.textContent = now.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })));
  $('[data-date]').textContent = now.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
}
const buzz = () => {
  const p = $('#phone');
  p.classList.remove('buzz');
  void p.offsetWidth;
  p.classList.add('buzz');
};

/* ---------- Powiadomienia ---------- */
let bannerTimer;
function alertBox(title, body) {
  const html = `<div class="alert"><b>${esc(title)}</b>${esc(body)}</div>`;
  if (!$('#lock').hidden) {
    $('#alerts').innerHTML = html + $('#alerts').innerHTML;
    return;
  }
  clearTimeout(bannerTimer);
  $('#banner').innerHTML = html;
  $('#banner').hidden = false;
  bannerTimer = setTimeout(() => ($('#banner').hidden = true), 6000);
}
let reminders = [];
function showPlan() {
  const next = reminders[0];
  $('#plan').textContent = next ? `Najbliższe powiadomienie: ${new Date(next.at).toLocaleString('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}, „${next.title}”. Zaplanowanych: ${reminders.length}.` : 'Nie ma zaplanowanych powiadomień.';
}

/* ---------- Trening na ekranie blokady, tak jak w apce ---------- */
const bell = new Audio('/telefon/dzwonek.wav');
let workout = null;
const tell = (m) => passa().passaNative?.(m);
const sendPressed = () => workout?.pressed.length && tell({ type: 'sets', id: workout.id, pressed: workout.pressed });

function applyWorkout(m) {
  const pressed = workout?.id === m.id ? workout.pressed : [];
  if (m.seen < pressed.length) return sendPressed();
  workout = { ...m, pressed };
  return draw();
}
function pressDone() {
  const done = workout.sets.shift();
  const now = Date.now();
  workout.pressed.push(now);
  const resting = workout.sets.length && done.rest;
  workout.restStart = resting ? now : null;
  workout.restEnd = resting ? now + done.rest * 1000 : null;
  draw();
  sendPressed();
}
function draw() {
  const box = $('#activity');
  box.hidden = !workout;
  if (!workout) return;
  const s = workout.sets[0];
  const left = workout.restEnd ? Math.max(0, Math.ceil((workout.restEnd - Date.now()) / 1000)) : 0;
  const label = !s ? 'Wszystkie serie zrobione' : left ? 'Przerwa, dalej' : 'Czas na serię';
  box.innerHTML = `<div><span><small>${label}</small><b>${esc(s?.exercise || workout.title)}</b><br>${s ? `Seria ${s.number} z ${s.count} · ${esc(s.goal)}` : 'Zapisz trening w Passie'}</span>${left ? `<strong>${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</strong>` : ''}</div>${s ? '<button data-done>Zrobione</button>' : ''}`;
}
setInterval(() => {
  clock();
  if (!workout?.restEnd) return;
  if (Date.now() >= workout.restEnd) {
    const s = workout.sets[0];
    workout.restEnd = null;
    if (workout.ring) bell.play().catch(() => {});
    buzz();
    if (s && !$('#lock').hidden) alertBox('Koniec przerwy', `${s.exercise}, seria ${s.number} z ${s.count}: ${s.goal}`);
  }
  if (!$('#lock').hidden) draw();
}, 250);

/* ---------- Wiadomości z Passy ---------- */
window.fromPassa = (m) => {
  if (m.type === 'vibrate') buzz();
  if (m.type === 'workout') applyWorkout(m);
  if (m.type === 'workoutEnd') {
    workout = null;
    draw();
  }
  if (m.type === 'workoutNews') sendPressed();
  if (m.type === 'reminders') {
    reminders = m.items;
    showPlan();
  }
  if (m.type === 'copy') navigator.clipboard.writeText(m.text).catch(() => {});
  if (m.type === 'paste') navigator.clipboard.readText().then((text) => tell({ type: 'paste', text })).catch(() => tell({ type: 'paste', text: '' }));
  if (m.type === 'health') {
    const day = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('sv');
    tell({ type: 'health', report: { steps: Object.fromEntries([6420, 9105, 4380, 11250, 7760].map((n, i) => [day(i), n])), sleep: {} } });
  }
  if (m.type === 'tests') alertBox('Funkcje telefonu', 'Ten ekran jest tylko w prawdziwej apce. Tutaj użyj przycisków obok telefonu.');
};

/* ---------- Uwagi ---------- */
let notes = [];
let picked = null;
const save = () => fetch('/telefon/uwagi', { method: 'POST', body: JSON.stringify(notes) });
function listNotes() {
  const open = notes.filter((n) => !n.done).length;
  $('#count').textContent = notes.length ? `(${open} do zrobienia)` : '';
  $('#notes').innerHTML = notes.length
    ? notes.map((n, i) => `<li class="${n.done ? 'done' : ''}"><b>${n.done ? 'Zrobione: ' : ''}${esc(n.text)}</b><button data-del="${i}">Usuń</button><small>${esc(n.screen)}: ${esc(n.what)}</small></li>`).join('')
    : '<li class="soft">Jeszcze nic. Kliknij „Zaznacz, co poprawić”, a potem miejsce na telefonie.</li>';
}
const doc = () => app.contentDocument;
function under(e) {
  const box = $('#pick').getBoundingClientRect();
  const k = box.width / 414;
  const el = doc().elementFromPoint((e.clientX - box.left) / k, (e.clientY - box.top) / k);
  return el?.closest('button, li, section, .hero, .year, header, form, label, h1, h2, p, dl, nav') || el;
}
function path(el) {
  const out = [];
  for (let e = el; e && e !== doc().body && out.length < 5; e = e.parentElement) {
    out.unshift(e.tagName.toLowerCase() + (e.id ? `#${e.id}` : e.className && typeof e.className === 'string' ? `.${e.className.trim().split(/\s+/).join('.')}` : '') + (e.dataset?.act ? `[${e.dataset.act}]` : ''));
  }
  return out.join(' > ');
}
function mark(on) {
  $('#pick').hidden = !on;
  $('#pick i').style.display = 'none';
  $('#mark').classList.toggle('on', on);
  $('#mark').textContent = on ? 'Kliknij miejsce na telefonie' : 'Zaznacz, co poprawić';
}
$('#pick').addEventListener('mousemove', (e) => {
  const r = under(e)?.getBoundingClientRect();
  if (r) Object.assign($('#pick i').style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
});
$('#pick').addEventListener('click', (e) => {
  const el = under(e);
  if (!el) return;
  const text = (el.innerText || el.getAttribute('aria-label') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 70);
  const sheet = doc().querySelector('#sheet[open] h2, #player[open] h2');
  picked = { screen: [doc().querySelector('h1')?.textContent, sheet?.textContent].filter(Boolean).join(', '), what: text, path: path(el) };
  mark(false);
  $('#what').textContent = `Zaznaczone: ${text}`;
  $('#note').hidden = false;
  $('#note textarea').focus();
});
$('#pick').addEventListener('wheel', (e) => {
  (doc().querySelector('#sheet[open] .sheet-body, #player[open]') || doc().scrollingElement).scrollBy(0, e.deltaY);
});
$('#note').addEventListener('submit', (e) => {
  e.preventDefault();
  const box = $('#note textarea');
  if (!box.value.trim()) return;
  notes.push({ ...picked, text: box.value.trim(), at: new Date().toISOString() });
  box.value = '';
  $('#note').hidden = true;
  save();
  listNotes();
});

/* ---------- Przyciski ---------- */
const lock = (on) => {
  $('#lock').hidden = !on;
  if (on) {
    $('#banner').hidden = true;
    draw();
  } else {
    $('#alerts').innerHTML = '';
    sendPressed();
  }
};
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.id === 'mark') mark($('#pick').hidden);
  if (t.id === 'note-cancel') $('#note').hidden = true;
  if (t.id === 'do-lock') lock($('#lock').hidden);
  if (t.id === 'unlock') lock(false);
  if (t.id === 'do-nudge') reminders.length ? alertBox(reminders[0].title, reminders[0].body) : alertBox('Passa', 'Nie ma teraz czego popędzać.');
  if (t.id === 'reload') app.contentWindow.location.reload();
  if (t.id === 'theme') {
    dark = !dark;
    theme();
  }
  if (t.dataset.done !== undefined) pressDone();
  if (t.dataset.del) {
    notes.splice(Number(t.dataset.del), 1);
    save();
    listNotes();
  }
  if (!t.closest('#lock')) $('#do-lock').textContent = $('#lock').hidden ? 'Zablokuj ekran' : 'Odblokuj ekran';
});

// Po każdej poprawce w plikach telefon odświeża się sam, a lista uwag pokazuje, co zrobione.
let seen = 0;
async function watch() {
  try {
    const { app: now } = await fetch('/telefon/zmiany').then((r) => r.json());
    if (seen && now !== seen) app.contentWindow.location.reload();
    seen = now;
    if ($('#note').hidden) {
      const fresh = await fetch('/telefon/uwagi').then((r) => r.json());
      if (JSON.stringify(fresh) !== JSON.stringify(notes)) {
        notes = fresh;
        listNotes();
      }
    }
  } catch { /* podgląd na chwilę wyłączony */ }
  setTimeout(watch, 1500);
}
app.addEventListener('load', theme);
clock();
showPlan();
listNotes();
app.src = '/?telefon';
watch();
