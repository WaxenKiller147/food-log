// Offline copy, updates, and the hint for adding the app to the Home Screen.
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// Safari and the Home Screen app keep separate logs, so it matters which one is used.
export const installHint = () => (apple && !installed
  ? `<div class="group hint-card"><h3>Add this to your Home Screen first</h3>
      <p>Tap Safari’s Share button, then “Add to Home Screen”. Open it from there and log your food there. Anything you log here in Safari stays in Safari.</p></div>` : '');

export async function startOffline(toast) {
  // While building the app on the PC, an offline copy would hide changes. Add ?offline to try it there.
  if (!('serviceWorker' in navigator) || (location.protocol !== 'https:' && !location.search.includes('offline'))) return;
  const sw = navigator.serviceWorker;
  const updating = Boolean(sw.controller); // an offline copy is already in use
  let reloaded = false;
  sw.addEventListener('controllerchange', () => { if (updating && !reloaded) { reloaded = true; location.reload(); } });

  const reg = await sw.register('sw.js', { updateViaCache: 'none' });
  const offer = (worker) => toast('A new version is ready', async () => worker.postMessage('use-now'), 'Update');
  if (reg.waiting && updating) offer(reg.waiting);
  const watch = (worker) => worker?.addEventListener('statechange', () => {
    if (worker.state === 'installed' && updating) offer(worker);
    if (worker.state === 'activated' && !updating) toast('Ready to use offline');
  });
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); });
}
