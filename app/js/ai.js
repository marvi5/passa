// Połączenie z Gemini. Klucz wpisuje się w ustawieniach; jest tylko w telefonie i nie trafia do kopii zapasowej.
// Chcesz innego dostawcę? Wystarczy podmienić funkcję ask() w tym pliku.
const KEY = 'passa.gemini';
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const PREFERRED = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

export class AiError extends Error {}

export function config() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}
export const ready = () => !!config()?.key;
export const forget = () => localStorage.removeItem(KEY);

async function call(url, key, body, ms = 60000) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  let res;
  try {
    res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: body && JSON.stringify(body),
      signal: stop.signal,
      referrerPolicy: 'no-referrer-when-downgrade',
    });
  } catch {
    throw new AiError(navigator.onLine === false ? 'Brak internetu.' : 'Gemini nie odpowiada. Spróbuj jeszcze raz.');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  const e = new AiError('');
  e.status = res.status;
  const reason = data?.error?.details?.find((x) => x.reason)?.reason;
  if (reason === 'API_KEY_INVALID' || res.status === 401) e.message = 'Klucz Gemini nie działa. Sprawdź go w ustawieniach.';
  else if (res.status === 403) e.message = 'Ten klucz nie ma dostępu do Gemini. Sprawdź jego ograniczenia w Google AI Studio.';
  else if (res.status === 429) e.message = 'Limit zapytań do Gemini się skończył. Spróbuj za chwilę albo jutro.';
  else if (res.status >= 500) e.message = 'Gemini ma chwilowy problem. Spróbuj jeszcze raz.';
  else e.message = `Gemini odrzuciło zapytanie (${res.status}).`;
  throw e;
}

/** Kolejność modeli do użycia: znane darmowe Flash, potem najnowsze z listy. */
export function pickModels(list) {
  const names = list.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace('models/', ''));
  const known = PREFERRED.filter((n) => names.includes(n));
  const other = names.filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n) && !known.includes(n)).sort().reverse();
  return [...known, ...other].slice(0, 3);
}

/** Sprawdza klucz i zapisuje go razem z listą modeli. */
export async function connect(key) {
  const data = await call(`${API}?pageSize=1000`, key, null, 20000);
  const models = pickModels(data.models || []);
  if (!models.length) throw new AiError('Ten klucz nie ma dostępu do modeli Gemini Flash.');
  localStorage.setItem(KEY, JSON.stringify({ key, models }));
  return models[0];
}

export function readAnswer(data) {
  const c = data?.candidates?.[0];
  const text = (c?.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join('');
  if (!text) throw new AiError('Gemini nie odpowiedziało na to pytanie. Spróbuj napisać inaczej.');
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError('Odpowiedź Gemini się urwała. Spróbuj jeszcze raz.');
  }
}

/** messages: [{ role: 'user'|'model', text, images?: [{ mimeType, data }] }] → obiekt zgodny ze schematem */
export async function ask({ system, messages, schema }) {
  const conf = config();
  if (!conf?.key) throw new AiError('Najpierw dodaj klucz Gemini w ustawieniach.');
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m) => ({
      role: m.role,
      parts: [...(m.images || []).map((inlineData) => ({ inlineData })), { text: m.text || 'Zobacz zdjęcie.' }],
    })),
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
  };
  let error;
  for (const model of conf.models) {
    try {
      return readAnswer(await call(`${API}/${model}:generateContent`, conf.key, body));
    } catch (e) {
      error = e;
      // Limit, przeciążenie albo wycofany model: próbujemy następnego z listy.
      if (![404, 429, 500, 503].includes(e.status)) throw e;
    }
  }
  throw error;
}

/** Zmniejsza zdjęcie przed wysłaniem; samo zdjęcie nigdzie się nie zapisuje. */
export async function photo(file, size = 1280) {
  let img;
  try {
    img = await createImageBitmap(file);
  } catch {
    throw new AiError('Nie udało się otworzyć tego zdjęcia.');
  }
  const k = Math.min(1, size / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * k);
  canvas.height = Math.round(img.height * k);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.82).split(',')[1] };
}
