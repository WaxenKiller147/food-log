// Everything you record, kept in IndexedDB on this device. Nothing is ever sent anywhere.
//
// entries   One logged food. Keeps its own copy of the nutrients per 100 g, so past
//           days stay correct even if a food or recipe changes later.
//           { id, date: 'YYYY-MM-DD', meal, foodId, name, qty, unit, unitGrams, grams,
//             per100: {key: number}, partial?: [keys], noWeight?: true, at }
// foods     Your own foods and recipes.
//           { id, kind: 'food'|'recipe'|'supplement', name, per100, partial, noWeight, portions, form }
// days      { date, water (ml), weight (kg), steps, workouts: [{type, minutes}] }
// settings  { key, value } for `targets`, `favourites`, `weightUnit` and `avoid` (kinds of food not to suggest),
//           `barcodes` ({barcode: foodId}) and `lastBackup` (time).
//
// partial:  nutrients where part of a recipe has no figure, so the value is a minimum.
// noWeight: the food is only known per serving; one serving is stored as 100 "grams".

let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('food-log', 3);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      if (ev.oldVersion < 1) {
        const entries = db.createObjectStore('entries', { keyPath: 'id' });
        entries.createIndex('date', 'date');
        entries.createIndex('at', 'at');
      }
      if (ev.oldVersion < 2) {
        db.createObjectStore('foods', { keyPath: 'id' });
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (ev.oldVersion < 3) db.createObjectStore('days', { keyPath: 'date' });
    };
    req.onsuccess = () => {
      // Let a newer copy of the app upgrade the storage.
      req.result.onversionchange = () => { req.result.close(); dbPromise = undefined; };
      resolve(req.result);
    };
    req.onerror = () => { dbPromise = undefined; reject(req.error); };
  });
  return dbPromise;
}

async function write(store, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    action(tx.objectStore(store));
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

async function read(store, request) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = request(db.transaction(store).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ---------- Log entries ----------
export const saveEntries = (list) => write('entries', (s) => list.forEach((e) => s.put(e)));
export const deleteEntries = (ids) => write('entries', (s) => ids.forEach((id) => s.delete(id)));
export const entriesFor = async (date) =>
  (await read('entries', (s) => s.index('date').getAll(date))).sort((a, b) => a.at - b.at);

// The latest entry for each of the most recently logged foods, leaving out supplements.
export async function recentFoods(limit = 20) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const found = new Map();
    const req = db.transaction('entries').objectStore('entries').index('at').openCursor(null, 'prev');
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor || found.size >= limit) return resolve([...found.values()]);
      if (cursor.value.meal !== 'Supplements' && !found.has(cursor.value.foodId)) found.set(cursor.value.foodId, cursor.value);
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

// The last few days with something logged before `date`, newest first: [{date, entries}]
export async function daysBefore(date, limit = 14) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const days = [];
    const done = () => { days.forEach((d) => d.entries.sort((a, b) => a.at - b.at)); resolve(days); };
    const req = db.transaction('entries').objectStore('entries').index('date')
      .openCursor(IDBKeyRange.upperBound(date, true), 'prev');
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return done();
      if (days.at(-1)?.date !== cursor.key) {
        if (days.length === limit) return done();
        days.push({ date: cursor.key, entries: [] });
      }
      days.at(-1).entries.push(cursor.value);
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

// Everything logged from one day to another, both included.
export const entriesBetween = (from, to) => read('entries', (s) => s.index('date').getAll(IDBKeyRange.bound(from, to)));

// ---------- Your foods and recipes ----------
export const allFoods = () => read('foods', (s) => s.getAll());
export const saveFood = (food) => write('foods', (s) => s.put(food));
export const deleteFood = (id) => write('foods', (s) => s.delete(id));

// ---------- Water, weight, steps and workouts ----------
export const getDay = async (date) => (await read('days', (s) => s.get(date))) ?? { date };
export const saveDay = (day) => write('days', (s) => s.put(day));

export const daysBetween = (from, to) => read('days', (s) => s.getAll(IDBKeyRange.bound(from, to)));

// The latest weight before `date`: {date, weight}, or null.
export async function weightBefore(date) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction('days').objectStore('days').openCursor(IDBKeyRange.upperBound(date, true), 'prev');
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return resolve(null);
      if (cursor.value.weight !== undefined) return resolve({ date: cursor.key, weight: cursor.value.weight });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

// ---------- Backup ----------
export async function exportAll(made) {
  const [entries, foods, days, list] = await Promise.all(['entries', 'foods', 'days', 'settings'].map((name) => read(name, (s) => s.getAll())));
  return { app: 'food-log', version: 1, entries, foods, days, settings: { ...Object.fromEntries(list.map((x) => [x.key, x.value])), lastBackup: made } };
}
// Replaces everything, in one go: if any part fails, nothing changes.
export async function importAll(data) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['entries', 'foods', 'days', 'settings'], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
    for (const name of ['entries', 'foods', 'days']) {
      const s = tx.objectStore(name);
      s.clear();
      data[name].forEach((x) => s.put(x));
    }
    const s = tx.objectStore('settings');
    s.clear();
    Object.entries(data.settings).forEach(([key, value]) => s.put({ key, value }));
  });
}

// ---------- Settings ----------
export const settings = { targets: {}, favourites: [], weightUnit: 'kg', avoid: [], barcodes: {}, lastBackup: 0 };
export async function loadSettings() {
  for (const { key, value } of await read('settings', (s) => s.getAll())) settings[key] = value;
}
export async function setSetting(key, value) {
  await write('settings', (s) => s.put({ key, value }));
  settings[key] = value;
}
