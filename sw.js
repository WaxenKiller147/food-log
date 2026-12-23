// Keeps a complete copy of the app on the phone so it opens with no connection.
// tools/release.ps1 fills in the next two lines. Each release is stored whole, and
// each file is checked against its fingerprint, so old and new files never mix.
const VERSION = '7aa3845458a2';
const FILES = [
  ['app.js', 'aqp6g396KbIH3iuCnfkewSNJ8q5WDBHM8+1oL+6vtxg='],
  ['backup.js', 'BVjPb6ydvSMSZuWrjFdkWVVhk3iXQqIAbhsjGZ8+a/0='],
  ['body.js', '9g7HtPJGuvYJ4N2WtkQbnFJS4oaWOCC9mDDHKwJPHDk='],
  ['chart.js', 'UU4FIJMYQJG1IKrwA1BI2ji4YOKUKwo+qfN8pI29agk='],
  ['data/foods.json', 'z6rqhvtv9bUBlM7fK+1VXa5oev3+db4+qRLBvTM+AtY='],
  ['dates.js', 'TjlYO0m7wMU721ipO5T095UgfK40I25TTQn20alHJ50='],
  ['foods.js', 'RSsf5c/scEQeDoAE9YTmeADg3bCXNW5dDs/JBo70bws='],
  ['icons/icon-180.png', 'EG0sxKsNLvzwuhirH8bTOWg/riA7Q7sl74imWyFa1Hg='],
  ['icons/icon-192.png', '1qp4lxXXAzQePgy6JRgIuz3+7I6qWYwY0M7kX74dPZI='],
  ['icons/icon-512.png', 'SXfQTHsWIS+8h2pqB6awj6hqQjVC3A0EhA/u0PY+yug='],
  ['index.html', 'QmnW1a4YN10ehhahdNb7aE0TapY2DcuW/lYaSRruP14='],
  ['lib/LICENSES.txt', 'UtV5X/92yjnqctLwd+6qekky+79CyMczUH7/eG4dlJo='],
  ['lib/zxing_reader.wasm', 'mDVM1lPKRd2HVnPDSrSw6ZVnLz7adY1qt5oe2Ld4EfE='],
  ['lib/zxing-reader.js', 'RWonoQnPxgGWlfGd5jToqsnpKwuYR1cDbeRno8TzEFc='],
  ['manifest.webmanifest', 'BP0yJvuVn8eX31IyTZ2DeEELNX/rFlim7O8POdEDnaM='],
  ['nutrition.js', 'zsvxgBPXpKxak37dtRBeIU9F2Q5Wt6HuXyFdBQqIQek='],
  ['offline.js', 'Td7HedNaQ1wmFGNVgAY+QZcslnG7tHhdCVGseHfJmxM='],
  ['scan.js', 'ShsA1J0BTwuuq3tJ1eOjX1DehkQ4GnkqXnvS8UlvsQ4='],
  ['sheet.js', 'I8pNcD3ox83NsUVWnIxoSvXQkqhH0wJlybKq3fo9mBI='],
  ['store.js', 'tLakXnIt3+A8eYjKG5j/lq0eirqXMyrB5cMNLCTd4hg='],
  ['styles.css', 'wkPCR0MSwniT61Cc6K5a2oW4NM+NE15Zz8Gp+YgIluA='],
  ['suggest.js', '0+TB/pqLdYi3yfynXujHP1Fj1zQcG/hVgzJlUQScsqo='],
  ['trends.js', '2vTuKfVEMICdbUcSVM8S1Pnicpg1qWBOLwSoLriZUyQ='],
];

const CACHE = `food-log-${VERSION}`;

self.addEventListener('install', (ev) => ev.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(FILES.map(async ([path, hash]) => {
      const res = await fetch(path, { cache: 'reload', integrity: `sha256-${hash}` });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      await cache.put(path, res);
    }));
  } catch (err) { await caches.delete(CACHE); throw err; }
})()));

self.addEventListener('activate', (ev) => ev.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('food-log-') && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('message', (ev) => { if (ev.data === 'use-now') self.skipWaiting(); });

self.addEventListener('fetch', (ev) => {
  const { request } = ev;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(request.mode === 'navigate' ? 'index.html' : request, { ignoreSearch: true });
    return saved ?? fetch(request);
  })());
});
