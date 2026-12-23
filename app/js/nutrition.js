// Czysta logika jedzenia: sumy, porcje i dzienne cele.

export const MACROS = ['kcal', 'p', 'f', 'c'];
const r1 = (n) => Math.round(n * 10) / 10;

export const sum = (entries) =>
  entries.reduce((a, e) => ({ kcal: a.kcal + e.kcal, p: a.p + e.p, f: a.f + e.f, c: a.c + e.c }), { kcal: 0, p: 0, f: 0, c: 0 });

export const portion = (per100, g) => ({
  kcal: Math.round((per100.kcal * g) / 100), p: r1((per100.p * g) / 100), f: r1((per100.f * g) / 100), c: r1((per100.c * g) / 100),
});
/** Przelicza wpis na inną gramaturę. */
export const rescale = (e, g) => ({ ...e, g, ...portion(toPer100(e), g) });
export const toPer100 = (e) => {
  const k = 100 / e.g;
  return { kcal: e.kcal * k, p: e.p * k, f: e.f * k, c: e.c * k };
};

const LIFE = { siedzacy: 1.3, ruch: 1.45, fizyczny: 1.6 };
const GOAL = { redukcja: -0.15, utrzymanie: 0, masa: 0.1 };

/** Podstawowa przemiana materii, wzór Mifflina-St Jeora. */
export const bmr = ({ sex, height, age }, weight) => 10 * weight + 6.25 * height - 5 * age + (sex === 'm' ? 5 : -161);
/** Dolna granica kalorii, poniżej której aplikacja nigdy nie ustawi celu. */
export const floorKcal = (profile, weight) =>
  profile ? Math.round(Math.max(bmr(profile, weight), profile.sex === 'm' ? 1500 : 1200)) : 1500;

/*
  Cel na dzień = utrzymanie dla trybu życia ± cel sylwetkowy + wysiłek tego dnia (trening, spacer).
  Własny cel (mode: 'own') jest stały i ma pierwszeństwo.
*/
export function targets({ profile, targets: own }, weight, burn = 0) {
  if (own?.mode === 'own') return { kcal: own.kcal, p: own.p, f: own.f, c: own.c, own: true };
  if (!profile || !weight) return null;
  const goal = profile.age < 18 && profile.goal === 'redukcja' ? 0 : GOAL[profile.goal];
  const kcal = Math.max(floorKcal(profile, weight), Math.round((bmr(profile, weight) * LIFE[profile.life] * (1 + goal) + burn) / 10) * 10);
  const p = Math.round(weight * (profile.goal === 'redukcja' ? 2 : 1.8));
  const f = Math.round(Math.max(weight * 0.9, (kcal * 0.25) / 9));
  const c = Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4));
  return { kcal, p, f, c, burn: Math.round(burn) };
}

export const left = (goal, eaten) => Object.fromEntries(MACROS.map((k) => [k, Math.round(goal[k] - eaten[k])]));

/** Znany produkt, który najlepiej domyka brakujące białko bez przekroczenia kalorii. */
export function bestFit(products, rest) {
  return products
    .map((x) => ({ x, ...portion(x.per100, x.g) }))
    .filter((o) => o.p >= 8 && o.kcal <= rest.kcal)
    .sort((a, b) => b.p / b.kcal - a.p / a.kcal)[0]?.x || null;
}

/** Produkt z Open Food Facts → nasz format; null, gdy brakuje wartości odżywczych. */
export function fromOff(product, code) {
  const n = product.nutriments || {};
  const num = (k) => (n[k] === undefined || n[k] === '' ? NaN : Number(n[k]));
  let kcal = num('energy-kcal_100g');
  if (Number.isNaN(kcal)) kcal = num('energy_100g') / 4.184;
  const per100 = { kcal: Math.round(kcal), p: num('proteins_100g'), f: num('fat_100g'), c: num('carbohydrates_100g') };
  if (Object.values(per100).some((v) => !Number.isFinite(v) || v < 0)) return null;
  const name = String(product.product_name_pl || product.product_name || '').trim();
  if (!name) return null;
  const brand = String(product.brands || '').split(',')[0].trim();
  const pack = Number(product.product_quantity) || Number(/^\s*([\d.]+)\s*(g|ml)\b/i.exec(product.quantity)?.[1]);
  const serving = Number(product.serving_quantity);
  const g = serving > 0 && serving <= 2000 ? serving : pack > 0 && pack <= 500 ? pack : 100;
  return {
    code, name: (brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} ${brand}` : name).slice(0, 80),
    per100, g: Math.round(g), pack: pack > 0 && pack <= 5000 ? Math.round(pack) : null,
  };
}
