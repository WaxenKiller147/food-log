// Weekly and monthly averages.
import { nutrients } from './foods.js';
import { entriesBetween, daysBetween, settings } from './store.js';
import { SUPPLEMENTS, esc, round, fmt, kcal, total } from './nutrition.js';
import { today, shift, daysEnding, fromKey, dayName } from './dates.js';
import { dayChart } from './chart.js';
import { push, make, guard, openTargets } from './sheet.js';
import { openRichIn, suggestable, plainName } from './suggest.js';

const KG_PER_LB = 0.45359237;
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Everything needed to describe one stretch of days.
async function load(end, n) {
  const keys = daysEnding(end, n);
  const [entries, body] = await Promise.all([entriesBetween(shift(keys[0], -n), end), daysBetween(keys[0], end)]);
  const byDay = new Map();
  for (const e of entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  // A day counts once some food is logged. Today doesn't: it isn't finished.
  const counts = (k) => k !== today() && byDay.get(k)?.some((e) => e.meal !== SUPPLEMENTS);
  return {
    keys, byDay, body: new Map(body.map((d) => [d.date, d])),
    full: keys.filter(counts),
    before: keys.map((k) => shift(k, -n)).filter(counts),
  };
}

function nutrientStats(data, n) {
  const perDay = new Map(data.keys.filter((k) => byFood(data, k)).map((k) => [k, total(data.byDay.get(k), n.key).sum]));
  const eaten = data.full.flatMap((k) => data.byDay.get(k));
  // How much of what was eaten (by calories) has no figure for this nutrient.
  let unknown = 0, all = 0;
  for (const e of eaten) {
    const energy = ((e.per100.kcal ?? 0) * e.grams) / 100;
    all += energy;
    if (e.per100[n.key] === undefined || e.partial?.includes(n.key)) unknown += energy;
  }
  const goal = settings.targets[n.key];
  const average = data.full.length ? mean(data.full.map((k) => perDay.get(k))) : 0;
  const met = goal && data.full.filter((k) => (goal.limit ? perDay.get(k) <= goal.value : perDay.get(k) >= goal.value)).length;
  return { n, goal, average, met, perDay, blind: all ? unknown / all : 0, share: goal && average / goal.value };
}
const byFood = (data, k) => data.byDay.get(k)?.some((e) => e.meal !== SUPPLEMENTS);

export function openTrends() {
  const state = { n: 7, end: today(), open: null };
  const el = make('div', `<fieldset class="choices two"><legend hidden>Period</legend><div>
      <label><input type="radio" name="span" value="7" checked><span>7 days</span></label>
      <label><input type="radio" name="span" value="30"><span>30 days</span></label></div></fieldset>
    <div class="period"><button type="button" class="icon" data-step="-1" aria-label="Earlier"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
      <span></span><button type="button" class="icon" data-step="1" aria-label="Later"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>
    <div class="trend-body"></div>`, 'pad');
  const out = el.querySelector('.trend-body');
  let data, wanted = 0;

  const refresh = guard(async () => {
    const turn = ++wanted;
    const next = await load(state.end, state.n);
    if (turn !== wanted) return; // a newer choice was made meanwhile
    data = next;
    render();
  });

  function card(title, value, chart, note = '') {
    const box = make('div', `<div class="group-head"><h3>${title}</h3></div><p class="stat">${value}</p>${note ? `<p class="detail pad-x">${note}</p>` : ''}`, 'group');
    if (chart) box.append(chart);
    return box;
  }

  function render() {
    const short = { day: 'numeric', month: 'short' };
    el.querySelector('.period span').textContent = `${fromKey(data.keys[0]).toLocaleDateString(undefined, short)} – ${state.end === today() ? 'today' : fromKey(state.end).toLocaleDateString(undefined, short)}`;
    el.querySelector('[data-step="1"]').disabled = state.end >= today();
    out.replaceChildren(...foodCards(), ...bodyCards());
    if (!out.childNodes.length) out.innerHTML = '<p class="empty-note">Nothing logged in this period.</p>';
    else out.append(table());
  }

  // ---------- Food ----------
  function foodCards() {
    if (!data.keys.some((k) => byFood(data, k))) return [];
    if (!data.full.length) return [make('p', 'Averages appear after your first full day of logging. Today isn’t counted until it’s over.', 'empty-note')];
    const energy = nutrientStats(data, nutrients.find((n) => n.key === 'kcal'));
    const cards = [];
    let compare = '';
    if (data.before.length) {
      const diff = Math.round(energy.average - mean(data.before.map((k) => total(data.byDay.get(k), 'kcal').sum)));
      compare = diff === 0 ? `The same as the ${state.n} days before. ` : `${kcal(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than the ${state.n} days before. `;
    }
    cards.push(card('Calories', `${kcal(energy.average)} <small>kcal a day</small>`,
      dayChart({ days: data.keys.map((key) => ({ key, value: energy.perDay.get(key) })), goal: energy.goal?.value, unit: 'kcal', format: kcal, summary: 'Tap or drag to read a day' }),
      `${compare}Average of ${plural(data.full.length, 'logged day')}${data.keys.includes(today()) ? ', not counting today' : ''}.`));

    const stats = nutrients.filter((n) => n.key !== 'kcal').map((n) => nutrientStats(data, n));
    const targeted = stats.filter((s) => s.goal);
    const unsure = targeted.filter((s) => !s.goal.limit && s.share < 0.9 && s.blind > 0.4);
    const low = targeted.filter((s) => !s.goal.limit && s.share < 0.9 && !unsure.includes(s)).sort((a, b) => a.share - b.share);
    const over = targeted.filter((s) => s.goal.limit && s.share > 1).sort((a, b) => b.share - a.share);
    const fine = targeted.filter((s) => ![...unsure, ...low, ...over].includes(s));

    if (!targeted.length) {
      const box = make('div', '<p class="note live">Set targets to see which nutrients you regularly fall short on.</p><button type="button" class="soft full">Set your targets</button>');
      box.querySelector('button').onclick = openTargets;
      cards.push(box);
    } else if (!low.length && !over.length) cards.push(make('p', 'No regular shortfalls: your averages meet your targets, as far as the data shows.', 'note live'));
    cards.push(...[
      section('Regularly short', low), section('Over your limit', over),
      section('Can’t tell yet', unsure, 'Much of what you ate has no figure for these, so a low number here may not be real.'),
      section('On target', fine, '', true), section('No target set', stats.filter((s) => !s.goal), '', targeted.length > 0),
    ].filter(Boolean));
    return cards;
  }

  function section(title, stats, note = '', folded = false) {
    if (!stats.length) return null;
    const box = make(folded ? 'details' : 'div', folded ? `<summary>${title} <small>${stats.length}</small></summary>` : `<div class="group-head"><h3>${title}</h3></div>${note ? `<p class="detail pad-x under-head">${note}</p>` : ''}`, 'group');
    if (folded && stats.some((s) => s.n.key === state.open)) box.open = true;
    for (const s of stats) {
      const { n, goal } = s, over = goal?.limit && s.share > 1, isOpen = state.open === n.key;
      const row = make('button', `<span class="main">${n.label}${goal ? `<span class="meter${over ? ' over' : ''}" aria-hidden="true"><i style="width:${Math.min(100, s.share * 100)}%"></i></span>` : ''}</span>
        <span class="num${goal ? ' tracked' : ''}${over ? ' over' : ''}">${fmt(s.average)}${s.blind > 0 ? '+' : ''} <small>${n.unit}</small>${goal ? `<span class="detail">${round(s.share * 100, 0)}% of ${fmt(goal.value)} ${n.unit}${goal.limit ? ' max' : ''}</span>` : ''}</span>`, 'row');
      row.type = 'button';
      row.setAttribute('aria-expanded', isOpen);
      row.dataset.key = n.key;
      row.onclick = () => {
        state.open = isOpen ? null : n.key;
        const top = row.getBoundingClientRect().top;
        render();
        const again = out.querySelector(`[data-key="${n.key}"]`);
        again?.focus({ preventScroll: true });
        // Keep the tapped row where it was.
        if (again) document.getElementById('sheet').scrollTop += again.getBoundingClientRect().top - top;
      };
      box.append(row);
      if (isOpen) box.append(detail(s));
    }
    return box;
  }

  function detail({ n, goal, met, perDay, blind }) {
    const box = make('div', `${goal ? `<p class="detail pad-x">${goal.limit ? 'Within your limit' : 'Target reached'} on ${met} of ${plural(data.full.length, 'day')}.</p>` : ''}
      ${blind >= 0.05 ? `<p class="detail pad-x">Foods making up ${round(blind * 100, 0)}% of your calories have no complete figure for this, so you may be getting more.</p>` : ''}`, 'opened');
    box.append(dayChart({ days: data.keys.map((key) => ({ key, value: perDay.get(key) })), goal: goal?.value, unit: n.unit, format: fmt, summary: 'Tap or drag to read a day' }));
    if (suggestable(n) && !goal?.limit) {
      const b = make('button', `Foods rich in ${plainName(n)}`, 'soft');
      b.type = 'button';
      b.onclick = () => openRichIn(n.key);
      box.append(b);
    }
    return box;
  }

  // ---------- Body ----------
  const measured = (key) => data.keys.map((k) => ({ key: k, value: data.body.get(k)?.[key] }));
  function bodyCards() {
    const cards = [];
    const lb = settings.weightUnit === 'lb';
    const weights = measured('weight').map((d) => ({ ...d, value: d.value === undefined ? undefined : lb ? d.value / KG_PER_LB : d.value }));
    const known = weights.filter((d) => d.value !== undefined);
    if (known.length) {
      const change = +(known.at(-1).value.toFixed(1) - known[0].value.toFixed(1)).toFixed(1);
      const since = known.length > 1 ? (change === 0 ? 'no change' : `${change > 0 ? 'up' : 'down'} ${round(Math.abs(change), 1)}`) + ` since ${esc(fromKey(known[0].key).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}` : '';
      cards.push(card('Weight', `${round(known.at(-1).value, 1)} <small>${settings.weightUnit}${since ? `, ${since}` : ''}</small>`,
        known.length > 1 && dayChart({ days: weights, line: true, unit: settings.weightUnit, format: (v) => round(v, 1), summary: 'Tap or drag to read a day' })));
    }
    for (const [key, title, unit, goal] of [['water', 'Water', 'ml', settings.targets.drink], ['steps', 'Steps', 'steps', settings.targets.steps]]) {
      const days = measured(key), done = days.filter((d) => d.value !== undefined && d.key !== today());
      if (!done.length) continue;
      cards.push(card(title, `${kcal(mean(done.map((d) => d.value)))} <small>${unit} a day</small>`,
        dayChart({ days, goal: goal?.value, unit, format: kcal, summary: 'Tap or drag to read a day' }), `Average of ${plural(done.length, 'recorded day')}`));
    }
    const workouts = data.keys.flatMap((k) => data.body.get(k)?.workouts ?? []);
    if (workouts.length) {
      const types = new Map();
      for (const w of workouts) types.set(w.type, (types.get(w.type) ?? 0) + 1);
      cards.push(card('Workouts', `${workouts.length} <small>in ${state.n} days, ${kcal(workouts.reduce((n, w) => n + w.minutes, 0))} minutes in all</small>`, null,
        [...types].sort((a, b) => b[1] - a[1]).map(([t, c]) => `${esc(t)} ${c}`).join(' · ')));
      cards.at(-1).classList.add('last-pad');
    }
    return cards;
  }

  // The same numbers as the charts, for reading straight through.
  function table() {
    const lb = settings.weightUnit === 'lb';
    const rows = [...data.keys].reverse().filter((k) => data.byDay.has(k) || data.body.has(k)).map((k) => {
      const b = data.body.get(k) ?? {}, list = data.byDay.get(k);
      const cells = [list ? kcal(total(list, 'kcal').sum) : '', list ? round(total(list, 'protein').sum, 0) : '',
        b.water === undefined ? '' : kcal(b.water), b.steps === undefined ? '' : kcal(b.steps), b.weight === undefined ? '' : round(lb ? b.weight / KG_PER_LB : b.weight, 1)];
      return `<tr><th scope="row">${esc(dayName(k))}</th>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    });
    return make('details', `<summary>Day by day</summary><div class="table"><table><thead><tr><th scope="col">Day</th><th scope="col">kcal</th><th scope="col">Protein g</th><th scope="col">Water ml</th><th scope="col">Steps</th><th scope="col">Weight ${settings.weightUnit}</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table></div>`, 'group');
  }

  el.querySelector('.choices').onchange = (e) => { state.n = Number(e.target.value); refresh(); };
  el.querySelector('.period').onclick = (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const end = shift(state.end, Number(b.dataset.step) * state.n);
    state.end = end > today() ? today() : end;
    refresh();
  };
  push({ el, title: 'Trends', back: 'Done', onShow: refresh });
  refresh();
}
