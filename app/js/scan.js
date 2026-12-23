// Aparat + czytnik kodów. Obraz jest analizowany w telefonie i nigdzie nie wychodzi.
import { checksumOk, decodeImage } from './barcode.js';

/** Zwraca funkcję zatrzymującą aparat. */
export async function scan(video, onCode) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  let on = true;
  const stop = () => {
    on = false;
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  video.srcObject = stream;
  await video.play().catch(() => {});

  let native = null;
  try {
    if ('BarcodeDetector' in window) native = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
  } catch { /* brak obsługi tych kodów – zostaje nasz czytnik */ }
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true });

  async function look() {
    if (!on) return;
    if (video.videoWidth) {
      let code = null;
      if (native) code = (await native.detect(video).catch(() => []))[0]?.rawValue;
      if (!code) {
        // Środek kadru w pełnej ostrości; to w nim jest ramka na kod.
        const w = Math.round(video.videoWidth * 0.8);
        const h = Math.round(video.videoHeight * 0.5);
        const k = Math.min(1, 1100 / w);
        canvas.width = Math.round(w * k);
        canvas.height = Math.round(h * k);
        g.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
        code = fromPixels(g.getImageData(0, 0, canvas.width, canvas.height));
      }
      if (on && code && checksumOk(code)) {
        stop();
        onCode(code);
        return;
      }
    }
    setTimeout(look, 110);
  }
  look();
  return stop;
}

export function fromPixels({ data, width, height }) {
  const lum = new Uint8Array(width * height);
  for (let i = 0; i < lum.length; i++) lum[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  return decodeImage(lum, width, height);
}
