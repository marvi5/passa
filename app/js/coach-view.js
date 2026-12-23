// Zakładka Trener: rozmowa, która od razu zmienia plan, jedzenie, sen i dzień.
import * as ai from './ai.js';
import { ACTIONS_SCHEMA, COACH_SCHEMA, applyActions, coachPrompt, history } from './coach.js';
import { esc, header, icon, nowTime } from './ui.js';

const STARTERS = ['Dziś nocka z kolegami', 'Nie idę dziś na trening', 'Co jeszcze zjeść, żeby domknąć białko?', 'Oceń mój ostatni tydzień', 'Czy mój plan ma sens?'];

export function coachFeature(ctx) {
  const { store, handoff } = ctx;
  const db = () => store.db;
  let busy = false;
  let problem = null;
  let text = '';
  let files = [];

  const keyCard = () => `<div class="keycard"><h2>Połącz trenera z Gemini</h2>
    <p>Trener, zdjęcia posiłków i wpisy tekstem korzystają z Gemini od Google. Potrzebny jest Twój własny, darmowy klucz.</p>
    <ol><li>Otwórz <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> i zaloguj się.</li><li>Utwórz klucz API i skopiuj go.</li><li>Wklej go tutaj.</li></ol>
    ${keyForm()}
    <button class="btn" data-act="ai-choice">Wolę aplikację Gemini, bez klucza</button>
    <p class="note">Klucz zostaje w tym telefonie i nie trafia do kopii zapasowej. Zdjęcia, wpisy i dane, o które pytasz trenera, są wysyłane do Google. Google wymaga ukończonych 18 lat.</p></div>`;
  const keyForm = () => `<form id="key-form" class="composer"><input name="key" type="password" autocomplete="off" placeholder="Klucz API" aria-label="Klucz API Gemini"><button class="btn primary" type="submit">Połącz</button></form><p class="error" data-key-error role="alert" hidden></p>`;

  function screen() {
    const chat = db().chat;
    const clear = chat.length ? '<button class="link" data-act="c-clear">Wyczyść</button>' : '';
    if (!handoff.on() && !ai.ready()) return `${header('Trener', 'Widzi trening, jedzenie, sen i nawyki', '', '')}${keyCard()}`;
    const bubbles = chat.map((m) => `<li class="${m.role}"><p>${esc(m.text)}</p>${m.did?.length ? `<ul>${m.did.map((d) => `<li>${icon('check')}${esc(d)}</li>`).join('')}</ul>` : ''}${m.skipped ? '<small class="warn">Części zmian nie udało się wykonać.</small>' : ''}</li>`).join('');
    return `${header('Trener', 'Widzi trening, jedzenie, sen i nawyki', clear, '')}
      ${chat.length ? `<ul class="chat" aria-live="polite">${bubbles}${busy ? '<li class="model"><p class="busy">Myślę</p></li>' : ''}</ul>` : `<p class="lead">Napisz zwykłymi słowami, co się dzieje albo co zmienić. Trener od razu poprawi plan, cele i dzień.</p>
      <div class="chips starters">${STARTERS.map((s) => `<button data-act="c-start" data-text="${esc(s)}">${esc(s)}</button>`).join('')}</div>`}
      ${problem ? `<p class="error">${esc(problem)} <button class="link inline" data-act="c-retry">Spróbuj ponownie</button></p>` : ''}
      <p class="note">Odpowiada ${handoff.on() ? `aplikacja ${handoff.name()}` : 'API Gemini'}. <button class="link inline" data-act="ai-choice">Zmień</button></p>
      <form id="chat-form" class="composer chatbar">${handoff.on() ? '' : `<label class="round file" aria-label="Dodaj zdjęcie">${icon('aparat')}<input type="file" accept="image/*" multiple data-change="c-photo"></label>`}
        <div>${files.length ? `<small>Zdjęcia: ${files.length} <button type="button" class="link inline" data-act="c-photo-clear">Usuń</button></small>` : ''}<textarea name="text" rows="1" maxlength="2000" placeholder="Napisz do trenera" aria-label="Wiadomość" data-key="chat-text">${esc(text)}</textarea></div>
        <button class="round ink" type="submit" aria-label="Wyślij" ${busy ? 'disabled' : ''}>${icon('wyslij')}</button></form>`;
  }

  async function send(message, attached = []) {
    if (busy) return;
    busy = true;
    problem = null;
    text = '';
    files = [];
    if (message !== null) db().chat.push({ role: 'user', text: message || 'Zobacz zdjęcie.' });
    store.save();
    show();
    if (handoff.on()) {
      busy = false;
      show();
      const talk = history(db().chat).slice(-7).map((m) => `${m.role === 'user' ? 'JA' : 'TY'}: ${m.text}`).join('\n\n');
      return handoff.start({ kind: 'coach', key: 'actions', talk: true, system: coachPrompt(db(), ctx.today, nowTime()), text: `ROZMOWA\n${talk}`, schema: ACTIONS_SCHEMA });
    }
    try {
      const images = [];
      for (const f of attached.slice(0, 4)) images.push(await ai.photo(f));
      const messages = history(db().chat);
      if (images.length) messages[messages.length - 1].images = images;
      const r = await ai.ask({ system: coachPrompt(db(), ctx.today, nowTime()), messages, schema: COACH_SCHEMA });
      busy = false;
      answer(r.reply, r.actions);
    } catch (e) {
      busy = false;
      problem = e instanceof ai.AiError ? e.message : 'Coś poszło nie tak.';
      if (!(e instanceof ai.AiError)) console.error(e);
      show();
    }
  }

  /** Pokazuje odpowiedź i wprowadza zmiany, z możliwością cofnięcia. */
  function answer(text, actions) {
    const reply = typeof text === 'string' && text.trim() ? text.trim().slice(0, 4000) : 'Zrobione.';
    // Kopia „przed” zawiera już odpowiedź, więc cofnięcie wycofuje zmiany, a nie rozmowę.
    const said = { role: 'model', text: `${reply}\n\nZmiany cofnięte.` };
    db().chat.push(said);
    const before = store.snapshot();
    const { did, skipped } = applyActions(db(), actions, { today: ctx.today, clock: nowTime(), newId: store.newId });
    Object.assign(said, { text: reply, ...(did.length && { did }), ...(skipped && { skipped }) });
    ctx.commit(() => {});
    ctx.syncWorkout();
    show();
    if (did.length) ctx.toast('Trener wprowadził zmiany.', before, 12000);
  }
  handoff.register('coach', (data, reply) => {
    ctx.go('trener');
    answer(reply, data?.actions || []);
  });
  function show() {
    if (ctx.ui.tab !== 'trener') return;
    ctx.render();
    scrollTo(0, document.documentElement.scrollHeight);
  }

  return {
    screen,
    keyForm,
    /** Otwiera czat z gotowym tekstem; now = wyślij od razu. */
    open(message, now = false) {
      ctx.go('trener');
      if (!handoff.on() && !ai.ready()) {
        text = message;
        return;
      }
      if (now) return send(message);
      text = message;
      ctx.render();
      const box = document.querySelector('#chat-form textarea');
      box.focus();
      box.setSelectionRange(message.length, message.length);
    },
    entered: () => db().chat.length && scrollTo(0, document.documentElement.scrollHeight),
    actions: {
      'c-start': (el) => send(el.dataset.text),
      'c-retry': () => send(null),
      'c-clear': () => ctx.commit(() => (db().chat = []), 'Wyczyszczono rozmowę.'),
      'c-photo-clear'() {
        files = [];
        ctx.render();
      },
      'c-forget'() {
        ai.forget();
        ctx.closeSheet();
        ctx.render();
        ctx.toast('Klucz usunięty z telefonu.');
      },
    },
    changes: {
      'c-photo'(el) {
        text = document.querySelector('#chat-form').elements.text.value;
        files = [...files, ...el.files].slice(0, 4);
        ctx.render();
      },
    },
    inputs: {
      'chat-form': (form) => (text = form.elements.text.value),
    },
    submits: {
      'chat-form'(form) {
        const message = form.elements.text.value.trim();
        if (message || files.length) send(message, files);
      },
      async 'key-form'(form) {
        const key = form.elements.key.value.trim();
        const box = document.querySelector('[data-key-error]');
        box.hidden = true;
        if (!key) return form.elements.key.focus();
        const button = form.querySelector('button');
        button.disabled = true;
        button.textContent = 'Sprawdzam';
        try {
          await ai.connect(key);
          ctx.closeSheet();
          ctx.render();
          ctx.toast('Połączono z Gemini.');
        } catch (e) {
          button.disabled = false;
          button.textContent = 'Połącz';
          box.textContent = e instanceof ai.AiError ? e.message : 'Nie udało się sprawdzić klucza.';
          box.hidden = false;
        }
      },
    },
  };
}
