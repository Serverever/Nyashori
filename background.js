const SAME_VIEW_MS = 3 * 60 * 60 * 1000;
const CATALOG = 'https://shikimori.io';
const CATALOG_TTL_MS = 24 * 60 * 60 * 1000;
const STATUS = { anons: 'анонсировано', ongoing: 'выходит', released: 'вышел' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let busy = false;

async function api(path, tries) {
  tries = tries || 0;
  const r = await fetch(CATALOG + path);
  if (r.status === 429 && tries < 3) {
    await sleep(2500 * (tries + 1));
    return api(path, tries + 1);
  }
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function check() {
  if (busy) return;
  busy = true;
  try {
    const { catalog, news } = await chrome.storage.local.get({ catalog: {}, news: [] });
    const groups = new Map();
    Object.keys(catalog).forEach((key) => {
      const c = catalog[key];
      if (!c || c.missing || Date.now() - c.checkedAt < CATALOG_TTL_MS) return;
      if (!groups.has(c.id)) groups.set(c.id, []);
      groups.get(c.id).push(key);
    });

    for (const [id, keys] of groups) {
      const old = catalog[keys[0]];
      const a = await api('/api/animes/' + id);
      await sleep(400);
      const related = await api('/api/animes/' + id + '/related');
      await sleep(400);
      const seq = related.find((r) => r.relation === 'Sequel' && r.anime);
      const sequel = seq ? {
        name: seq.anime.russian || seq.anime.name,
        url: CATALOG + seq.anime.url,
        status: seq.anime.status
      } : null;
      const at = new Date().toISOString();
      const add = (text, url) => {
        if (!news.some((n) => n.titleId === id && n.text === text)) {
          news.push({ at, text, url, titleId: id });
        }
      };
      if (a.episodes_aired > old.aired) add(old.name + ': вышла серия ' + a.episodes_aired, old.url);
      if (a.status === 'released' && old.status !== 'released') add(old.name + ': сезон вышел полностью', old.url);
      if (sequel && (!old.sequel || sequel.status !== old.sequel.status)) {
        add('Продолжение: ' + sequel.name + ' — ' + (STATUS[sequel.status] || sequel.status), sequel.url);
      }
      const update = {
        episodes: a.episodes,
        aired: a.episodes_aired,
        status: a.status,
        nextAt: a.next_episode_at || null,
        sequel: sequel,
        checkedAt: Date.now()
      };
      keys.forEach((key) => Object.assign(catalog[key], update));
    }

    await chrome.storage.local.set({ catalog, news });
    chrome.action.setBadgeText({ text: news.length ? String(news.length) : '' });
  } catch (err) {
    console.warn('Каталог недоступен:', err.message);
  }
  busy = false;
}

// Единая точка записи просмотра: и из события, и из прогресса на 80%+
function addWatched(url, title, ep, duration, poster) {
  chrome.storage.local.get({ events: [] }, ({ events }) => {
    const now = Date.now();
    const key = ep === undefined ? null : ep;
    const dup = events.some((e) =>
      e.url === url && (e.episode ?? null) === key && now - new Date(e.at).getTime() < SAME_VIEW_MS
    );
    if (dup) return;
    events.push({
      url: url,
      title: title,
      duration: duration,
      episode: key,
      poster: poster || null,
      at: new Date(now).toISOString()
    });
    chrome.storage.local.set({ events });
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'catalog') check();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'check') {
    check().then(() => sendResponse(true));
    return true;
  }

  if (msg.type === 'progress' && sender.tab) {
    const url = msg.pageUrl || sender.tab.url;
    const title = msg.pageTitle || sender.tab.title;
    const ep = msg.episode === undefined ? null : msg.episode;

    chrome.storage.local.get({ positions: {} }, ({ positions }) => {
      const prev = positions[url];
      const fresh = prev && prev.ep === ep && Date.now() - prev.at < 6 * 3600 * 1000;
      if (fresh && prev.pct > msg.pct) return;
      positions[url] = {
        ep: ep,
        pct: msg.pct,
        sec: msg.sec || 0,
        at: Date.now(),
        title: title,
        duration: msg.duration,
        poster: msg.poster || (prev && prev.poster) || null
      };
      const keys = Object.keys(positions);
      if (keys.length > 500) {
        keys.sort((a, b) => positions[a].at - positions[b].at);
        keys.slice(0, keys.length - 500).forEach((k) => delete positions[k]);
      }
      chrome.storage.local.set({ positions });
    });

    if (msg.pct >= 80) addWatched(url, title, ep, msg.duration, msg.poster);
    return;
  }

  if (msg.type !== 'watched' || !sender.tab) return;
  addWatched(
    msg.pageUrl || sender.tab.url,
    msg.pageTitle || sender.tab.title,
    msg.episode,
    msg.duration,
    msg.poster
  );
});

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('hub.html') });
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('catalog', { periodInMinutes: 360 });
  check();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('catalog', { periodInMinutes: 360 });
  check();
});