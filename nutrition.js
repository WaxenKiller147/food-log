// Sums, recipes, targets and how numbers and names are shown.
import { nutrients, getFood, per100 } from './foods.js';

export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
export const SUPPLEMENTS = 'Supplements'; // logged like a meal, so they count towards the totals
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- Numbers ----------
export const round = (v, dp) => v.toLocaleString(undefined, { maximumFractionDigits: dp });
export const fmt = (v) => round(v, v < 1 ? 2 : v < 10 ? 1 : 0);
export const kcal = (v) => round(v, 0);

const commaDecimal = (1.5).toLocaleString().includes(',');
// Reads what was typed. Blank gives undefined; anything that isn't a number gives NaN.
export function parse(text) {
  let s = text.trim();
  if (!s) return undefined;
  if (!commaDecimal && /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); // 1,200
  else s = s.replace(',', '.'); // 1,5
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

// ---------- Names and amounts ----------
// "Egg, whole, raw" -> "Egg" and "whole, raw"
export function splitName(name) {
  const i = name.indexOf(',');
  return i < 0 ? [name, ''] : [name.slice(0, i), name.slice(i + 1).trim()];
}
export const nameHtml = (name) => {
  const [a, b] = splitName(name);
  return esc(a) + (b ? `<span class="more">, ${esc(b)}</span>` : '');
};
export const amountText = (e) =>
  e.unit === 'g' ? `${round(e.qty, 1)} g`
  : `${round(e.qty, 2)}${/^\d/.test(e.unit) ? ' ×' : ''} ${e.unit}${/^(serving|dose)$/.test(e.unit) && e.qty !== 1 ? 's' : ''}${e.noWeight ? '' : ` (${round(e.grams, 0)} g)`}`;

// ---------- Foods and entries ----------
export function unitsFor(foodId) {
  const food = getFood(foodId);
  const units = (food?.portions ?? []).map((p) => ({ label: p.label, grams: p.grams }));
  if (!food?.noWeight) units.push({ label: 'g', grams: 1 });
  return units;
}

// Nutrition fields that every logged food carries.
export function nutritionOf(food) {
  const out = { per100: per100(food) };
  if (food.partial?.length) out.partial = food.partial;
  if (food.noWeight) out.noWeight = true;
  return out;
}

// An earlier entry, ready to log again with the food's current figures.
export function refreshed({ foodId, name, qty, unit, unitGrams, grams, per100: old, partial, noWeight }) {
  const food = getFood(foodId);
  if (!food) return { foodId, name, qty, unit, unitGrams, grams, per100: old, ...(partial && { partial }), ...(noWeight && { noWeight }) };
  const units = unitsFor(foodId);
  const u = units.find((x) => x.label === unit && x.grams === unitGrams) ?? units.find((x) => x.label === unit);
  // The unit is gone (for example a recipe that can no longer be weighed): use one serving.
  const use = u ?? units[0];
  const n = u ? qty : use.label === 'g' ? 100 : 1;
  return { foodId, name: food.name, qty: n, unit: use.label, unitGrams: use.grams, grams: n * use.grams, ...nutritionOf(food) };
}

// Adds up one nutrient. `unknown` counts foods with no figure, or only a partial one.
export function total(entries, key) {
  let sum = 0, unknown = 0, known = 0;
  for (const e of entries) {
    const v = e.per100[key];
    if (v !== undefined) { known++; sum += (v * e.grams) / 100; }
    if (v === undefined || e.partial?.includes(key)) unknown++;
  }
  return { sum, unknown, known };
}

// Works out a recipe's nutrition from its ingredients.
export function recipeNutrition({ items, servings, cookedGrams }) {
  const sums = {}, partial = [];
  for (const n of nutrients) {
    const t = total(items, n.key);
    if (!t.known) continue;
    sums[n.key] = t.sum;
    if (t.unknown) partial.push(n.key);
  }
  const weight = cookedGrams ?? (items.some((i) => i.noWeight) ? 0 : items.reduce((g, i) => g + i.grams, 0));
  const noWeight = !weight;
  const perServing = noWeight ? 100 : weight / servings;
  const scale = 100 / (perServing * servings);
  return {
    per100: Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, v * scale])),
    partial, noWeight, portions: [{ label: 'serving', grams: perServing }],
  };
}

// ---------- Targets ----------
// { [nutrient]: { value, limit } }. `limit` means stay under it; otherwise reach it.
export const usuallyLimit = new Set(['sugar', 'satfat', 'chol', 'caffeine', 'alcohol', 'na']);

// Targets that aren't nutrients.
export const HABITS = [
  { key: 'drink', label: 'Water to drink', unit: 'ml' },
  { key: 'steps', label: 'Steps', unit: '' },
];

// US food label Daily Values for adults, offered as a reference.
export const LABEL_VALUES = {
  fiber: 28, satfat: 20, chol: 300, va: 900, b1: 1.2, b2: 1.3, b3: 16, b5: 5, b6: 1.7, b9: 400, b12: 2.4,
  vc: 90, vd: 20, ve: 15, vk: 120, choline: 550, ca: 1300, cu: 0.9, fe: 18, mg: 420, mn: 2.3, p: 1250,
  k: 4700, se: 55, na: 2300, zn: 11,
};

export function summaryHtml(entries, targets = {}) {
  const parts = [['Protein', 'protein', 4], ['Carbs', 'carbs', 4], ['Fat', 'fat', 9]]
    .map(([label, key, perGram]) => { const t = total(entries, key); return { label, key, grams: t.sum, ...t, perGram }; });
  const eaten = total(entries, 'kcal').sum;
  const goal = targets.kcal?.value;
  const energy = parts.reduce((n, p) => n + p.grams * p.perGram, 0);
  const fill = goal ? Math.min(1, eaten / goal) : 1;
  const bar = energy
    ? parts.map((p) => p.grams ? `<i style="flex:${((p.grams * p.perGram) / energy) * fill} 0 0;background:var(--${p.key})"></i>` : '').join('')
      + (fill < 1 ? `<i style="flex:${1 - fill} 0 0;background:var(--line)"></i>` : '')
    : '<i style="flex:1;background:var(--line)"></i>';
  const left = goal && Math.round(goal) - Math.round(eaten);
  return `<p class="kcal">${kcal(eaten)}<small>${goal ? `of ${kcal(goal)} kcal` : 'kcal'}</small></p>
    ${goal ? `<p class="left${left < 0 ? ' over' : ''}">${left < 0 ? `${kcal(-left)} kcal over` : `${kcal(left)} kcal left`}</p>` : ''}
    <div class="split" aria-hidden="true">${bar}</div>
    <dl class="macros">${parts.map((p) => {
      const t = targets[p.key]?.value;
      return `<div style="--c:var(--${p.key})"><dt>${p.label}</dt><dd>${p.unknown && !p.known ? '?' : round(p.grams, p.grams < 10 ? 1 : 0) + (p.unknown ? '+' : '')}${t ? `<small> / ${round(t, 0)}</small>` : ''} g</dd></div>`;
    }).join('')}</dl>`;
}
