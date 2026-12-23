// Łącznik z apką na iPhone'a. W przeglądarce nic nie robi.
const port = () => window.webkit?.messageHandlers?.passa;
export const isNative = () => !!port();
const send = (message) => port()?.postMessage(message);

export const ready = () => send({ type: 'ready' });
/** kind: 'tick' – lekkie stuknięcie, 'done' – zaliczone, 'alarm' – koniec przerwy */
export const vibrate = (kind) => send({ type: 'vibrate', kind });
/** Prosi o kroki i sen; odpowiedź przychodzi do funkcji z listen(). */
export const askHealth = () => send({ type: 'health' });
/** Trwający trening: okienko na ekranie blokady, dzwonek i serie do zrobienia. */
export const showWorkout = (state) => send({ type: 'workout', ...state });
export const endWorkout = () => send({ type: 'workoutEnd' });
/** Pyta o serie zaliczone przyciskiem z okienka. */
export const askNews = () => send({ type: 'workoutNews' });
export const setReminders = (items) => send({ type: 'reminders', items });
/** Funkcje, które ma wgrana wersja apki; starsze wersje ich nie zgłaszają. */
export const can = (what) => isNative() && !!window.passaCan?.includes(what);
/** Prosi o tekst ze schowka; odpowiedź przychodzi do listen(). */
export const copyText = (text) => send({ type: 'copy', text });
export const askPaste = () => send({ type: 'paste' });
export const openTests = () => send({ type: 'tests' });

export function listen(handle) {
  window.passaNative = (message) => handle(message);
}
