// Trener przez zwykłą aplikację (Gemini, ChatGPT, Claude) zamiast API: Passa kopiuje pytanie,
// a z wklejonej odpowiedzi odczytuje tekst i zmiany. Bez klucza i bez limitów API.
import * as phone from './native.js';
import { esc } from './ui.js';

export const APPS = {
  gemini: { name: 'Gemini', url: 'https://gemini.google.com/app' },
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  claude: { name: 'Claude', url: 'https://claude.ai/new' },
};
const MARK = '[pytanie z Passy]';

/** Zwięzły opis kształtu odpowiedzi, wyprowadzony z tego samego schematu, którego używa API. */
export function shape(s) {
  if (s.type === 'ARRAY') return `[${shape(s.items)}]`;
  if (s.type === 'OBJECT') {
    return `{ ${Object.entries(s.properties).map(([k, v]) => `"${k}"${s.required?.includes(k) ? '' : '?'}: ${shape(v)}`).join(', ')} }`;
  }
  const kind = s.enum ? s.enum.map((x) => `"${x}"`).join('|') : { STRING: 'tekst', NUMBER: 'liczba', INTEGER: 'liczba całkowita', BOOLEAN: 'true|false' }[s.type];
  return s.description && !s.enum ? `${kind} (${s.description})` : kind;
}

export function question({ system, text, schema, talk }) {
  return `${MARK}
${system}

FORMAT ODPOWIEDZI
${talk ? 'Najpierw odpowiedz normalnie, po polsku. Na samym końcu dodaj' : 'Odpowiedz tylko jednym blokiem kodu:'} ${talk ? 'jeden blok kodu ' : ''}\`\`\`json z obiektem w tym kształcie (pola ze znakiem ? pomijaj, gdy niepotrzebne):
${shape(schema)}
${talk ? 'Gdy nic nie zmieniasz, daj {"actions": []}. O zmianach pisz w odpowiedzi tylko wtedy, gdy są w tym bloku.' : 'Bez komentarzy w środku bloku.'}

${text}`;
}

/** Fragmenty { … } z domkniętymi nawiasami, od końca tekstu. */
function objects(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    let depth = 0;
    let quoted = false;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (quoted) {
        if (c === '\\') j++;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        out.push([i, j + 1]);
        i = j;
        break;
      }
    }
  }
  return out.reverse();
}
const tidy = (s) => s.replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/\u00a0/g, ' ').replace(/,\s*([}\]])/g, '$1');

/** Wynik: { error } albo { data, reply }; data = null, gdy w odpowiedzi nie ma bloku ze zmianami. */
export function readAnswer(raw, key) {
  const text = String(raw || '').trim();
  if (!text) return { error: 'Schowek jest pusty. Skopiuj odpowiedź i spróbuj jeszcze raz.' };
  if (text.includes(MARK)) return { error: 'To jest skopiowane pytanie, a nie odpowiedź. Skopiuj odpowiedź i wróć.' };
  for (const source of [text, tidy(text)]) {
    for (const [a, b] of objects(source)) {
      let data;
      try {
        data = JSON.parse(tidy(source.slice(a, b)));
      } catch {
        continue;
      }
      if (!(key in data)) continue;
      const reply = `${source.slice(0, a)}\n${source.slice(b)}`.replace(/```\w*/g, '').replace(/^\s*json\s*$/gim, '').replace(/\*\*/g, '').replace(/\n{3,}/g, '\n\n').trim();
      return { data, reply };
    }
  }
  return { data: null, reply: text.replace(/\*\*/g, '') };
}

async function copy(text) {
  if (phone.can('clipboard')) {
    phone.copyText(text);
    return true;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* starsza droga niżej */ }
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position:fixed;opacity:0';
  (document.querySelector('dialog[open]') || document.body).append(box);
  box.select();
  const ok = document.execCommand('copy');
  box.remove();
  return ok;
}

export function handoffFeature(ctx) {
  const KEY = 'passa.czeka'; // pytanie czekające na odpowiedź; iPhone może w tym czasie zamknąć apkę
  const kinds = {};
  const app = () => APPS[ctx.store.db.settings.ai] || APPS.gemini;
  const waiting = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY));
    } catch {
      return null;
    }
  };

  function sheet() {
    const w = waiting();
    if (!w) return;
    const { name } = app();
    ctx.openSheet({ type: 'handoff' }, `Zapytaj ${name}`, `<ol class="steps">
        <li><b>Pytanie jest skopiowane.</b> Otwórz ${name}, wklej je${w.photo ? ' i <b>dodaj zdjęcie</b>' : ''}, wyślij.</li>
        <li><b>Skopiuj całą odpowiedź</b> ikoną pod nią i wróć tutaj.</li>
        <li>Stuknij <b>Wklej odpowiedź</b>. Resztę zrobi Passa.</li></ol>
      <button class="btn big" data-act="h-open">Otwórz ${name}</button>
      <button class="btn primary big" data-act="h-paste">Wklej odpowiedź</button>
      <form id="answer-form" class="composer"><textarea name="text" rows="2" placeholder="albo przytrzymaj i wklej tutaj" aria-label="Odpowiedź"></textarea><button class="round ink" type="submit" aria-label="Wczytaj odpowiedź">↑</button></form>
      <p class="error" data-error role="alert" hidden></p>
      <div class="actions"><button class="btn" data-act="h-copy">Skopiuj pytanie jeszcze raz</button><button class="btn" data-act="h-cancel">Anuluj</button></div>`);
  }
  const problem = (text) => {
    const box = document.querySelector('#sheet [data-error]');
    if (!box) return ctx.toast(text);
    box.textContent = text;
    box.hidden = false;
    return undefined;
  };

  function receive(raw) {
    const w = waiting();
    if (!w) return;
    const { error, data, reply } = readAnswer(raw, w.key);
    if (error) return problem(error);
    if (!data && !w.talk) return problem('W tej odpowiedzi nie ma danych dla Passy. Skopiuj całą odpowiedź albo poproś o blok json.');
    localStorage.removeItem(KEY);
    ctx.closeSheet();
    kinds[w.kind]?.(data, reply, w.meta || {});
  }

  return {
    /** Czy pytania idą do aplikacji, a nie do API. */
    on: () => ctx.store.db.settings.ai !== 'api',
    name: () => app().name,
    register: (kind, handle) => (kinds[kind] = handle),
    /** kind – kto odbierze odpowiedź, key – pole, po którym poznajemy blok z danymi, talk – czy ma być też zwykły tekst */
    async start({ kind, key, meta, system, text, schema, talk = false, photo = false }) {
      const full = question({ system, text, schema, talk });
      localStorage.setItem(KEY, JSON.stringify({ kind, key, meta, talk, photo, text: full }));
      const ok = await copy(full);
      sheet();
      if (!ok) problem('Nie udało się skopiować. Stuknij „Skopiuj pytanie jeszcze raz”.');
    },
    resume: () => waiting() && sheet(),
    fromPhone: ({ text }) => receive(text),
    /** Po powrocie do apki sama sięga do schowka, jeśli telefon na to pozwala. */
    onVisible: () => waiting() && phone.can('clipboard') && phone.askPaste(),
    actions: {
      'h-open': () => window.open(app().url, '_blank'),
      async 'h-copy'() {
        ctx.toast((await copy(waiting()?.text || '')) ? 'Pytanie skopiowane.' : 'Telefon nie pozwolił skopiować.');
      },
      async 'h-paste'() {
        if (phone.can('clipboard')) return phone.askPaste();
        try {
          receive(await navigator.clipboard.readText());
        } catch {
          problem('Przytrzymaj pole niżej i wybierz „Wklej”.');
          document.querySelector('#answer-form textarea')?.focus();
        }
      },
      'h-cancel'() {
        localStorage.removeItem(KEY);
        ctx.closeSheet();
      },
      'ai-choice': () => ctx.openSheet({ type: 'ai' }, 'Kto odpowiada', `<form id="ai-form"><div class="choices">${[
        ...Object.entries(APPS).map(([k, a]) => [k, `Aplikacja ${a.name}`, 'Kopiujesz pytanie i odpowiedź. Bez klucza i bez limitów API.']),
        ['api', 'API Gemini', 'Odpowiada samo, ale wymaga klucza i ma swoje limity.'],
      ].map(([k, n, d]) => `<label class="switch"><input type="radio" name="ai" value="${k}" ${(ctx.store.db.settings.ai || 'gemini') === k ? 'checked' : ''}><span>${esc(n)}<small>${d}</small></span></label>`).join('')}</div>
        <button class="btn primary" type="submit">Zapisz</button></form>`),
    },
    changes: {},
    inputs: {
      'answer-form'(form) {
        // Wklejony tekst od razu się wczytuje, bez dodatkowego stuknięcia.
        const { value } = form.elements.text;
        if (value.length > 40 && /[}\n]/.test(value)) receive(value);
      },
    },
    submits: {
      'answer-form': (form) => receive(form.elements.text.value),
      'ai-form'(form) {
        const ai = new FormData(form).get('ai');
        ctx.closeSheet();
        ctx.commit(() => (ctx.store.db.settings.ai = ai));
      },
    },
  };
}
