// The day screen: totals, meals and nutrients.
import { loadFoods, nutrients, addOwn, ownFoods, getFood } from './foods.js';
import { entriesFor, daysBefore, allFoods, loadSettings, settings, getDay, weightBefore } from './store.js';
import { MEALS, SUPPLEMENTS, esc, round, fmt, kcal, splitName, nameHtml, amountText, total, summaryHtml } from './nutrition.js';
import {
  initSheet, sheetOpen, closeSheet, openSearch, openAmount, openTargets, openCopyDay, copyEntries,
  openSupplementEditor, takeSupplements, untakeSupplement, openScan, BARS,
} from './sheet.js';
import { renderBody } from './body.js';
import { today, shift, dayName, mealForNow } from './dates.js';
import { openTrends } from './trends.js';
import { openBackup, backupDue } from './backup.js';
import { installHint, startOffline } from './offline.js';
import { openGapFoods, openRichIn, suggestable, plainName } from './suggest.js';

const $ = (id) => document.getElementById(id);
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l5 5L19 7"/></svg>';

// ---------- State ----------
let date = today();
let lastToday = date;
const TABS = new Map([['food', 'tabFood'], ['nutrients', 'tabNutrients'], ['body', 'tabBody']]);
let tab = 'food';
let entries = [];
let earlier = []; // recent days before this one, for copying
let body = { date };   // water, weight, steps and workouts
let lastWeight = null;
let openNutrient = null;
let ready = false;

async function showDay() {
  const wanted = date;
  const [list, days, measured, weight] = await Promise.all([entriesFor(wanted), daysBefore(wanted), getDay(wanted), weightBefore(wanted)]);
  if (wanted !== date) return; // moved on to another day meanwhile
  entries = list;
  earlier = days;
  body = measured;
  lastWeight = weight;
  renderDay();
}

function renderDay() {
  $('dateLabel').textContent = dayName(date);
  $('datePick').value = date;
  $('summary').innerHTML = summaryHtml(entries, settings.targets);
  for (const [name, id] of TABS) $(id).setAttribute('aria-selected', tab === name);
  $('panel').setAttribute('aria-labelledby', TABS.get(tab));
  if (tab === 'body') renderBody({ el: $('panel'), day: body, lastWeight, dayName, toast, fail, openTargets, refresh: showDay });
  else $('panel').innerHTML = tab === 'food' ? mealsHtml() : nutrientsHtml();
}

// ---------- Meals ----------
const lastTime = (meal) => {
  const found = earlier.find((d) => d.entries.some((e) => e.meal === meal));
  return found && { date: found.date, list: found.entries.filter((e) => e.meal === meal) };
};

function mealsHtml() {
  const groups = MEALS.map((meal) => {
    const list = entries.filter((e) => e.meal === meal);
    const last = !list.length && ready && lastTime(meal);
    return `<div class="group">
      <div class="group-head"><h3>${meal}</h3>
        ${list.length ? `<span class="sub">${kcal(total(list, 'kcal').sum)} kcal</span>` : ''}
        <button class="icon" data-add="${meal}" aria-label="Add food to ${meal.toLowerCase()}">${PLUS}</button></div>
      ${list.map((e) => `<button class="row" data-edit="${esc(e.id)}">
        <span class="main">${nameHtml(e.name)}<span class="detail">${esc(amountText(e))}</span></span>
        <span class="num">${kcal(total([e], 'kcal').sum)}</span></button>`).join('')}
      ${last ? `<button class="row" data-copy="${meal}"><span class="main"><span class="link">Copy from ${esc(dayName(last.date).replace('Yesterday', 'yesterday').replace('Today', 'today'))}</span>
        <span class="detail">${esc(last.list.map((e) => splitName(e.name)[0]).join(', '))}</span></span>
        <span class="num"><small>${kcal(total(last.list, 'kcal').sum)}</small></span></button>` : ''}
    </div>`;
  }).join('');
  if (!ready) return groups;
  const due = backupDue(earlier.length);
  return installHint() + (due ? `<button class="row notice" data-backup><span class="main">${due}</span><span class="link">Back up</span></button>` : '')
    + groups + supplementsHtml() + (earlier.length ? '<button class="text wide" data-copy-day>Copy a whole day</button>' : '')
    + '<button class="text wide" data-backup>Backup and restore</button>';
}

// Your supplements with a tick for each one taken, plus any taken that you've since deleted.
const untaken = () => ownFoods().filter((f) => f.kind === 'supplement' && !entries.some((e) => e.meal === SUPPLEMENTS && e.foodId === f.id));
function supplementsHtml() {
  if (!ready) return '';
  const taken = entries.filter((e) => e.meal === SUPPLEMENTS);
  const left = untaken();
  const row = (name, detail, open, toggle, on) => `<div class="row quick"><button class="open" ${open}><span class="main">${nameHtml(name)}${detail ? `<span class="detail">${detail}</span>` : ''}</span></button>
    <button class="tick" ${toggle} role="checkbox" aria-checked="${on}" aria-label="${esc(name)} taken"><span>${on ? TICK : ''}</span></button></div>`;
  const rows = [
    ...taken.map((e) => [e.name, row(e.name, e.qty === 1 ? '' : esc(amountText(e)), `data-edit="${esc(e.id)}"`, `data-untake="${esc(e.id)}"`, true)]),
    ...left.map((f) => [f.name, row(f.name, '', `data-supplement="${esc(f.id)}"`, `data-take="${esc(f.id)}"`, false)]),
  ].sort((a, b) => a[0].localeCompare(b[0])); // ticking one doesn't move it
  return `<div class="group"><div class="group-head"><h3>Supplements</h3>
      ${left.length > 1 ? '<button class="text" data-take-all>Tick all</button>' : ''}
      <button class="icon" data-new-supplement aria-label="New supplement">${PLUS}</button></div>
    ${rows.map((r) => r[1]).join('')}</div>`;
}

// ---------- Nutrients ----------
function nutrientsHtml() {
  if (!ready) return '';
  const targets = settings.targets;
  const hasTargets = Object.keys(targets).length > 0;
  const start = hasTargets
    ? '<div class="pair"><button class="soft" data-targets>Edit targets</button><button class="soft" data-gaps>Fill the gaps</button></div>'
    : '<button class="soft full" data-targets>Set your targets</button>';
  if (!entries.length) return `${start}<p class="empty-note">Vitamins and minerals appear here once you log some food.</p>`;
  const groups = [['Vitamins', 'vitamin'], ['Minerals', 'mineral'], ['More detail', 'more']];
  let anyUnknown = false;
  const html = groups.map(([title, group]) => `<div class="group"><div class="group-head"><h3>${title}</h3></div>
    ${nutrients.filter((n) => n.group === group).map((n) => {
      const t = total(entries, n.key);
      if (t.unknown) anyUnknown = true;
      const isOpen = openNutrient === n.key;
      const goal = targets[n.key];
      const share = goal && t.sum / goal.value;
      const over = goal?.limit && share > 1;
      const bar = goal ? `<span class="meter${over ? ' over' : ''}" aria-hidden="true"><i style="width:${Math.min(100, share * 100)}%"></i></span>` : '';
      const note = goal ? `<span class="detail">${round(share * 100, 0)}% of ${fmt(goal.value)} ${n.unit}${goal.limit ? ' max' : ''}</span>` : '';
      return `<button class="row" data-nutrient="${n.key}" aria-expanded="${isOpen}">
        <span class="main">${n.label}${bar}</span>
        <span class="num${goal ? ' tracked' : ''}${over ? ' over' : ''}">${t.known ? `${fmt(t.sum)}${t.unknown ? '+' : ''} <small>${n.unit}</small>${note}` : '<small>no data</small>'}</span></button>${isOpen ? sourcesHtml(n) : ''}`;
    }).join('')}</div>`).join('');
  return start + html + `<p class="note">${anyUnknown ? 'A + means at least one food has no figure for that nutrient, so the real total may be higher. ' : ''}Tap a nutrient to see where it came from.</p>`;
}

function sourcesHtml(n) {
  const known = entries.filter((e) => e.per100[n.key] !== undefined)
    .map((e) => ({ name: e.name, v: (e.per100[n.key] * e.grams) / 100, more: e.partial?.includes(n.key) }))
    .filter((x) => x.v > 0 || x.more).sort((a, b) => b.v - a.v);
  const lines = known.map((x) => `<div><span>${esc(x.name)}</span><span>${fmt(x.v)}${x.more ? '+' : ''} ${n.unit}</span></div>`);
  entries.filter((e) => e.per100[n.key] === undefined)
    .forEach((e) => lines.push(`<div><span>${esc(e.name)}</span><span>no data</span></div>`));
  return `<div class="sources">${lines.join('') || '<div>None of these foods contain it.</div>'}
    ${suggestable(n) && !settings.targets[n.key]?.limit ? `<button class="soft" data-rich="${n.key}">Foods rich in ${plainName(n)}</button>` : ''}</div>`;
}

// ---------- Taps ----------
function goTo(key) { date = key; openNutrient = null; window.scrollTo(0, 0); showDay().catch(fail); }

$('prevDay').onclick = () => goTo(shift(date, -1));
$('nextDay').onclick = () => goTo(shift(date, 1));
$('datePick').onchange = (e) => goTo(e.target.value || today());
$('datePick').onclick = (e) => { try { e.target.showPicker?.(); } catch { /* opens natively */ } };
$('tabFood').onclick = () => { tab = 'food'; renderDay(); };
$('tabNutrients').onclick = () => { tab = 'nutrients'; renderDay(); };
$('tabBody').onclick = () => { tab = 'body'; renderDay(); };
$('addFood').onclick = () => openSearch(mealForNow());
$('scanFood').innerHTML = BARS;
$('scanFood').onclick = () => openScan(mealForNow());
$('openTrends').onclick = openTrends;
$('panel').onclick = (ev) => {
  const el = ev.target.closest('button');
  if (!el || !ready || tab === 'body') return; // the Body tab handles its own taps
  const d = el.dataset;
  if (d.add) openSearch(d.add);
  else if (d.edit) { const entry = entries.find((e) => e.id === d.edit); openAmount(entry, { entry }); }
  else if (d.copy) { el.disabled = true; copyEntries(lastTime(d.copy).list); }
  else if ('copyDay' in d) openCopyDay();
  else if ('backup' in d) openBackup(renderDay);
  else if ('newSupplement' in d) openSupplementEditor();
  else if ('takeAll' in d) { el.disabled = true; takeSupplements(untaken()); }
  else if (d.take) { el.disabled = true; takeSupplements([getFood(d.take)]); }
  else if (d.untake) { el.disabled = true; untakeSupplement(d.untake); }
  else if (d.supplement) openAmount(getFood(d.supplement), { meal: SUPPLEMENTS });
  else if ('targets' in d) openTargets();
  else if ('gaps' in d) openGapFoods(entries);
  else if (d.rich) openRichIn(d.rich);
  else if (d.nutrient) {
    openNutrient = openNutrient === d.nutrient ? null : d.nutrient;
    renderDay();
    $('panel').querySelector(`[data-nutrient="${d.nutrient}"]`)?.focus({ preventScroll: true });
  }
};

// ---------- Messages ----------
let toastTimer;
function toast(text, action, label = 'Undo') {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { $('toast').hidden = true; action().catch(fail); };
    $('toast').append(b);
  }
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, action ? 6000 : 2000);
}
function fail(err) {
  console.error(err);
  closeSheet(); // it would cover the message
  toast('That didn’t work. Please try again.');
}

// ---------- Start ----------
document.addEventListener('visibilitychange', () => {
  if (document.hidden || today() === lastToday) return;
  const wasToday = date === lastToday;
  lastToday = today();
  if (wasToday && !sheetOpen()) goTo(lastToday); else renderDay();
});

initSheet({ date: () => date, entries: () => entries, refresh: showDay, toast, fail, dayName });
renderDay();
Promise.all([loadFoods(), loadSettings(), allFoods().then((list) => list.forEach(addOwn)), showDay()]).then(() => {
  ready = true;
  $('addFood').disabled = false;
  $('openTrends').disabled = false;
  $('scanFood').disabled = false;
  $('addFood').textContent = 'Add food';
  renderDay();
  const notice = sessionStorage.getItem('notice');
  if (notice) { sessionStorage.removeItem('notice'); toast(notice); }
  startOffline(toast).catch(console.error);
}).catch((err) => {
  console.error(err);
  $('addFood').textContent = 'Couldn’t load. Reopen the app.';
});
