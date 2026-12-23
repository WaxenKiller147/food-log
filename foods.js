// The built-in food list and its search.

export let nutrients = []; // [{key, label, unit, group}]
let foods = [];
const byId = new Map();

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (s) => fold(s).split(/[^\p{L}\p{N}%]+/u).filter(Boolean);
const singular = (w) =>
  w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y'
  : w.length > 4 && /(oes|ches|shes|sses|xes)$/.test(w) ? w.slice(0, -2)
  : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1)
  : w;

// Everyday names -> the words the USDA list uses.
const ALIASES = {
  aubergine: 'eggplant', courgette: 'zucchini', coriander: 'coriander|cilantro', prawn: 'shrimp',
  capsicum: 'peppers sweet', 'bell pepper': 'peppers sweet', yoghurt: 'yogurt', mince: 'ground',
  rocket: 'arugula', 'spring onion': 'onions spring', 'green onion': 'onions spring', maize: 'corn',
  porridge: 'oatmeal', pitta: 'pita', chilli: 'chili|peppers hot', beetroot: 'beets', swede: 'rutabaga',
  'bok choy': 'pak-choi', 'pak choi': 'pak-choi', 'pak choy': 'pak-choi', 'broad bean': 'fava',
  'ful medames': 'fava', ful: 'fava', bamia: 'okra', bamya: 'okra', molokhia: 'jute', mulukhiyah: 'jute',
  houmous: 'hummus', humus: 'hummus', chickpea: 'chickpeas|garbanzo', 'soya sauce': 'soy sauce',
  soya: 'soy|soybeans', 'icing sugar': 'sugars powdered', 'plain flour': 'flour all-purpose',
  wholemeal: 'whole-wheat|whole wheat', semolina: 'semolina', garri: 'cassava', yuca: 'cassava',
  'sweetcorn': 'corn sweet', 'sweet corn': 'corn sweet', gammon: 'ham', crisps: 'potato chips',
  'double cream': 'cream heavy', 'skimmed milk': 'milk nonfat|milk skim', 'semi skimmed milk': 'milk 2%',
  edamame: 'edamame', nori: 'laver', 'spring roll': 'egg roll', beancurd: 'tofu', 'bean curd': 'tofu',
};

export async function loadFoods() {
  const res = await fetch('data/foods.json');
  if (!res.ok) throw new Error(`Food list failed to load (${res.status})`);
  const data = await res.json();
  nutrients = data.nutrients.map(([key, label, unit, group]) => ({ key, label, unit, group }));
  foods = data.foods.map(([id, name, cat, uses, p, values]) => {
    const portions = [];
    for (let i = 0; i < p.length; i += 2) {
      // "3 oz" = 85 g becomes "oz" = 28.33 g, so any amount can be typed.
      const m = /^(\d*\.?\d+)\s+(\D.*)$/.exec(p[i]);
      const count = m ? Number(m[1]) : 1;
      portions.push(m && count > 0 ? { label: m[2], grams: +(p[i + 1] / count).toFixed(3) } : { label: p[i], grams: p[i + 1] });
    }
    const food = { id, name, category: data.categories[cat], uses, portions, values };
    food.words = words(name);
    food.stems = food.words.map(singular);
    food.known = values.reduce((n, v) => n + (v !== null), 0);
    // SHOUTED words are brand names; rank those below plain foods.
    food.branded = /\b[A-Z]{4,}\b/.test(name) || /fast foods|restaurant/i.test(food.category);
    byId.set(String(id), food);
    return food;
  });
}

// Your own foods and recipes, searched alongside the built-in list.
const own = new Map();
export function addOwn(record) {
  const w = words(record.name);
  own.set(record.id, { ...record, uses: 0, words: w, stems: w.map(singular), known: 0, values: [0] });
}
export const removeOwn = (id) => own.delete(id);
export const ownFoods = () => [...own.values()].sort((a, b) => a.name.localeCompare(b.name));

export const getFood = (id) => own.get(id) ?? byId.get(String(id));

// Nutrients per 100 g as {key: value}; unknown ones are left out.
export function per100(food) {
  if (food.per100) return food.per100;
  const out = {};
  nutrients.forEach((n, i) => { if (food.values[i] !== null) out[n.key] = food.values[i]; });
  return out;
}

function variants(query) {
  const q = words(query).map(singular).join(' ');
  const out = [q];
  for (const [from, to] of Object.entries(ALIASES)) {
    const f = words(from).map(singular).join(' ');
    if ((` ${q} `).includes(` ${f} `)) {
      for (const t of to.split('|')) out.push((` ${q} `).replace(` ${f} `, ` ${words(t).map(singular).join(' ')} `).trim());
    }
  }
  return [...new Set(out)].map((v) => v.split(' ').filter(Boolean)).filter((v) => v.length);
}

// Names like "Fish, salmon" or "Nuts, almonds" start with a kind of food, so the next word is the real name.
const KINDS = new Set(['fish', 'nut', 'seed', 'spice', 'cheese', 'crustacean', 'mollusk', 'cereal', 'game', 'seaweed', 'beverage', 'oil']);

function score(food, tokens) {
  const skip = KINDS.has(food.stems[0]) ? 1 : 0;
  let s = 0;
  for (const t of tokens) {
    let best = 0;
    for (let i = 0; i < food.stems.length; i++) {
      const exact = food.stems[i] === t || food.words[i] === t;
      if (!exact && !food.words[i].startsWith(t)) continue;
      // Whole words beat partial ones, and words early in the name matter most.
      best = Math.max(best, (exact ? 60 : 25) + Math.max(0, 40 - Math.max(0, i - skip) * 12));
      if (i === 0 && exact) break;
    }
    if (!best) return 0;
    s += best;
  }
  s /= tokens.length;
  s += Math.min(30, Math.log2(1 + food.uses) * 5);   // common ingredients first
  s -= Math.min(30, food.words.length * 2);          // plain names over long ones
  s += (food.known / food.values.length) * 10;       // fuller data first
  if (food.words.includes('raw') || food.words.includes('cooked')) s += 4;
  if (food.branded) s -= 25;
  return s;
}

export function search(query, limit = 40) {
  const options = variants(query);
  if (!options.length) return [];
  const hits = [];
  for (const food of foods) {
    let best = 0;
    for (const tokens of options) best = Math.max(best, score(food, tokens));
    if (best > 0) hits.push([best, food]);
  }
  for (const food of own.values()) {
    let best = 0;
    for (const tokens of options) best = Math.max(best, score(food, tokens));
    if (best > 0) hits.push([best + 50, food]); // yours first
  }
  hits.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length);
  // The two USDA lists share some names; show each once, with the fuller data.
  const byName = new Map();
  for (const [, food] of hits) {
    const key = food.kind ? food.id : fold(food.name);
    const seen = byName.get(key);
    if (!seen || food.known > seen.known) byName.set(key, food);
    if (byName.size > limit) break;
  }
  return [...byName.values()].slice(0, limit);
}
