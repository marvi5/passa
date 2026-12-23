// Ekran blokady. Apka webowa nie ma tam własnego okienka, więc korzystamy z systemowego odtwarzacza:
// przerwa to cichy utwór o długości przerwy, tytuł mówi, co dalej, a „następny” znaczy „zrobione”.
const RATE = 8000;
let audio = null;
let url = null;
let handlers = null;
let until = 0;
let mode = null; // 'rest' | 'work'

/** Plik WAV: praktycznie cisza, a przy przerwie trzy krótkie sygnały i jeden długi na końcu. */
export function wav(seconds, beeps) {
  const n = Math.max(1, Math.round(seconds * RATE));
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const put = (at, s) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  put(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  put(36, 'data'); view.setUint32(40, n * 2, true);
  const tone = (t) => {
    if (!beeps) return 0;
    const back = seconds - t;
    if (back <= 0.45) return Math.sin(2 * Math.PI * 1175 * t) * Math.min(1, back * 12);
    const f = back % 1;
    return back < 3.5 && f > 0.45 && f < 0.57 ? Math.sin(2 * Math.PI * 784 * t) * 0.7 : 0;
  };
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.round(tone(i / RATE) * 14000) + (i % 2), true);
  return new Blob([view.buffer], { type: 'audio/wav' });
}

function cover(big, small) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#0a8055';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  const fit = (t, y, size, weight) => {
    do g.font = `${weight} ${size}px ui-rounded, -apple-system, system-ui, sans-serif`;
    while (g.measureText(t).width > 460 && (size -= 6) > 24);
    g.fillText(t, 256, y);
  };
  fit(big, 280, 150, 700);
  fit(small, 380, 60, 500);
  return c.toDataURL('image/png');
}

function describe({ title, sub, big, small }) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist: sub, album: 'Passa', artwork: [{ src: cover(big, small), sizes: '512x512', type: 'image/png' }] });
}

function setSource(blob, loop) {
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(blob);
  audio.src = url;
  audio.loop = loop;
}

/** Trzeba wywołać z kliknięcia, inaczej telefon nie pozwoli odtwarzać dźwięku. */
export function start(on) {
  handlers = on;
  if (audio) return;
  audio = new Audio();
  audio.addEventListener('ended', () => mode === 'rest' && handlers.restEnd());
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  if ('mediaSession' in navigator) {
    const set = (name, fn) => {
      try {
        navigator.mediaSession.setActionHandler(name, fn);
      } catch { /* starszy system bez tego przycisku */ }
    };
    set('nexttrack', () => handlers.next());
    set('previoustrack', () => handlers.back());
    set('pause', () => audio.pause());
    set('play', () => {
      // Przerwa liczy się dalej mimo pauzy, więc dźwięk dogania zegar.
      if (mode === 'rest' && Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, audio.duration - (until - Date.now()) / 1000);
      play();
    });
  }
}
// Szybka zmiana utworu przerywa poprzedni (AbortError) i to nie jest błąd.
const play = () => audio.play().catch((e) => e.name === 'NotAllowedError' && handlers?.blocked());

export function rest(untilMs, info) {
  if (!audio) return;
  mode = 'rest';
  until = untilMs;
  setSource(wav(Math.max(0.5, (untilMs - Date.now()) / 1000), true), false);
  describe(info);
  play();
}
export function work(info) {
  if (!audio) return;
  mode = 'work';
  setSource(wav(30, false), true);
  describe(info);
  play();
}
export function stop() {
  if (!audio) return;
  mode = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  audio = null;
  if (url) URL.revokeObjectURL(url);
  url = null;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
  }
}
export const active = () => !!audio;

/* Gdy odtwarzacz jest wyłączony (np. gra Spotify): sygnał miesza się z muzyką, a ekran nie gaśnie. */
let beeper = null;
export function prepareBeep() {
  if (navigator.audioSession) navigator.audioSession.type = 'ambient';
  beeper ||= new Audio(URL.createObjectURL(wav(0.45, true)));
}
export const beep = () => beeper?.play().catch(() => {});

let wake = null;
export async function keepAwake(on) {
  if (!on) {
    await wake?.release().catch(() => {});
    wake = null;
  } else if ((!wake || wake.released) && 'wakeLock' in navigator && !document.hidden) {
    wake = await navigator.wakeLock.request('screen').catch(() => null);
  }
}
