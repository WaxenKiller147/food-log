// One small chart: a value per day, as bars or a line, with an optional target.
// Tap, drag or use the arrow keys to read any day.
import { round } from './nutrition.js';
import { dayName, fromKey, today } from './dates.js';

// A round number at or above `max` that splits evenly in two.
function niceTop(max) {
  if (!(max > 0)) return 1;
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((s) => s * unit).find((v) => v >= max * 0.999);
}
const tick = (v) => (v >= 10000 ? `${round(v / 1000, 1)}K` : round(v, v < 1 ? 2 : v < 10 ? 1 : 0));

// options: { days: [{key, value}], line, goal, unit, format(value), summary }
// `value` is undefined for days with nothing recorded. `summary` shows until a day is picked.
export function dayChart({ days, line = false, goal, unit, format, summary }) {
  const values = days.map((d) => d.value).filter((v) => v !== undefined);
  let low = 0, top;
  if (line) {
    // Weight moves a little around a large number, so this axis doesn't start at zero.
    const min = Math.min(...values), max = Math.max(...values);
    const step = Math.max(1, Math.ceil((max - min) / 2 + 0.2));
    low = Math.floor(min - 0.1);
    top = low + step * 2;
    while (top < max) top += 2;
  } else top = niceTop(Math.max(goal ?? 0, ...values));
  const y = (v) => ((v - low) / (top - low)) * 100;
  const x = (i) => ((i + 0.5) / days.length) * 100;

  const el = document.createElement('div');
  el.className = 'chart';
  const every = days.length > 10 ? 7 : 1;
  const labels = days.map((d, i) => {
    if ((days.length - 1 - i) % every) return '';
    const date = fromKey(d.key);
    return `<span style="left:${x(i)}%">${every === 1 ? date.toLocaleDateString(undefined, { weekday: 'short' }) : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>`;
  }).join('');
  const points = days.map((d, i) => (d.value === undefined ? null : [x(i), 100 - y(d.value), i])).filter(Boolean);
  const dots = points.length <= 10 ? points : points.slice(-1);
  const marks = line
    ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${points.map((p) => `${p[0]},${p[1]}`).join(' ')}"/></svg>
       ${dots.map((p) => `<i class="dot" style="left:${p[0]}%;top:${p[1]}%"></i>`).join('')}`
    : days.map((d, i) => (d.value ? `<i class="bar${d.key === today() ? ' sofar' : ''}" data-i="${i}" style="left:${x(i)}%;height:${y(d.value)}%;width:min(${70 / days.length}%, 1.5rem)"></i>` : '')).join('');
  el.innerHTML = `<p class="readout" aria-live="polite"></p>
    <div class="plot${goal ? ' has-goal' : ''}">
      <div class="area" tabindex="0" role="group">
        ${[low, (low + top) / 2, top].map((v) => `<b style="bottom:${y(v)}%"><span>${tick(v)}</span></b>`).join('')}
        ${marks}${goal ? `<em style="bottom:${y(goal)}%"><span>Target<br>${tick(goal)}</span></em>` : ''}<u hidden></u>
      </div>
      <div class="days${every > 1 ? ' weeks' : ''}">${labels}</div>
    </div>`;

  const area = el.querySelector('.area'), readout = el.querySelector('.readout'), cursor = el.querySelector('u');
  area.setAttribute('aria-label', `${days.length} days in ${unit}. Use the arrow keys to read each day.`);
  readout.textContent = summary;
  let at = null;
  const pick = (i) => {
    if (at !== null) area.querySelector(`.bar[data-i="${at}"]`)?.classList.remove('picked');
    at = i;
    cursor.hidden = i === null;
    if (i === null) { readout.textContent = summary; return; }
    area.querySelector(`.bar[data-i="${i}"]`)?.classList.add('picked');
    cursor.style.left = `${x(i)}%`;
    const strong = document.createElement('strong');
    strong.textContent = days[i].value === undefined ? 'Nothing logged' : `${format(days[i].value)} ${unit}`;
    readout.replaceChildren(strong, ` ${dayName(days[i].key)}${days[i].key === today() && !line ? ' so far' : ''}`);
  };
  const point = (ev) => {
    const box = area.getBoundingClientRect();
    pick(Math.max(0, Math.min(days.length - 1, Math.floor(((ev.clientX - box.left) / box.width) * days.length))));
  };
  area.onpointerdown = point;
  area.onpointermove = point;
  area.onpointerleave = (ev) => { if (ev.pointerType === 'mouse') pick(null); };
  area.onblur = () => pick(null);
  area.onkeydown = (ev) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (!move) return;
    ev.preventDefault();
    pick(at === null ? days.length - 1 : Math.max(0, Math.min(days.length - 1, at + move)));
  };
  return el;
}
