// Czytnik kodów kreskowych EAN-13, EAN-8 i UPC-A. Safari na iPhonie nie ma wbudowanego.
// Wejście: jasność pikseli (Uint8 / Float), wyjście: cyfry albo null.

const L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map((s) => [...s].map(Number));
const G = L.map((p) => [...p].reverse());
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function checksumOk(code) {
  const d = [...code].map(Number);
  const check = d.pop();
  const s = d.reverse().reduce((a, n, i) => a + n * (i % 2 ? 1 : 3), 0);
  return (10 - (s % 10)) % 10 === check;
}

/** Szerokości pasków z dokładnością poniżej piksela; pierwszy pasek jest jasny. */
function runs(row, threshold) {
  const out = [];
  let dark = false;
  let start = 0;
  for (let x = 0; x < row.length; x++) {
    const t = threshold(x);
    if (row[x] < t === dark) continue;
    let edge = x;
    if (x > 0 && row[x] !== row[x - 1]) {
      const k = (t - row[x - 1]) / (row[x] - row[x - 1]);
      edge = x - 1 + Math.min(1, Math.max(0, k));
    }
    out.push(edge - start);
    start = edge;
    dark = !dark;
  }
  out.push(row.length - start);
  return out;
}

function digit(r, i, sets) {
  const total = r[i] + r[i + 1] + r[i + 2] + r[i + 3];
  let best = null;
  let err = 1.6;
  for (const [name, table] of sets) {
    for (let d = 0; d < 10; d++) {
      let e = 0;
      for (let k = 0; k < 4; k++) e += Math.abs((r[i + k] * 7) / total - table[d][k]);
      if (e < err) {
        err = e;
        best = { d, name };
      }
    }
  }
  return best;
}

function guard(r, i, n, mod) {
  for (let k = 0; k < n; k++) if (r[i + k] < mod * 0.35 || r[i + k] > mod * 1.9) return false;
  return true;
}

function decodeAt(r, i, half) {
  const count = 3 + half * 4 + 5 + half * 4 + 3;
  if (i + count > r.length) return null;
  let width = 0;
  for (let k = 0; k < count; k++) width += r[i + k];
  const mod = width / (half * 14 + 11);
  if (r[i - 1] < mod * 3 || !guard(r, i, 3, mod) || !guard(r, i + 3 + half * 4, 5, mod) || !guard(r, i + count - 3, 3, mod)) return null;
  let code = '';
  let parity = '';
  for (let k = 0; k < half; k++) {
    const x = digit(r, i + 3 + k * 4, half === 6 ? [['L', L], ['G', G]] : [['L', L]]);
    if (!x) return null;
    code += x.d;
    parity += x.name;
  }
  for (let k = 0; k < half; k++) {
    const x = digit(r, i + 8 + half * 4 + k * 4, [['L', L]]);
    if (!x) return null;
    code += x.d;
  }
  if (half === 6) {
    const first = PARITY.indexOf(parity);
    if (first < 0) return null;
    code = first + code;
  }
  return checksumOk(code) ? code : null;
}

function decodeRuns(r) {
  for (let i = 1; i < r.length; i += 2) {
    const code = decodeAt(r, i, 6) || decodeAt(r, i, 4);
    if (code) return code;
  }
  return null;
}

/** Jedna linia obrazu; próbuje progu lokalnego i globalnego oraz obu kierunków. */
export function decodeRow(row) {
  const n = row.length;
  let min = 255;
  let max = 0;
  const acc = new Float64Array(n + 1);
  for (let x = 0; x < n; x++) {
    acc[x + 1] = acc[x] + row[x];
    if (row[x] < min) min = row[x];
    if (row[x] > max) max = row[x];
  }
  if (max - min < 25) return null;
  const half = Math.max(8, Math.round(n / 16));
  const local = (x) => {
    const a = Math.max(0, x - half);
    const b = Math.min(n, x + half + 1);
    return Math.min((acc[b] - acc[a]) / (b - a), max - (max - min) * 0.2) - (max - min) * 0.02;
  };
  for (const t of [local, () => (min + max) / 2]) {
    const r = runs(row, t);
    if (r.length < 45) continue;
    const back = r.length % 2 ? [...r].reverse() : [...r].reverse().concat(0);
    const code = decodeRuns(r) || decodeRuns(r.length % 2 ? back : [0, ...back]);
    if (code) return code;
  }
  return null;
}

/** Cały obraz: poziome i pionowe linie od środka; kod musi wyjść tak samo z dwóch linii. */
export function decodeImage(lum, w, h) {
  const seen = new Map();
  const vote = (row) => {
    const code = decodeRow(row);
    if (!code) return null;
    seen.set(code, (seen.get(code) || 0) + 1);
    return seen.get(code) >= 2 ? code : null;
  };
  const lines = (len, across, at) => {
    const row = new Float32Array(len);
    for (let k = 0; k < 24; k++) {
      const y = Math.round(across / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (across / 27));
      if (y < 1 || y >= across - 1) continue;
      for (let x = 0; x < len; x++) row[x] = (at(x, y - 1) + at(x, y) + at(x, y + 1)) / 3;
      const code = vote(row);
      if (code) return code;
    }
    return null;
  };
  return lines(w, h, (x, y) => lum[y * w + x]) || lines(h, w, (y, x) => lum[y * w + x]);
}

/** Wzór pasków dla podanego kodu – używany w testach. */
export function encode(code) {
  const bits = (p, dark) => p.map((n, i) => ((i % 2 === 0) === dark ? '1' : '0').repeat(n)).join('');
  const half = code.length === 13 ? 6 : 4;
  const body = code.slice(-half * 2);
  const parity = half === 6 ? PARITY[code[0]] : 'LLLL';
  const left = [...body.slice(0, half)].map((d, i) => bits((parity[i] === 'G' ? G : L)[d], false)).join('');
  const right = [...body.slice(half)].map((d) => bits(L[d], true)).join('');
  return `101${left}01010${right}101`;
}
