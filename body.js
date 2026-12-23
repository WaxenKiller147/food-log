// The Body tab: water, weight, steps and workouts. Everything saves as you type.
import { esc, round, parse } from './nutrition.js';
import { getDay, saveDay, settings, setSetting } from './store.js';

const WORKOUTS = ['Walk', 'Run', 'Cycle', 'Strength', 'Swim', 'Yoga', 'Sport', 'Other'];
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const KG_PER_LB = 0.45359237;

const inKg = (v) => (settings.weightUnit === 'lb' ? v * KG_PER_LB : v);
const shown = (kg) => +(settings.weightUnit === 'lb' ? kg / KG_PER_LB : kg).toFixed(1);

const FIELDS = {
  water: { max: 20000 },
  steps: { max: 200000, whole: true },
  weight: { max: 700, read: inKg, show: shown },
};
const showValue = (key, v) => (v === undefined ? '' : String(FIELDS[key].show?.(v) ?? v));

function progress(value, target, unit) {
  if (!target) return '';
  const share = (value ?? 0) / target;
  return `<span class="meter" aria-hidden="true"><i style="width:${Math.min(100, share * 100)}%"></i></span>
    <span class="detail">${round(share * 100, 0)}% of ${round(target, 0)} ${unit}</span>`;
}

function weightNote(day, last, dayName) {
  if (!last) return '';
  const unit = settings.weightUnit;
  const when = dayName(last.date).replace('Yesterday', 'yesterday').replace('Today', 'today');
  const before = `${round(shown(last.weight), 1)} ${unit} ${/^[a-z]/.test(when) ? when : `on ${when}`}`;
  if (day.weight === undefined) return `Last: ${before}`;
  const change = +(shown(day.weight) - shown(last.weight)).toFixed(1);
  return change === 0 ? `Same as ${before}` : `${change > 0 ? 'Up' : 'Down'} ${round(Math.abs(change), 1)} ${unit} from ${before}`;
}

// ctx: { el, day, lastWeight, dayName, toast, fail, openTargets, refresh }
// `day` is the record for the date on screen; it is changed in place and saved.
export function renderBody(ctx) {
  const { el, day, lastWeight, dayName, toast, fail } = ctx;
  const goals = settings.targets;
  const save = () => saveDay(day).catch(fail);
  const again = () => { if (el.contains(root)) renderBody(ctx); };

  const root = document.createElement('div');
  root.innerHTML = `
    <div class="group"><div class="measure"><label for="b_water">Water</label>
      <input id="b_water" data-field="water" inputmode="numeric" autocomplete="off" value="${showValue('water', day.water)}"><small>ml</small></div>
      <div class="progress" data-for="water"></div>
      <div class="pair inset"><button class="soft" data-water="250">+ 250 ml</button><button class="soft" data-water="500">+ 500 ml</button></div></div>

    <div class="group"><div class="measure"><label for="b_weight">Weight</label>
      <input id="b_weight" data-field="weight" inputmode="decimal" autocomplete="off" value="${showValue('weight', day.weight)}">
      <select id="b_unit" aria-label="Weight unit"><option>kg</option><option>lb</option></select></div>
      <p class="progress detail" data-for="weight"></p></div>

    <div class="group"><div class="measure"><label for="b_steps">Steps</label>
      <input id="b_steps" data-field="steps" inputmode="numeric" autocomplete="off" value="${showValue('steps', day.steps)}"><small></small></div>
      <div class="progress" data-for="steps"></div></div>

    <div class="group"><div class="group-head"><h3>Workouts</h3>${day.workouts?.length ? `<span class="sub">${round(day.workouts.reduce((n, w) => n + w.minutes, 0), 0)} min</span>` : ''}</div>
      ${(day.workouts ?? []).map((w, i) => `<div class="row workout"><span class="main">${esc(w.type)}</span><span class="num">${round(w.minutes, 0)} <small>min</small></span>
        <button class="icon" data-remove="${i}" aria-label="Remove ${esc(w.type)}, ${w.minutes} minutes">${CROSS}</button></div>`).join('')}
      <form class="add-workout" novalidate autocomplete="off"><select name="type" aria-label="Workout">${WORKOUTS.map((w) => `<option>${w}</option>`).join('')}</select>
        <input name="minutes" inputmode="numeric" placeholder="Minutes" aria-label="Minutes"><button class="soft" type="submit">Add</button></form></div>

    <button class="text wide" data-targets>${goals.drink || goals.steps ? 'Edit' : 'Set'} water and step targets</button>`;

  const notes = () => {
    root.querySelector('[data-for=water]').innerHTML = progress(day.water, goals.drink?.value, 'ml');
    root.querySelector('[data-for=steps]').innerHTML = progress(day.steps, goals.steps?.value, 'steps');
    root.querySelector('[data-for=weight]').textContent = weightNote(day, lastWeight, dayName);
  };

  // Reads one box. Returns false if what's typed can't be used.
  const readField = (input) => {
    const key = input.dataset.field, f = FIELDS[key], v = parse(input.value);
    const ok = v === undefined || (v >= 0 && v <= f.max && (!f.whole || Number.isInteger(v)) && !(key === 'weight' && v === 0));
    input.setAttribute('aria-invalid', !ok);
    if (!ok) return false;
    if (v === undefined) delete day[key]; else day[key] = f.read?.(v) ?? v;
    return true;
  };
  root.querySelectorAll('[data-field]').forEach((input) => {
    input.oninput = () => { if (readField(input)) { save(); notes(); } };
    // On leaving the box, go back to the last good value.
    input.onblur = () => {
      if (input.getAttribute('aria-invalid') !== 'true') return;
      input.value = showValue(input.dataset.field, day[input.dataset.field]);
      input.setAttribute('aria-invalid', false);
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
  });

  const unit = root.querySelector('#b_unit');
  unit.value = settings.weightUnit;
  unit.onchange = async () => {
    try { await setSetting('weightUnit', unit.value); again(); } catch (err) { fail(err); }
  };

  root.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.water) {
      day.water = Math.min(FIELDS.water.max, (day.water ?? 0) + Number(b.dataset.water));
      const input = root.querySelector('#b_water');
      input.value = showValue('water', day.water);
      input.setAttribute('aria-invalid', false);
      save();
      notes();
    } else if (b.dataset.remove) {
      const i = Number(b.dataset.remove), [gone] = day.workouts.splice(i, 1);
      save();
      again();
      toast('Removed', async () => {
        const latest = await getDay(day.date); // it may have changed since
        (latest.workouts ??= []).splice(i, 0, gone);
        await saveDay(latest);
        await ctx.refresh();
      });
    } else if ('targets' in b.dataset) ctx.openTargets();
  };

  root.querySelector('form').onsubmit = (ev) => {
    ev.preventDefault();
    const { type, minutes } = ev.target.elements;
    const v = parse(minutes.value);
    const ok = v > 0 && v <= 1440;
    minutes.setAttribute('aria-invalid', !ok);
    if (!ok) return minutes.focus();
    (day.workouts ??= []).push({ type: type.value, minutes: Math.round(v) || 1 });
    save();
    again();
  };

  notes();
  el.replaceChildren(root);
}
