// Everything that opens over the day screen. Screens are stacked: going back
// returns to the one below exactly as it was left.
import { nutrients, getFood, search, addOwn, removeOwn, ownFoods } from './foods.js';
import { saveEntries, deleteEntries, recentFoods, daysBefore, saveFood, deleteFood, settings, setSetting } from './store.js';
import {
  MEALS, esc, round, fmt, kcal, parse, splitName, nameHtml, amountText, unitsFor, nutritionOf, refreshed,
  total, recipeNutrition, summaryHtml, usuallyLimit, LABEL_VALUES, SUPPLEMENTS, HABITS,
} from './nutrition.js';
import { openScanner } from './scan.js';

const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l5 5L19 7"/></svg>';
export const BARS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V5h3M18 5h3v3M21 16v3h-3M6 19H3v-3M7.5 9v6M10.5 9v6M13.5 9v6M16.5 9v6"/></svg>';
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/></svg>';

const dlg = document.getElementById('sheet');
const views = document.getElementById('views');
const backButton = document.getElementById('sheetBack');
const title = document.getElementById('sheetTitle');
let day; // supplied by app.js: { date(), entries(), refresh(), toast(), fail(), dayName() }
const stack = [];

export function initSheet(hooks) { day = hooks; }
export const sheetOpen = () => dlg.open;

// ---------- Moving between screens ----------
function heading() {
  const v = stack.at(-1);
  title.textContent = v.title;
  backButton.textContent = v.back ?? (stack.length > 1 ? 'Back' : 'Cancel');
}
export function push(view) {
  const below = stack.at(-1);
  if (below) { below.scroll = dlg.scrollTop; below.el.hidden = true; below.onHide?.(); }
  stack.push(view);
  views.append(view.el);
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  heading();
  view.focus?.(); // must happen inside the tap for the iPhone keyboard to open
}
function pop() {
  const gone = stack.pop();
  gone?.el.remove();
  gone?.onHide?.();
  const v = stack.at(-1);
  if (!v) return dlg.close();
  v.el.hidden = false;
  v.onShow?.();
  dlg.scrollTop = v.scroll ?? 0;
  heading();
}
function back() {
  const v = stack.at(-1);
  if (v?.changed?.() && !confirm('Leave without saving? Your changes will be lost.')) return;
  pop();
}
// Takes out a screen that another has replaced, so going back skips it.
function drop(view) {
  stack.splice(stack.indexOf(view), 1);
  view.el.remove();
  view.onHide?.();
  heading();
}
function clear() { const gone = stack.splice(0); views.replaceChildren(); gone.forEach((v) => v.onHide?.()); }
export function closeSheet() { clear(); if (dlg.open) dlg.close(); }
backButton.onclick = back;
dlg.oncancel = (e) => { e.preventDefault(); back(); };
// This event arrives late, so by now the sheet may already be open again.
dlg.onclose = () => { if (!dlg.open) clear(); };

export function make(tag, html, className = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.innerHTML = html;
  if (tag === 'form') { el.noValidate = true; el.autocomplete = 'off'; }
  return el;
}
export const guard = (fn) => async (...args) => { try { await fn(...args); } catch (err) { day.fail(err); } };
const recipeBelow = () => stack.find((v) => v.recipe);
const barcodeBelow = () => stack.find((v) => v.barcode)?.barcode; // a scanned barcode waiting for its food

// ---------- Search ----------
function foodCalories(f) {
  const serving = f.kind && f.portions[0];
  const k = nutritionOf(f).per100.kcal ?? 0;
  return serving ? `${kcal((k * serving.grams) / 100)} <small>kcal / serving</small>` : `${kcal(k)} <small>kcal</small>`;
}

export function openSearch(meal) {
  const forRecipe = recipeBelow(), forBarcode = barcodeBelow();
  const el = make('div', `<div class="search-row"><input type="search" placeholder="Search foods" aria-label="Search foods"
      autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
      ${forBarcode ? '' : `<button type="button" class="icon scan" aria-label="Scan a barcode">${BARS}</button>`}</div><div class="pad"></div>`);
  const input = el.querySelector('input');
  const out = el.querySelector('.pad');
  let recent = [], shown = [];
  const added = new Map(); // food id -> id of the entry added by its + button
  // Supplements have their own list, a recipe can't contain itself, and recipes don't have barcodes.
  const allowed = (f) => f.kind !== 'supplement' && !(forBarcode && f.kind === 'recipe') && !(forRecipe && f.id === forRecipe.recipe.id);

  // A row for something eaten before: tap to change the amount, + to log it straight away.
  const quickRow = (e) => {
    const i = shown.push(e) - 1;
    const on = added.has(String(e.foodId));
    return `<div class="row quick"><button type="button" class="open" data-i="${i}">
        <span class="main">${nameHtml(e.name)}<span class="detail">${esc(amountText(e))} · ${kcal(total([e], 'kcal').sum)} kcal</span></span></button>
      ${forRecipe || forBarcode ? '' : `<button type="button" class="icon${on ? ' on' : ''}" data-quick="${i}" aria-pressed="${on}" aria-label="Add ${esc(e.name)} to ${meal.toLowerCase()}">${on ? TICK : PLUS}</button>`}</div>`;
  };
  const foodRow = (f) => {
    const i = shown.push(f) - 1;
    return `<button type="button" class="row" data-i="${i}"><span class="main">${nameHtml(f.name)}${f.kind ? `<span class="detail">${f.kind === 'recipe' ? 'Your recipe' : 'Your food'}</span>` : ''}</span>
      <span class="num">${foodCalories(f)}</span></button>`;
  };
  const list = (name, rows) => rows.length ? `<p class="list-title">${name}</p><div class="group list">${rows.join('')}</div>` : '';
  const createButtons = (name) => `<div class="pair"><button type="button" class="soft" data-new="food">${name ? `Create “${esc(name)}”` : 'New food'}</button>
    ${forRecipe || forBarcode ? '' : `<button type="button" class="soft" data-new="recipe">${name ? 'Make it a recipe' : 'New recipe'}</button>`}</div>`;

  function render() {
    shown = [];
    const q = input.value.trim();
    if (q) {
      const hits = search(q).filter(allowed);
      out.innerHTML = (hits.length ? list('Calories per 100 g', hits.map(foodRow))
        : `<p class="empty-note">No foods match “${esc(q)}”. Try a more general name, or add it yourself.</p>`) + createButtons(q);
      return;
    }
    const favourites = settings.favourites.map((e) => refreshed(e)).filter((e) => allowed(getFood(e.foodId) ?? { id: e.foodId }));
    const starred = new Set(favourites.map((e) => String(e.foodId)));
    const others = recent.filter((e) => !starred.has(String(e.foodId)) && allowed(getFood(e.foodId) ?? { id: e.foodId })).map((e) => refreshed(e));
    const mine = ownFoods().filter(allowed);
    out.innerHTML = createButtons('') + list('Favourites', favourites.map(quickRow)) + list('Recent', others.map(quickRow))
      + list('My foods and recipes', mine.map(foodRow))
      + (favourites.length || others.length || mine.length ? '' : '<p class="empty-note">Type a food, like “lentils” or “chicken breast”. Foods you log will be listed here for next time.</p>');
  }

  const quickAdd = guard(async (button, e) => {
    const key = String(e.foodId);
    button.disabled = true;
    if (added.has(key)) { await deleteEntries([added.get(key)]); added.delete(key); }
    else {
      const entry = newEntry(e, meal);
      await saveEntries([entry]);
      added.set(key, entry.id);
    }
    view.back = 'Done';
    if (stack.at(-1) === view) { heading(); render(); out.querySelector(`[data-quick="${button.dataset.quick}"]`)?.focus(); }
    await day.refresh();
  });

  input.oninput = () => { dlg.scrollTop = 0; render(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
  el.querySelector('.scan')?.addEventListener('click', () => { input.blur(); openScan(meal); });
  out.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.new === 'food') openFoodEditor(null, input.value.trim(), meal);
    else if (b.dataset.new === 'recipe') openRecipe(null, input.value.trim(), meal);
    else if (b.dataset.quick) quickAdd(b, shown[b.dataset.quick]);
    else if (b.dataset.i) openAmount(shown[b.dataset.i], { meal });
  };

  const view = { el, title: forBarcode ? 'Match to a food' : forRecipe ? 'Add ingredient' : 'Add food', onShow: render, focus: () => input.focus() };
  render();
  push(view);
  recentFoods().then((r) => { recent = r; if (!input.value) render(); }).catch(day.fail);
}

const newEntry = (food, meal, offset = 0) => ({ ...food, id: crypto.randomUUID(), date: day.date(), meal, at: Date.now() + offset });

// ---------- Barcodes ----------
// A barcode is matched to a food once. After that, scanning it goes straight to the amount.
const matchBarcode = (code, foodId) => setSetting('barcodes', { ...settings.barcodes, [code]: foodId });

export function openScan(meal) {
  openScanner((code, scanner) => {
    const food = getFood(settings.barcodes[code]);
    if (food) openAmount(food, { meal, code }); else openNewBarcode(code, meal);
    drop(scanner);
  });
}

function openNewBarcode(code, meal) {
  // Shops print these themselves, with the price or weight in the number.
  const shopLabel = code.length === 13 && /^(2|02)/.test(code);
  const el = make('div', `<p class="note live">Barcode ${esc(code)} isn\u2019t saved yet. Set it up once, and next time scanning it goes straight to the amount.</p>
    ${shopLabel ? '<p class="note live">This looks like a label the shop printed itself. Those often include the price or weight, so your next pack may have a different number.</p>' : ''}
    <div class="group list">
      <button type="button" class="row" data-to="label"><span class="main"><span class="link">Type in its label</span><span class="detail">Exact calories, but labels rarely list many vitamins and minerals.</span></span></button>
      <button type="button" class="row" data-to="match"><span class="main"><span class="link">Match it to a food in the list</span><span class="detail">Best for plain foods like milk, oats or canned beans. Gives you the full vitamins and minerals.</span></span></button></div>`, 'pad');
  el.onclick = (ev) => {
    const to = ev.target.closest('[data-to]')?.dataset.to;
    if (to === 'label') openFoodEditor(null, '', meal);
    else if (to === 'match') openSearch(meal);
  };
  push({ el, title: 'New barcode', barcode: code });
}

// ---------- Amount ----------
// `from` is a food, or something with an amount already: a past entry or an ingredient.
// options.entry: the logged entry being edited. options.item: the ingredient being edited.
// options.code: the barcode that led here.
export function openAmount(from, { meal, entry, item, code } = {}) {
  const editing = entry ?? item;
  const recipeView = recipeBelow();
  const hasAmount = from.qty !== undefined;
  const foodId = hasAmount ? from.foodId : from.id;
  const food = getFood(foodId);
  const base = hasAmount
    ? { per100: from.per100, ...(from.partial && { partial: from.partial }), ...(from.noWeight && { noWeight: true }) }
    : nutritionOf(from);
  let units = unitsFor(foodId);
  // Keep to the way this food was measured when it was logged.
  if (hasAmount && food && Boolean(from.noWeight) !== Boolean(food.noWeight)) units = [];
  if (hasAmount && !food && from.noWeight) units = [];
  // Start with "1 medium" where there is one, rather than "1 cup, mashed".
  let unit = Math.max(0, units.findIndex((u) => /^medium\b/.test(u.label)));
  let qty = units[unit]?.label === 'g' ? 100 : 1;
  if (hasAmount) {
    unit = units.findIndex((u) => u.label === from.unit && u.grams === from.unitGrams);
    if (unit < 0) { units.unshift({ label: from.unit, grams: from.unitGrams }); unit = 0; }
    qty = from.qty;
  }
  if (entry) meal = entry.meal;
  const supplement = meal === SUPPLEMENTS;

  const [a, b] = splitName(from.name);
  const canEditFood = food?.kind && (!editing || supplement) && !(recipeView && food.kind === 'recipe');
  const el = make('form', `
    <div class="food-head"><h3>${esc(a)}${b ? `<span>${esc(b)}</span>` : ''}</h3>
      <button type="button" class="icon star" aria-label="Favourite" ${supplement ? 'hidden' : ''}>${STAR}</button></div>
    <div class="amount-row">
      <label>Amount<input name="qty" inputmode="decimal" enterkeyhint="done"></label>
      <label class="grow">Unit<select name="unit">${units.map((u, i) =>
        `<option value="${i}">${u.label === 'g' ? 'grams' : esc(u.label) + (base.noWeight ? '' : ` (${round(u.grams, 1)} g)`)}</option>`).join('')}</select></label>
    </div>
    <p class="note live" role="status"></p>
    ${recipeView || supplement ? '' : `<fieldset class="choices"><legend>Meal</legend><div>${MEALS.map((m) =>
      `<label><input type="radio" name="meal" value="${m}" ${m === meal ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div></fieldset>`}
    <div class="preview"></div>
    <button class="primary" type="submit"></button>
    ${canEditFood ? `<button class="text wide" type="button" data-edit>Edit this ${food.kind}</button>` : ''}
    ${code ? '<button class="text wide" type="button" data-rematch>Wrong food for this barcode?</button>' : ''}
    ${editing ? `<button class="danger" type="button" data-remove>${entry ? 'Remove from log' : 'Remove ingredient'}</button>` : ''}`, 'pad');
  const f = el.elements;
  f.unit.value = unit;
  f.qty.value = String(+qty.toFixed(3));
  const submit = el.querySelector('[type=submit]');
  const star = el.querySelector('.star');

  const read = () => {
    const n = parse(f.qty.value), u = units[f.unit.value];
    return { ok: n > 0 && n * u.grams <= 20000, qty: n, unit: u.label, unitGrams: u.grams, grams: n * u.grams };
  };
  const render = () => {
    const amount = read();
    submit.disabled = !amount.ok;
    submit.textContent = editing ? 'Save changes' : recipeView ? 'Add to recipe' : `Add to ${meal.toLowerCase()}`;
    el.querySelector('.live').textContent = !amount.ok ? (base.noWeight ? 'Enter an amount above 0, up to 200.' : 'Enter an amount above 0, up to 20 kg.')
      : amount.unit === 'g' || base.noWeight ? '' : `${round(amount.grams, 1)} g in total`;
    el.querySelector('.preview').innerHTML = supplement ? contents(amount.ok ? amount.qty : 0) : summaryHtml(amount.ok ? [{ ...base, grams: amount.grams }] : []);
  };
  // What a supplement adds, since its calories say little.
  const contents = (doses) => `<div class="group list">${nutrients.filter((n) => base.per100[n.key] > 0).map((n) =>
    `<div class="row"><span class="main">${n.label}</span><span class="num">${fmt(base.per100[n.key] * doses)} <small>${n.unit}</small></span></div>`).join('')}</div>`;
  const isStarred = () => settings.favourites.some((x) => String(x.foodId) === String(foodId));
  const renderStar = () => { star.setAttribute('aria-pressed', isStarred()); };

  star.onclick = guard(async () => {
    const rest = settings.favourites.filter((x) => String(x.foodId) !== String(foodId));
    if (!isStarred()) {
      const { ok, ...amount } = read();
      if (!ok) return;
      rest.push({ foodId, name: from.name, ...base, ...amount });
    }
    await setSetting('favourites', rest);
    renderStar();
  });
  f.qty.oninput = render;
  f.unit.onchange = () => { f.qty.value = units[f.unit.value].label === 'g' ? '100' : '1'; render(); };
  if (!recipeView && !supplement) el.querySelector('.choices').onchange = (e) => { meal = e.target.value; render(); };
  el.querySelector('[data-edit]')?.addEventListener('click', () =>
    food.kind === 'recipe' ? openRecipe(food, '', meal) : openFoodEditor(food, '', meal, supplement));
  el.querySelector('[data-rematch]')?.addEventListener('click', () => { openNewBarcode(code, meal); drop(view); });
  el.querySelector('[data-remove]')?.addEventListener('click', guard(async () => {
    if (item) { recipeView.setItems((items) => items.filter((x) => x !== item)); return pop(); }
    await deleteEntries([entry.id]);
    closeSheet();
    await day.refresh();
    day.toast('Removed', async () => { await saveEntries([entry]); await day.refresh(); });
  }));

  el.onsubmit = guard(async (ev) => {
    ev.preventDefault();
    const { ok, ...amount } = read();
    if (!ok || submit.disabled) return;
    const picked = { foodId, name: from.name, ...base, ...amount };
    if (!editing && barcodeBelow()) await matchBarcode(barcodeBelow(), foodId);
    if (recipeView) {
      recipeView.setItems((items) => item ? items.map((x) => (x === item ? picked : x)) : [...items, picked]);
      do pop(); while (stack.length && stack.at(-1) !== recipeView);
      return;
    }
    submit.disabled = true; // no double adds
    await saveEntries([entry ? { ...picked, id: entry.id, date: entry.date, at: entry.at, meal } : newEntry(picked, meal)]);
    // A favourite remembers the last amount used.
    if (!entry && isStarred()) await setSetting('favourites', settings.favourites.map((x) => (String(x.foodId) === String(foodId) ? picked : x)));
    closeSheet();
    await day.refresh();
    if (!entry) day.toast(`Added to ${meal.toLowerCase()}`);
    navigator.storage?.persist?.(); // ask the phone not to clear the log
  });

  render();
  renderStar();
  const view = { el, amount: true, title: editing ? 'Edit amount' : 'Amount', focus: editing ? null : () => { f.qty.focus(); f.qty.select(); } };
  push(view);
}

// ---------- Saving your own foods ----------
async function storeOwn(record, meal) {
  await saveFood(record);
  addOwn(record);
  if (record.kind === 'supplement') {
    closeSheet();
    await day.refresh();
    return day.toast('Saved');
  }
  if (barcodeBelow()) await matchBarcode(barcodeBelow(), record.id);
  pop(); // the editor
  if (stack.at(-1)?.amount) pop(); // it showed the old figures
  openAmount(getFood(record.id), { meal });
}
async function removeOwnFood(food) {
  if (!confirm(`Delete “${food.name}”? Days you already logged keep it.`)) return;
  await deleteFood(food.id);
  removeOwn(food.id);
  await setSetting('favourites', settings.favourites.filter((x) => x.foodId !== food.id));
  await setSetting('barcodes', Object.fromEntries(Object.entries(settings.barcodes).filter(([, id]) => id !== food.id)));
  if (food.kind === 'supplement') { closeSheet(); return day.refresh(); }
  pop();
  if (stack.at(-1)?.amount) pop();
}
const showError = (el, text, field) => {
  const p = el.querySelector('.error');
  p.textContent = text;
  p.hidden = !text;
  if (field) { const d = field.closest('details'); if (d) d.open = true; field.focus(); }
};

// ---------- New food or supplement, typed from a label ----------
// Other units found on labels, and what one of them is in our unit.
const OTHER_UNITS = {
  va: [['IU', 0.3]], vd: [['IU', 1 / 40]], ve: [['IU natural', 0.67], ['IU synthetic', 0.45]],
  b9: [['\u00b5g folic acid', 1.7]], omega3: [['mg', 0.001]],
};
const HINTS = { na: 'Label shows salt? 1 g of salt is about 400 mg of sodium.', omega3: 'Just the EPA and DHA, not all the fish oil.' };
const GROUPS = [['Vitamins', 'vitamin'], ['Minerals', 'mineral'], ['More detail', 'more']];

export const openSupplementEditor = () => openFoodEditor(null, '', SUPPLEMENTS, true);

function openFoodEditor(food, name, meal, supplement = false) {
  const form = food?.form ?? { basis: '100', values: {} };
  const field = (n) => `<label class="field"><span>${n.label}${n.key === 'kcal' || OTHER_UNITS[n.key] ? '' : ` <small>${n.unit}</small>`}${HINTS[n.key] ? `<small class="hint">${HINTS[n.key]}</small>` : ''}</span>
    ${OTHER_UNITS[n.key] ? `<select name="u_${n.key}" aria-label="${n.label} unit">${[[n.key === 'b9' ? '\u00b5g DFE' : n.unit, 1], ...OTHER_UNITS[n.key]].map(([u]) =>
      `<option ${form.units?.[n.key] === u ? 'selected' : ''}>${u}</option>`).join('')}</select>` : ''}
    <input name="n_${n.key}" inputmode="decimal" value="${form.values[n.key] ?? ''}"></label>`;
  const fields = (...groups) => `<div class="fields">${nutrients.filter((n) => groups.includes(n.group)).map(field).join('')}</div>`;
  const nameBox = `<label class="stacked">Name<input name="name" maxlength="120" value="${esc(food?.name ?? name)}"></label>`;
  const el = make('form', supplement ? `
    ${nameBox}
    <p class="note live">Enter what one dose contains, from the label. If a dose is 2 tablets, use the amounts for both. Leave out anything the label doesn\u2019t list.</p>
    <p class="list-title">Vitamins</p><div class="group">${fields('vitamin')}</div>
    <p class="list-title">Minerals</p><div class="group">${fields('mineral')}</div>
    <details class="group"${food || nutrients.some((n) => n.group === 'more' && form.values[n.key]) ? ' open' : ''}><summary>Omega-3, protein and more</summary>${fields('more', 'energy', 'macro')}</details>
    <p class="error" role="alert" hidden></p>
    <button class="primary" type="submit">${food ? 'Save changes' : 'Save supplement'}</button>
    ${food ? '<p class="note after">Days you already logged keep the old numbers.</p><button class="danger" type="button" data-delete>Delete this supplement</button>' : ''}` : `
    ${nameBox}
    <fieldset class="choices two"><legend>The numbers below are for</legend><div>
      <label><input type="radio" name="basis" value="100" ${form.basis === '100' ? 'checked' : ''}><span>100 g</span></label>
      <label><input type="radio" name="basis" value="serving" ${form.basis === 'serving' ? 'checked' : ''}><span>1 serving</span></label></div></fieldset>
    <label class="stacked">Weight of 1 serving in grams (optional)<input name="serving" inputmode="decimal" value="${form.serving ?? ''}"></label>
    <div class="group fields">${nutrients.filter((n) => n.group === 'energy' || n.group === 'macro').map(field).join('')}</div>
    <details class="group"${food ? ' open' : ''}><summary>Vitamins, minerals and more</summary>
      <p class="note pad-x">Leave anything you don’t know blank. It will show as unknown, not zero.</p>
      ${GROUPS.map(([t, g]) => `<p class="list-title pad-x">${t}</p><div class="fields">${nutrients.filter((n) => n.group === g).map(field).join('')}</div>`).join('')}</details>
    <p class="error" role="alert" hidden></p>
    <button class="primary" type="submit">${food ? 'Save changes' : 'Save and choose amount'}</button>
    ${food ? '<button class="danger" type="button" data-delete>Delete this food</button>' : ''}`, 'pad');
  const f = el.elements;
  let touched = false;
  el.oninput = () => { touched = true; showError(el, ''); };
  el.querySelector('[data-delete]')?.addEventListener('click', guard(() => removeOwnFood(food)));
  el.onsubmit = guard(async (ev) => {
    ev.preventDefault();
    const label = f.name.value.trim();
    if (!label) return showError(el, `Give the ${supplement ? 'supplement' : 'food'} a name.`, f.name);
    const serving = supplement ? undefined : parse(f.serving.value);
    if (serving !== undefined && !(serving > 0)) return showError(el, 'The serving weight should be a number above 0, or blank.', f.serving);
    const values = {}, units = {}, amounts = {}; // as typed, and in our units
    for (const n of nutrients) {
      const v = parse(f[`n_${n.key}`].value);
      if (Number.isNaN(v)) return showError(el, `${n.label} should be a number, or blank.`, f[`n_${n.key}`]);
      if (v === undefined) continue;
      const other = OTHER_UNITS[n.key]?.find(([u]) => u === f[`u_${n.key}`].value);
      values[n.key] = v;
      if (other) units[n.key] = other[0];
      amounts[n.key] = v * (other?.[1] ?? 1);
    }
    if (supplement) {
      if (!Object.values(values).some((v) => v > 0)) return showError(el, 'Enter at least one amount from the label.');
      return storeOwn({
        id: food?.id ?? `own-${crypto.randomUUID()}`, kind: 'supplement', name: label, partial: [], noWeight: true,
        // A label lists what a supplement contains, so anything left out really is zero.
        per100: Object.fromEntries(nutrients.map((n) => [n.key, amounts[n.key] ?? 0])),
        portions: [{ label: 'dose', grams: 100 }], form: { values, units },
      }, meal);
    }
    if (values.kcal === undefined) return showError(el, 'Enter the calories. Use 0 if there are none.', f.n_kcal);
    const perServing = f.basis.value === 'serving';
    const noWeight = perServing && !serving;
    const scale = perServing && serving ? 100 / serving : 1;
    await storeOwn({
      id: food?.id ?? `own-${crypto.randomUUID()}`, kind: 'food', name: label, partial: [], noWeight,
      per100: Object.fromEntries(Object.entries(amounts).map(([k, v]) => [k, v * scale])),
      portions: noWeight ? [{ label: 'serving', grams: 100 }] : serving ? [{ label: 'serving', grams: serving }] : [],
      form: { basis: f.basis.value, ...(serving && { serving }), values, units },
    }, meal);
  });
  push({ el, title: `${food ? 'Edit' : 'New'} ${supplement ? 'supplement' : 'food'}`, changed: () => touched, focus: food ? null : () => (f.name.value ? f.n_kcal : f.name).focus() });
}

// ---------- Recipes ----------
function openRecipe(food, name, meal) {
  const recipe = food?.form ?? { servings: 1, items: [] };
  let items = recipe.items, touched = false;
  const logged = MEALS.map((m) => [m, day.entries().filter((e) => e.meal === m)]).filter(([, l]) => l.length);
  const el = make('form', `
    <label class="stacked">Name<input name="name" maxlength="120" value="${esc(food?.name ?? name)}"></label>
    <div class="group list items"></div>
    <label class="stacked">How many servings it makes<input name="servings" inputmode="decimal" value="${recipe.servings}"></label>
    <label class="stacked">Cooked weight in grams (optional)<input name="cooked" inputmode="decimal" value="${recipe.cookedGrams ?? ''}"></label>
    <p class="note live">Weigh the finished dish if you want to log it in grams. Cooking adds or drives off water, so the weight changes.</p>
    <p class="list-title">Per serving</p>
    <div class="preview"></div>
    <p class="error" role="alert" hidden></p>
    <button class="primary" type="submit">${food ? 'Save changes' : 'Save and choose amount'}</button>
    ${food ? '<p class="note after">Days you already logged keep the old numbers.</p><button class="danger" type="button" data-delete>Delete this recipe</button>' : ''}`, 'pad');
  const f = el.elements;
  const box = el.querySelector('.items');

  const read = () => ({ servings: parse(f.servings.value), cookedGrams: parse(f.cooked.value), items });
  const render = () => {
    box.innerHTML = items.map((x, i) => `<button type="button" class="row" data-item="${i}"><span class="main">${nameHtml(x.name)}<span class="detail">${esc(amountText(x))}</span></span>
        <span class="num">${kcal(total([x], 'kcal').sum)}</span></button>`).join('')
      + `<button type="button" class="row add" data-add>${PLUS}Add ingredient</button>`
      + (items.length ? '' : logged.map(([m, l], i) => `<button type="button" class="row" data-from="${i}"><span class="main">Use what’s logged for ${m.toLowerCase()}
          <span class="detail">${esc(l.map((e) => splitName(e.name)[0]).join(', '))}</span></span></button>`).join(''));
    const r = read();
    const n = items.length && r.servings > 0 && recipeNutrition({ ...r, cookedGrams: r.cookedGrams > 0 ? r.cookedGrams : undefined });
    el.querySelector('.preview').innerHTML = summaryHtml(n ? [{ ...n, grams: n.portions[0].grams }] : []);
  };
  box.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.item) openAmount(items[b.dataset.item], { item: items[b.dataset.item] });
    else if (b.dataset.from) {
      items = logged[b.dataset.from][1].map((e) => refreshed(e)).filter((x) => x.foodId !== view.recipe.id);
      touched = true;
      render();
    } else openSearch(meal);
  };
  el.oninput = () => { touched = true; showError(el, ''); render(); };
  el.querySelector('[data-delete]')?.addEventListener('click', guard(() => removeOwnFood(food)));
  el.onsubmit = guard(async (ev) => {
    ev.preventDefault();
    const label = f.name.value.trim(), r = read();
    if (!label) return showError(el, 'Give the recipe a name.', f.name);
    if (!items.length) return showError(el, 'Add at least one ingredient.');
    if (!(r.servings > 0)) return showError(el, 'Servings should be a number above 0.', f.servings);
    if (r.cookedGrams !== undefined && !(r.cookedGrams > 0)) return showError(el, 'The cooked weight should be a number above 0, or blank.', f.cooked);
    await storeOwn({ id: view.recipe.id, kind: 'recipe', name: label, ...recipeNutrition(r), form: r }, meal);
  });

  const view = {
    el, title: food ? 'Edit recipe' : 'New recipe', changed: () => touched,
    recipe: { id: food?.id ?? `own-${crypto.randomUUID()}` },
    setItems: (change) => { items = change(items); touched = true; showError(el, ''); render(); },
    focus: () => { if (!f.name.value) f.name.focus(); },
  };
  render();
  push(view);
}

// ---------- Targets ----------
export function openTargets() {
  const targets = settings.targets;
  const row = (n) => {
    const t = targets[n.key], ref = LABEL_VALUES[n.key];
    const limit = t?.limit ?? usuallyLimit.has(n.key);
    return `<div class="field target"><label for="t_${n.key}">${n.label}${ref ? `<small class="hint">Label: ${round(ref, 1)} ${n.unit}</small>` : ''}</label>
      ${n.key === 'kcal' || HABITS.includes(n) ? '' : `<select name="m_${n.key}" aria-label="${n.label}: reach or stay under"><option value="">at least</option><option value="limit" ${limit ? 'selected' : ''}>at most</option></select>`}
      <input id="t_${n.key}" name="t_${n.key}" inputmode="decimal" value="${t?.value ?? ''}"><small class="unit">${n.unit}</small></div>`;
  };
  const el = make('form', `
    <p class="note live">Fill in only what you want to track. Changes save as you go.</p>
    <div class="group fields">${nutrients.filter((n) => n.group === 'energy' || n.group === 'macro').map(row).join('')}</div>
    <p class="list-title">Water and activity</p>
    <div class="group fields">${HABITS.map(row).join('')}</div>
    <button type="button" class="soft full" data-fill>Fill blank vitamins and minerals with label values</button>
    <p class="note live">Label values are the general adult figures used on US food labels. They aren’t tailored to you, so change any of them.</p>
    ${GROUPS.map(([t, g]) => `<p class="list-title">${t}</p><div class="group fields">${nutrients.filter((n) => n.group === g).map(row).join('')}</div>`).join('')}`, 'pad');
  const f = el.elements;
  const save = guard(async () => {
    const next = {};
    for (const n of [...nutrients, ...HABITS]) {
      const input = f[`t_${n.key}`], v = parse(input.value);
      const bad = v !== undefined && !(v > 0);
      input.setAttribute('aria-invalid', bad);
      if (v !== undefined && !bad) next[n.key] = { value: v, limit: f[`m_${n.key}`]?.value === 'limit' };
    }
    await setSetting('targets', next);
    await day.refresh();
  });
  el.oninput = save;
  el.onsubmit = (e) => { e.preventDefault(); document.activeElement?.blur(); };
  el.querySelector('[data-fill]').onclick = () => {
    for (const n of nutrients) {
      const input = f[`t_${n.key}`];
      if ((n.group === 'vitamin' || n.group === 'mineral') && !input.value.trim()) input.value = LABEL_VALUES[n.key] ?? '';
    }
    save();
  };
  push({ el, title: 'Targets', back: 'Done' });
}

// ---------- Supplements ----------
export const takeSupplements = guard(async (list) => {
  await saveEntries(list.map((food, i) => newEntry(refreshed({ foodId: food.id, qty: 1, unit: 'dose', unitGrams: 100 }), SUPPLEMENTS, i)));
  await day.refresh();
});
export const untakeSupplement = guard(async (id) => { await deleteEntries([id]); await day.refresh(); });

// ---------- Copying ----------
export const copyEntries = guard(async (list, meal) => {
  const copies = list.map((e, i) => newEntry(refreshed(e), meal ?? e.meal, i));
  await saveEntries(copies);
  await day.refresh();
  day.toast(`Copied ${copies.length} ${copies.length === 1 ? 'food' : 'foods'}`, async () => {
    await deleteEntries(copies.map((e) => e.id));
    await day.refresh();
  });
});

export const openCopyDay = guard(async () => {
  const days = await daysBefore(day.date());
  const el = make('div', days.length ? `<p class="note live">Tap a day to add everything from it to ${esc(day.dayName(day.date()).replace(/^(Today|Yesterday|Tomorrow)$/, (s) => s.toLowerCase()))}.</p>
    <div class="group list">${days.map((d, i) => `<button type="button" class="row" data-day="${i}">
      <span class="main">${esc(day.dayName(d.date))}<span class="detail">${esc(d.entries.map((e) => splitName(e.name)[0]).join(', '))}</span></span>
      <span class="num">${kcal(total(d.entries, 'kcal').sum)} <small>kcal</small></span></button>`).join('')}</div>`
    : '<p class="empty-note">There are no earlier days to copy yet.</p>', 'pad');
  el.onclick = (ev) => {
    const b = ev.target.closest('[data-day]');
    if (!b) return;
    closeSheet();
    // Supplements already ticked today aren't added twice.
    const taken = new Set(day.entries().filter((e) => e.meal === SUPPLEMENTS).map((e) => e.foodId));
    copyEntries(days[b.dataset.day].entries.filter((e) => !(e.meal === SUPPLEMENTS && taken.has(e.foodId))));
  };
  push({ el, title: 'Copy a day' });
});
