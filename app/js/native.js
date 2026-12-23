// Łącznik z apką na iPhone'a. W przeglądarce nic nie robi.
const port = () => window.webkit?.messageHandlers?.passa;
export const isNative = () => !!port();
const send = (message) => port()?.postMessage(message);

export const ready = () => send({ type: 'ready' });
/** kind: 'tick' – lekkie stuknięcie, 'done' – zaliczone, 'alarm' – koniec przerwy */
export const vibrate = (kind) => send({ type: 'vibrate', kind });
/** Prosi o kroki i sen; odpowiedź przychodzi do funkcji z listen(). */
export const askHealth = () => send({ type: 'health' });
export function listen(handle) {
  window.passaNative = (message) => handle(message);
}
