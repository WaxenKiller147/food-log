// Saving everything to one file, and putting it back.
import { exportAll, importAll, settings, setSetting } from './store.js';
import { MEALS, SUPPLEMENTS, esc, kcal } from './nutrition.js';
import { push, make, guard } from './sheet.js';
import { today, dayKey, dayName } from './dates.js';

const DAY = 86400000;
const plural = (n, word) => `${kcal(n)} ${word}${n === 1 ? '' : 's'}`;
const lowered = (s) => s.replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase());
const describe = (d) => `${plural(new Set(d.entries.map((e) => e.date)).size, 'day')} of food, ${plural(d.foods.length, 'food')} of your own and ${plural(d.days.length, 'day')} of body measurements`;

// A reminder when the last backup is getting old. `logged` is how many earlier days have food.
export function backupDue(logged) {
  if (!settings.lastBackup) return logged >= 7 ? 'You haven’t made a backup yet' : '';
  const days = Math.floor((Date.now() - settings.lastBackup) / DAY);
  return logged && days >= 14 ? `Your last backup was ${days} days ago` : '';
}

// ---------- Checking a file before it replaces anything ----------
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s);
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isNumber = Number.isFinite;
const numbers = (o) => isObject(o) && Object.values(o).every(isNumber);
const amount = (e) => isObject(e) && typeof e.name === 'string' && ['string', 'number'].includes(typeof e.foodId)
  && [e.grams, e.qty, e.unitGrams].every(isNumber) && typeof e.unit === 'string' && numbers(e.per100) && (e.partial === undefined || Array.isArray(e.partial));
const optional = (v) => v === undefined || isNumber(v);
const CHECKS = {
  entries: (e) => amount(e) && typeof e.id === 'string' && isDate(e.date) && [...MEALS, SUPPLEMENTS].includes(e.meal) && isNumber(e.at),
  foods: (f) => isObject(f) && typeof f.id === 'string' && ['food', 'recipe', 'supplement'].includes(f.kind) && typeof f.name === 'string' && numbers(f.per100)
    && Array.isArray(f.portions) && f.portions.every((p) => typeof p.label === 'string' && isNumber(p.grams)) && isObject(f.form)
    && (f.kind === 'recipe' ? Array.isArray(f.form.items) && f.form.items.every(amount) : isObject(f.form.values)),
  days: (d) => isObject(d) && isDate(d.date) && [d.water, d.weight, d.steps].every(optional)
    && (d.workouts === undefined || (Array.isArray(d.workouts) && d.workouts.every((w) => typeof w.type === 'string' && isNumber(w.minutes)))),
};
const SETTINGS = {
  targets: (v) => isObject(v) && Object.values(v).every((t) => isObject(t) && t.value > 0),
  favourites: (v) => Array.isArray(v) && v.every(amount),
  weightUnit: (v) => v === 'kg' || v === 'lb',
  avoid: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
  barcodes: (v) => isObject(v) && Object.values(v).every((x) => ['string', 'number'].includes(typeof x)),
  lastBackup: isNumber,
};
export function readBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  if (d?.app !== 'food-log' || d.version !== 1 || !isObject(d.settings)) return null;
  for (const [store, ok] of Object.entries(CHECKS)) if (!Array.isArray(d[store]) || !d[store].every(ok)) return null;
  for (const [key, value] of Object.entries(d.settings)) if (!SETTINGS[key]?.(value)) return null;
  return d;
}

// ---------- The screen ----------
export const openBackup = guard(async (onSaved) => {
  // Prepared now, because an iPhone only opens its share menu straight after a tap.
  const made = Date.now();
  const data = await exportAll(made);
  const file = new File([JSON.stringify(data)], `food-log-${today()}.json`, { type: 'application/json' });
  const empty = !data.entries.length && !data.foods.length && !data.days.length;

  const el = make('div', `
    <p class="note live">Your log exists only on this device. Removing the app deletes it, so keep a recent backup somewhere else, like iCloud Drive.</p>
    <p class="last"></p>
    <button type="button" class="primary" data-save ${empty ? 'disabled' : ''}>Save a backup file</button>
    <p class="note after">${empty ? 'There’s nothing to back up yet.' : `Contains ${describe(data)}, plus your targets and favourites.`}</p>
    <p class="list-title restore">Restore</p>
    <p class="note live">Replaces everything in the app with what’s in a backup file. Use it to move to a new phone.</p>
    <label class="soft full photo">Choose a backup file<input type="file" accept=".json,application/json"></label>
    <p class="error" role="alert" hidden></p>`, 'pad');
  const error = el.querySelector('.error');
  const showLast = () => {
    el.querySelector('.last').textContent = settings.lastBackup ? `Last backup: ${lowered(dayName(dayKey(new Date(settings.lastBackup))))}` : 'No backup yet';
  };
  showLast();

  el.querySelector('[data-save]').onclick = guard(async () => {
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (err) {
        if (err.name === 'AbortError') return; // closed the menu without saving
        throw err;
      }
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    await setSetting('lastBackup', made);
    showLast();
    onSaved();
  });

  el.querySelector('input').onchange = guard(async (ev) => {
    const picked = ev.target.files[0];
    ev.target.value = '';
    if (!picked) return;
    const found = readBackup(await picked.text());
    error.hidden = Boolean(found);
    if (!found) { error.textContent = `“${picked.name}” isn’t a complete backup from this app. Nothing was changed.`; return; }
    if (!confirm(`This backup has ${describe(found)}.\n\n${empty ? 'Restore it?' : `It will replace what’s here now: ${describe(data)}. This can’t be undone.`}`)) return;
    await importAll(found);
    sessionStorage.setItem('notice', 'Backup restored');
    location.reload();
  });
  push({ el, title: 'Backup', back: 'Done' });
});
