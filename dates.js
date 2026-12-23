// Days are kept as 'YYYY-MM-DD' in the phone's own time zone.
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const shift = (k, days) => { const d = fromKey(k); d.setDate(d.getDate() + days); return dayKey(d); };
export const today = () => dayKey(new Date());

export function dayName(key) {
  if (key === today()) return 'Today';
  if (key === shift(today(), -1)) return 'Yesterday';
  if (key === shift(today(), 1)) return 'Tomorrow';
  const d = fromKey(key);
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year });
}

// The `n` days ending on `end`, oldest first.
export const daysEnding = (end, n) => Array.from({ length: n }, (_, i) => shift(end, i - n + 1));

export function mealForNow() {
  const h = new Date().getHours();
  return h >= 5 && h < 11 ? 'Breakfast' : h >= 11 && h < 16 ? 'Lunch' : h >= 17 && h < 22 ? 'Dinner' : 'Snacks';
}
