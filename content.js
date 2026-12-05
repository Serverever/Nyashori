function alive() {
  try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch (e) { return false; }
}

function send(msg) {
  if (!alive()) return false;
  try { chrome.runtime.sendMessage(msg); return true; } catch (e) { return false; }
}

function storageGet(keys, cb) {
  if (!alive()) return;
  try { chrome.storage.local.get(keys, cb); } catch (e) {}
}

function storageSet(obj) {
  if (!alive()) return;
  try { chrome.storage.local.set(obj); } catch (e) {}
}

function detectEpisode() {
  const rx = /(?:серия|эпизод|episode|сер\.)\s*№?\s*(\d{1,4})/i;
  const nodes = document.querySelectorAll(
    '[class*="active"],[class*="current"],[class*="selected"],[aria-current="true"],[class*="playing"]'
  );
  for (const el of nodes) {
    if (el.querySelector('video')) continue;
    const t = (el.textContent || '').trim();
    if (!t || t.length > 40) continue;
    const m = t.match(rx);
    if (m) return Number(m[1]);
  }
  try {
    const u = new URL(location.href);
    for (const k of ['episode', 'ep', 'seria', 'series', 'seriya']) {
      const v = u.searchParams.get(k);
      if (v && /^\d+$/.test(v)) return Number(v);
    }
  } catch (err) {}
  const c = ctx();
  const t2 = c.title || '';
  let mt = t2.match(/(\d{1,4})\s*(?:серия|эпизод)/i);
  if (mt) return Number(mt[1]);
  mt = t2.match(rx);
  if (mt) return Number(mt[1]);
  return null;
}

function pageImage() {
  const m = document.querySelector('meta[property="og:image"]') ||
            document.querySelector('meta[name="twitter:image"]') ||
            document.querySelector('meta[itemprop="image"]');
  if (!m) return null;
  const v = (m.getAttribute('content') || '').trim();
  if (!v) return null;
  try { return new URL(v, location.href).href; } catch (err) { return null; }
}

function ctx() {
  let title = document.title || '';
  let url = location.href;
  try {
    if (window.opener && !window.opener.closed && window.opener.document) {
      const t = window.opener.document.title || '';
      if (t && t.length > title.length) title = t;
      const u = window.opener.location.href;
      if (u && u !== url) url = u;
    }
  } catch (e) {}
  return { title: title, url: url };
}

let lastSent = 0;

function sendNow(v) {
  if (!v.duration || v.duration < 300) return;
  const p = Math.round(v.currentTime / v.duration * 100);
  if (p < 3) return;
  const c = ctx();
  send({
    type: 'progress',
    pct: p,
    sec: Math.round(v.currentTime),
    duration: Math.round(v.duration),
    episode: detectEpisode(),
    poster: pageImage(),
    pageTitle: c.title,
    pageUrl: c.url
  });
}

function sendProgress(v) {
  const now = Date.now();
  if (now - lastSent < 30000) return;
  lastSent = now;
  sendNow(v);
}

function sendWatched(v) {
  if (!v.duration || v.duration < 300) return;
  if (v.dataset.hubDone === v.currentSrc) return;
  v.dataset.hubDone = v.currentSrc;
  const c = ctx();
  send({
    type: 'watched',
    duration: Math.round(v.duration),
    episode: detectEpisode(),
    poster: pageImage(),
    pageTitle: c.title,
    pageUrl: c.url
  });
}

document.addEventListener('pause', (e) => {
  if (e.target instanceof HTMLVideoElement) sendNow(e.target);
}, true);

document.addEventListener('ended', (e) => {
  if (e.target instanceof HTMLVideoElement) sendWatched(e.target);
}, true);

window.addEventListener('pagehide', () => {
  const v = document.querySelector('video');
  if (v) sendNow(v);
});

document.addEventListener('timeupdate', (e) => {
  const v = e.target;
  if (!(v instanceof HTMLVideoElement)) return;
  if (!v.duration || v.duration < 300) return;
  sendProgress(v);
  if (v.currentTime / v.duration >= 0.8) sendWatched(v);
}, true);

function applySeek() {
  storageGet({ pendingSeek: null }, ({ pendingSeek }) => {
    if (!pendingSeek || !pendingSeek.sec) return;
    const here = location.href.split('#')[0];
    const want = (pendingSeek.url || '').split('#')[0];
    if (here !== want) return;
    let tries = 0;
    const timer = setInterval(() => {
      if (!alive()) { clearInterval(timer); return; }
      const v = document.querySelector('video');
      tries += 1;
      if (v && v.duration && v.duration > 300) {
        clearInterval(timer);
        v.currentTime = Math.min(pendingSeek.sec, v.duration - 5);
        const pr = v.play();
        if (pr && pr.catch) pr.catch(() => {});
        storageSet({ pendingSeek: null });
      }
      if (tries > 40) clearInterval(timer);
    }, 500);
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applySeek);
else applySeek();