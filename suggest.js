// Foods that help with the nutrients you're low on.
import { nutrients, getFood } from './foods.js';
import { recentFoods, settings, setSetting } from './store.js';
import { esc, fmt, round, kcal, total, nutritionOf, refreshed, nameHtml, amountText } from './nutrition.js';
import { mealForNow } from './dates.js';
import { push, make, guard, openAmount } from './sheet.js';

// Everyday foods with a realistic serving: [USDA id, name, grams, kind].
// Chosen by hand, because ranking the whole list would put dried herbs and fortified cereal first.
const POOL = [
  // Beans and soy
  [172421, 'Lentils, cooked', 200], [173757, 'Chickpeas, cooked', 160], [173735, 'Black beans, cooked', 170],
  [175194, 'Kidney beans, cooked', 170], [175203, 'White beans, cooked', 170], [173753, 'Fava beans, cooked', 170],
  [172429, 'Split peas, cooked', 190], [174289, 'Hummus', 60], [2707408, 'Falafel', 85],
  [2707436, 'Edamame, cooked', 120, 'soy'], [172475, 'Tofu, firm (set with calcium)', 125, 'soy'], [172467, 'Tempeh, cooked', 100, 'soy'], [172443, 'Natto', 50, 'soy'],
  // Vegetables
  [168463, 'Spinach, cooked', 120], [168462, 'Spinach, raw', 60], [169238, 'Kale, cooked', 100], [170401, 'Swiss chard, cooked', 120],
  [170407, 'Collard greens, cooked', 120], [170466, 'Turnip greens, cooked', 120], [170376, 'Beet greens, cooked', 120],
  [169202, 'Amaranth leaves, cooked', 120], [168420, 'Molokhia (jute leaves), cooked', 90], [170391, 'Bok choy, cooked', 150],
  [169967, 'Broccoli, cooked', 150], [169971, 'Brussels sprouts, cooked', 130], [170397, 'Cauliflower, cooked', 125],
  [169261, 'Okra, cooked', 120], [170393, 'Carrot, raw', 80], [168449, 'Pumpkin, cooked', 200], [169296, 'Butternut squash, baked', 150],
  [168483, 'Sweet potato, baked', 150], [170093, 'Potato, baked with skin', 200], [170457, 'Tomatoes, raw', 150],
  [170108, 'Red pepper, raw', 120], [170017, 'Green peas, cooked', 120], [168390, 'Asparagus, cooked', 120],
  [168386, 'Artichoke, cooked', 120], [169252, 'Mushrooms, cooked', 100], [169377, 'Portobello mushrooms exposed to UV light, grilled', 100],
  [170416, 'Parsley, fresh (as in tabbouleh)', 30], [2710077, 'Kimchi', 75], [170496, 'Wakame seaweed', 20],
  // Fruit
  [171705, 'Avocado', 100], [173944, 'Banana', 120], [169097, 'Orange', 140], [168153, 'Kiwi', 140], [167762, 'Strawberries', 150],
  [169910, 'Mango', 165], [169926, 'Papaya', 150], [173044, 'Guava', 110], [168191, 'Medjool dates', 48], [173941, 'Dried apricots', 40],
  [174665, 'Dried figs', 40], [2709211, 'Prunes', 40], [167755, 'Raspberries', 125], [173946, 'Blackberries', 145],
  [169134, 'Pomegranate seeds', 90], [2709558, 'Plantain, cooked', 150],
  // Grains
  [168917, 'Quinoa, cooked', 185], [170287, 'Bulgur, cooked', 180], [171675, 'Oatmeal, cooked', 235], [169704, 'Brown rice, cooked', 195],
  [168918, 'Teff, cooked', 200], [168871, 'Millet, cooked', 175], [170285, 'Barley, cooked', 160], [170686, 'Buckwheat, cooked', 170],
  [172688, 'Whole-wheat bread', 64], [168910, 'Whole-wheat pasta, cooked', 160], [168892, 'Wheat germ', 15],
  // Nuts and seeds
  [170567, 'Almonds', 30, 'nuts'], [170187, 'Walnuts', 30, 'nuts'], [170162, 'Cashews', 30, 'nuts'], [170184, 'Pistachios', 30, 'nuts'],
  [172430, 'Peanuts', 30, 'nuts'], [170581, 'Hazelnuts', 30, 'nuts'], [170569, 'Brazil nut (just one)', 5, 'nuts'],
  [170562, 'Sunflower seeds', 30], [170556, 'Pumpkin seeds', 30], [170150, 'Sesame seeds', 15], [168604, 'Tahini', 30],
  [170554, 'Chia seeds', 20], [169414, 'Flaxseed', 15], [170148, 'Hemp seeds', 30], [170273, 'Dark chocolate, 70% or more', 25],
  // Fish and seafood
  [175168, 'Salmon, cooked', 120, 'fish'], [175139, 'Sardines, canned', 90, 'fish'], [175120, 'Mackerel, cooked', 100, 'fish'],
  [173709, 'Tuna, canned in water', 100, 'fish'], [173718, 'Rainbow trout, cooked', 120, 'fish'], [171956, 'Cod, cooked', 130, 'fish'],
  [175117, 'Herring, cooked', 100, 'fish'], [171971, 'Shrimp, cooked', 100, 'fish'], [174217, 'Mussels, cooked', 85, 'fish'],
  [171981, 'Oysters, canned', 60, 'fish'], [174205, 'Crab, cooked', 85, 'fish'],
  // Eggs and dairy
  [173424, 'Eggs, boiled', 100, 'eggs'], [171265, 'Whole milk', 250, 'dairy'], [170872, 'Low-fat milk', 250, 'dairy'],
  [171284, 'Plain yogurt', 200, 'dairy'], [170894, 'Greek yogurt', 170, 'dairy'], [2705394, 'Kefir', 250, 'dairy'],
  [173414, 'Cheddar', 30, 'dairy'], [173420, 'Feta', 40, 'dairy'], [171251, 'Swiss cheese', 30, 'dairy'],
  [170848, 'Parmesan', 20, 'dairy'], [172182, 'Cottage cheese', 150, 'dairy'], [171248, 'Ricotta', 100, 'dairy'],
  // Meat
  [168635, 'Beef sirloin, cooked', 100, 'meat'], [174031, 'Lean beef mince, cooked', 100, 'meat'], [174314, 'Lamb leg, cooked', 100, 'meat'],
  [175304, 'Goat, cooked', 100, 'meat'], [171477, 'Chicken breast, cooked', 120, 'meat'], [172388, 'Chicken thigh, cooked', 100, 'meat'],
  [171496, 'Turkey breast, cooked', 120, 'meat'],
];
// Similar foods, so a list of ideas doesn't fill up with one sort.
const SIMILAR = new Map([
  ...[168463, 168462, 169238, 170401, 170407, 170466, 170376, 169202, 168420, 170391, 170416].map((id) => [id, 'greens']),
  ...[172421, 173757, 173735, 175194, 175203, 173753, 172429, 174289, 2707408].map((id) => [id, 'beans']),
]);
const KINDS = [['meat', 'Meat'], ['fish', 'Fish and seafood'], ['dairy', 'Dairy'], ['eggs', 'Eggs'], ['nuts', 'Nuts'], ['soy', 'Soy']];

let ready;
function pool() {
  ready ??= POOL.map(([id, name, grams, kind]) => {
    const food = getFood(id);
    return food && { foodId: food.id, name: food.name, title: name, kind, sort: kind ?? SIMILAR.get(id) ?? id, qty: grams, unit: 'g', unitGrams: 1, grams, ...nutritionOf(food) };
  }).filter(Boolean);
  return ready.filter((f) => !settings.avoid.includes(f.kind));
}
const amountOf = (f, key) => ((f.per100[key] ?? 0) * f.grams) / 100;

// Nutrients it makes sense to look for in food.
const EXTRA = ['protein', 'fiber', 'omega3'];
export const suggestable = (n) => n.key !== 'na' && (n.group === 'vitamin' || n.group === 'mineral' || EXTRA.includes(n.key));
export const plainName = (n) => (n.key === 'omega3' ? 'omega-3' : n.key === 'b9' ? 'folate' : /^(B\d|Vitamin)/.test(n.label) ? n.label.replace('Vitamin', 'vitamin').replace(/ \(.*/, '') : n.label.toLowerCase());

const avoidChoices = () => `<fieldset class="choices three"><legend>Leave out</legend><div>${KINDS.map(([k, label]) =>
  `<label><input type="checkbox" value="${k}" ${settings.avoid.includes(k) ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div></fieldset>`;

// A sheet whose list is rebuilt when the "Leave out" choices change.
function suggestionSheet(title, build) {
  const el = make('div', `<div class="suggestions"></div>${avoidChoices()}`, 'pad');
  const list = el.querySelector('.suggestions');
  let shown = [];
  const render = () => { shown = []; list.innerHTML = build((f) => shown.push(f) - 1); };
  el.querySelector('.choices').onchange = guard(async () => {
    await setSetting('avoid', [...el.querySelectorAll('.choices input:checked')].map((c) => c.value));
    render();
  });
  list.onclick = (ev) => {
    const b = ev.target.closest('[data-pick]');
    if (b) openAmount(shown[b.dataset.pick], { meal: mealForNow() });
  };
  render();
  push({ el, title });
  return render;
}

// ---------- Foods rich in one nutrient ----------
export function openRichIn(key) {
  const n = nutrients.find((x) => x.key === key);
  const goal = settings.targets[key]?.value;
  const row = (add, f, name, detail) => {
    const v = amountOf(f, key);
    return `<button type="button" class="row" data-pick="${add(f)}"><span class="main">${name}<span class="detail">${detail}</span></span>
      <span class="num${goal ? ' tracked short' : ''}">${fmt(v)} <small>${n.unit}</small>${goal ? `<span class="detail">${round((v / goal) * 100, 0)}% of target</span>` : ''}</span></button>`;
  };
  let mine = [];
  const render = suggestionSheet(`Rich in ${plainName(n)}`, (add) => {
    const best = pool().filter((f) => amountOf(f, key) > 0).sort((a, b) => amountOf(b, key) - amountOf(a, key)).slice(0, 15);
    return `<p class="note live">Tap a food to add it to your day.</p>
      ${mine.length ? `<p class="list-title">Best of what you’ve eaten lately</p><div class="group list">${mine.map((f) => row(add, f, nameHtml(f.name), `${esc(amountText(f))} · ${kcal(amountOf(f, 'kcal'))} kcal`)).join('')}</div>
        <p class="list-title">Other good sources, per serving</p>` : '<p class="list-title">Good sources, per serving</p>'}
      ${best.length ? `<div class="group list">${best.map((f) => row(add, f, esc(f.title), `${f.grams} g · ${kcal(amountOf(f, 'kcal'))} kcal`)).join('')}</div>`
        : '<p class="empty-note">Nothing left to suggest with these choices.</p>'}`;
  });
  recentFoods(60).then((list) => {
    const floor = goal ? goal * 0.1 : 0;
    mine = list.map((e) => refreshed(e)).filter((f) => amountOf(f, key) > floor).sort((a, b) => amountOf(b, key) - amountOf(a, key)).slice(0, 3);
    if (mine.length) render();
  }).catch(() => {}); // the main list is still useful
}

// ---------- Foods that cover several gaps ----------
// What's still missing from the "at least" targets: [{n, left, share}], furthest from target first.
export function gapsIn(amounts) {
  return nutrients.filter((n) => suggestable(n) && settings.targets[n.key] && !settings.targets[n.key].limit)
    .map((n) => { const goal = settings.targets[n.key].value, have = amounts(n.key); return { n, left: goal - have, share: have / goal }; })
    .filter((g) => g.share < 0.95).sort((a, b) => a.share - b.share);
}

function mixFor(gaps, room) {
  const left = new Map(gaps.map((g) => [g.n.key, g.left]));
  let foods = pool();
  const chosen = [];
  while (chosen.length < 8 && foods.length) {
    const scored = foods.map((f) => {
      let s = 0;
      for (const g of gaps) s += Math.min(amountOf(f, g.n.key), left.get(g.n.key)) / g.left;
      // Prefer foods that do it with fewer calories, more so when few are left.
      return [s / (1 + amountOf(f, 'kcal') / Math.max(200, room)), f];
    }).sort((a, b) => b[0] - a[0]);
    const [s, f] = scored[0];
    if (s < 0.05) break;
    chosen.push(f);
    const same = chosen.filter((x) => x.sort === f.sort).length;
    foods = foods.filter((x) => x !== f && !(same >= 2 && x.sort === f.sort));
    // Count what it adds, so the next pick covers something different.
    for (const g of gaps) left.set(g.n.key, Math.max(0, left.get(g.n.key) - amountOf(f, g.n.key)));
  }
  return chosen;
}

export function openGapFoods(entries) {
  const gaps = gapsIn((key) => total(entries, key).sum);
  if (!gaps.length) {
    push({ el: make('div', '<p class="empty-note">You’ve reached every vitamin, mineral, protein, fibre and omega-3 target you set. Nothing to fill.</p>', 'pad'), title: 'Fill the gaps' });
    return;
  }
  const goal = settings.targets.kcal?.value;
  const room = goal ? goal - total(entries, 'kcal').sum : 1000;
  suggestionSheet('Fill the gaps', (add) => {
    const mix = mixFor(gaps, room);
    return `<p class="note live">Furthest from target: ${gaps.slice(0, 5).map((g) => `${plainName(g.n)} (${round(g.share * 100, 0)}%)`).join(', ')}${gaps.length > 5 ? `, and ${gaps.length - 5} more` : ''}.</p>
      ${mix.length ? `<p class="list-title">Each covers a share of what’s left</p><div class="group list">${mix.map((f) => {
        const covers = gaps.map((g) => [g.n, Math.min(1, amountOf(f, g.n.key) / g.left), 1 - g.share]).filter((c) => c[1] >= 0.1).sort((a, b) => b[1] * b[2] - a[1] * a[2]);
        return `<button type="button" class="row" data-pick="${add(f)}"><span class="main">${esc(f.title)}<span class="detail">${f.grams} g · ${kcal(amountOf(f, 'kcal'))} kcal</span>
          <span class="covers">${covers.slice(0, 4).map(([n, s]) => `${plainName(n)} ${round(s * 100, 0)}%`).join(' · ')}${covers.length > 4 ? ` · ${covers.length - 4} more` : ''}</span></span></button>`;
      }).join('')}</div>` : '<p class="empty-note">Nothing left to suggest with these choices.</p>'}`;
  });
}
