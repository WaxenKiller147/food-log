// Reading a barcode: with the camera, from a photo, or by typing its number.
// Pictures are read on this device by the library in lib/ and never leave it.
import { push, make } from './sheet.js';

const FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE'];

let library;
function loadReader() {
  library ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'lib/zxing-reader.js';
    s.onerror = () => reject(new Error('The barcode reader failed to load'));
    s.onload = () => {
      const lib = window.ZXingWASM;
      // Without this the library would fetch its engine from the internet.
      const locateFile = (file) => new URL(`lib/${file}`, document.baseURI).href;
      lib.prepareZXingModule({ overrides: { locateFile }, fireImmediately: true }).then(() => resolve(lib), reject);
    };
    document.head.append(s);
  }).catch((err) => { library = undefined; throw err; });
  return library;
}

// ---------- Numbers ----------
// The last digit of every retail barcode is a check on the others.
const checks = (s) => [...s].reduce((sum, d, i) => sum + d * ((s.length - 1 - i) % 2 ? 3 : 1), 0) % 10 === 0;

// The short UPC-E form on small packs, written out in full.
function expandShort(s) {
  const [n, a, b, c, d, e, f, check] = s;
  const body = f <= '2' ? `${a}${b}${f}0000${c}${d}${e}` : f === '3' ? `${a}${b}${c}00000${d}${e}`
    : f === '4' ? `${a}${b}${c}${d}00000${e}` : `${a}${b}${c}${d}${e}0000${f}`;
  return n + body + check;
}

// One way of writing each barcode, or null if the number can't be right.
export function cleanCode(text, short = false) {
  const s = text.replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return null;
  if (s.length === 8) {
    if (!short && checks(s)) return s;
    const full = expandShort(s);
    return s[0] <= '1' && checks(full) ? `0${full}` : null;
  }
  if (!checks(s)) return null;
  return s.length === 12 ? `0${s}` : s.length === 14 && s[0] === '0' ? s.slice(1) : s;
}

async function readFrom(source, width, height, crop = [0, 0, width, height]) {
  const lib = await loadReader();
  const scale = Math.min(1, 1280 / crop[2]);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(crop[2] * scale);
  canvas.height = Math.round(crop[3] * scale);
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.drawImage(source, ...crop, 0, 0, canvas.width, canvas.height);
  const found = await lib.readBarcodes(pen.getImageData(0, 0, canvas.width, canvas.height), { formats: FORMATS, maxNumberOfSymbols: 1 });
  const hit = found.find((r) => r.isValid);
  return hit ? cleanCode(hit.text, hit.format === 'UPCE') : null;
}

// ---------- The screen ----------
// Calls onCode(code, view) once, with the camera already off.
export function openScanner(onCode) {
  const el = make('div', `
    <div class="scanner"><video playsinline muted></video><div class="aim" aria-hidden="true"></div></div>
    <p class="note live" role="status"></p>
    <label class="soft full photo" hidden>Take a photo instead<input type="file" accept="image/*" capture="environment"></label>
    <form novalidate autocomplete="off"><label class="stacked">Or type the number under the bars<input name="code" inputmode="numeric" maxlength="20" enterkeyhint="done"></label>
      <p class="error" role="alert" hidden></p>
      <button class="soft full" type="submit">Use this number</button></form>`, 'pad');
  const video = el.querySelector('video'), status = el.querySelector('.live'), form = el.querySelector('form');
  const photo = el.querySelector('.photo'), error = el.querySelector('.error');
  let run = 0, stream;

  function stop() {
    run++;
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
    video.srcObject = null;
  }
  const done = (code) => { stop(); onCode(code, view); };

  async function start() {
    stop();
    const turn = run;
    status.textContent = 'Starting the camera…';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (turn !== run) return s.getTracks().forEach((t) => t.stop()); // left meanwhile
      stream = s;
      video.srcObject = s;
      await video.play();
      await loadReader();
      if (turn !== run) return;
      status.textContent = 'Hold the pack about 15 cm away, with the bars inside the frame.';
      let last = null;
      while (turn === run) {
        const w = video.videoWidth, h = video.videoHeight;
        if (w && h) {
          // Only the part shown on screen.
          const cw = Math.min(w, (h * 4) / 3), ch = (cw * 3) / 4;
          const code = await readFrom(video, w, h, [(w - cw) / 2, (h - ch) / 2, cw, ch]);
          if (turn !== run) return;
          if (code && code === last) return done(code); // the same twice running, to be sure
          last = code ?? last;
        }
        await new Promise((r) => setTimeout(r, 60));
      }
    } catch (err) {
      if (turn !== run) return;
      stop();
      if (!['NotAllowedError', 'NotFoundError'].includes(err.name)) console.error(err);
      el.querySelector('.scanner').hidden = true;
      photo.hidden = false;
      status.textContent = err.name === 'NotAllowedError' ? 'The camera is turned off for this app. You can allow it in your phone’s settings, or use one of these.'
        : err.name === 'NotFoundError' ? 'No camera was found.' : 'The camera didn’t start. Use one of these instead.';
    }
  }

  photo.querySelector('input').onchange = async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    status.textContent = 'Reading the photo…';
    let code = null;
    try {
      const picture = await createImageBitmap(file);
      code = await readFrom(picture, picture.width, picture.height);
    } catch (err) { console.error(err); }
    if (!el.isConnected) return;
    if (code) done(code); else status.textContent = 'No barcode found in that photo. Try again closer up, or type the number.';
  };
  form.oninput = () => { error.hidden = true; };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const code = cleanCode(form.elements.code.value);
    if (code) return done(code);
    error.textContent = 'That isn’t a complete barcode number. Check each digit, including the small ones at the ends.';
    error.hidden = false;
    form.elements.code.focus();
  };

  // The phone turns the camera off when you switch apps, so start again on return.
  const onVisible = () => { if (!el.isConnected || el.hidden) return; if (document.hidden) stop(); else if (photo.hidden) start(); };
  document.addEventListener('visibilitychange', onVisible);
  const view = {
    el, title: 'Scan barcode',
    onShow: start,
    onHide: () => { stop(); if (!el.isConnected) document.removeEventListener('visibilitychange', onVisible); },
  };
  push(view);
  start();
}
