const VERSION = '1.8';
const SAME_VIEW_MS = 3 * 60 * 60 * 1000;
const CATALOG = 'https://shikimori.io';
const ANILIST = 'https://graphql.anilist.co';
const CATALOG_VERSION = 7;

const STATUS = { anons: 'анонсировано', ongoing: 'выходит', released: 'вышел' };
const RATING = { r_plus: '18+', rx: '18+', r: '16+', pg_13: '13+', pg: '6+', g: '0+' };
const ST = {
  watching: { label: 'смотрю', color: '#5b9dff' },
  paused: { label: 'отложено', color: '#ffb020' },
  dropped: { label: 'брошено', color: '#ff6b8a' },
  done: { label: 'просмотрено', color: '#3ddc97' }
};
const SITE_CATEGORY = {
  'jut.su': 'anime', 'jutsu.tv': 'anime',
  'aniliberty.top': 'anime', 'aniliberty.tv': 'anime',
  'animevost.org': 'anime', 'animego.me': 'anime', 'animego.org': 'anime', 'animego.gg': 'anime',
  'doramy.club': 'dorama', 'youtube.com': 'youtube'
};
const CAT_LABEL = { anime: 'Аниме', dorama: 'Дорамы', youtube: 'YouTube', other: 'Прочее' };
const CAT_COLOR = { anime: '#5b9dff', dorama: '#ff6b8a', youtube: '#ff4444', other: '#8b96a8' };
const ACCENTS = ['#5b9dff', '#9b6bff', '#ff6b8a', '#3ddc97', '#ffb020'];
const MARKS = ['#5b9dff', '#ffb020', '#ff6b8a', '#3ddc97', '#9b6bff', '#8b96a8'];
const PALETTE = ['#5b9dff', '#9b6bff', '#ff6b8a', '#3ddc97', '#ffb020', '#00c2d1', '#ff8f3f', '#c0d93a', '#8b96a8'];

const HENTAI_JOKES = [
  'Ты не извращенец. Ты исследователь.',
  'Насмотрелся? А теперь посмотри в глаза маме.',
  'Культурное обогащение идёт полным ходом.',
  'Ах ты маленький ценитель искусства.',
  'Сюжет тут второстепенен, но ты держишься.',
  'Глаза боятся, а рука тянется к следующей серии.',
  'Ты не смотришь, ты изучаешь жанровое разнообразие.',
  'Аниме для взрослых. Ты, судя по счётчику, уже взрослый.',
  'Тише, тут сюжет тоже есть. Где-то между кадрами.'
];

const PRO_PUB = 'PLACEHOLDER';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  events: [], notes: {}, tags: {}, catalog: {}, news: [], sites: {}, status: {},
  icons: {}, marks: {}, imported: {}, shiki: {}, skin: {}, positions: {},
  covers: {}, posterOk: {}, favs: {},
  proKey: '', proOk: false, showStats: true,
  error: '', grid: false, theme: 'dark', accent: ACCENTS[0],
  q: '', sort: 'last', sortDir: 'desc', appName: 'Nyashori',
  stats: false, newsOpen: false,
  pinned: false, filtersOpen: false, dev: false, cols: 6,
  statusFilter: 'watching', catFilter: 'all', noGenre: false, favOnly: false,
  cats: { anime: true, dorama: false, youtube: false, other: false },
  genres: []
};
let busy = false;

function b64uToBytes(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = t.length % 4 ? '='.repeat(4 - t.length % 4) : '';
  return Uint8Array.from(atob(t + pad), (c) => c.charCodeAt(0));
}

function pubReady() {
  return PRO_PUB && PRO_PUB !== 'PLACEHOLDER' && PRO_PUB.length > 40;
}

async function verifyKey(k) {
  const v = (k || '').trim();
  if (!v) return false;
  if (!pubReady()) return /^AH[-.][A-Za-z0-9._-]{4,}$/.test(v);
  const parts = v.split('.');
  if (parts.length !== 3 || parts[0] !== 'AH') return false;
  try {
    const pub = await crypto.subtle.importKey(
      'spki', b64uToBytes(PRO_PUB),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, pub,
      b64uToBytes(parts[2]), new TextEncoder().encode(parts[1])
    );
  } catch (e) { return false; }
}

function isPro() { return !!state.proOk; }

function proRole() {
  const p = (state.proKey || '').trim().split('.');
  if (state.proOk && p.length === 3) return p[1].toLowerCase();
  return state.proOk ? 'активен' : '';
}

function applyStatsVisibility() {
  const b = document.getElementById('stats');
  if (!b) return;
  const on = isPro() && state.showStats;
  b.style.display = on ? '' : 'none';
  if (!on) {
    state.stats = false;
    const page = document.getElementById('statsPage');
    if (page) page.classList.add('hidden');
  }
}

function showError(msg) {
  const box = document.getElementById('news');
  if (!box) return;
  box.innerHTML = '';
  const p = document.createElement('p');
  p.style.color = '#ff8a8a';
  p.textContent = 'Ошибка: ' + msg;
  box.appendChild(p);
}
window.addEventListener('error', (e) => showError(e.message));
window.addEventListener('unhandledrejection', (e) => showError(String(e.reason)));

function libRule(t) {
  const parts = t.split('|').map((s) => s.trim());
  if (parts.length >= 3 && /AniLiberty/i.test(parts[parts.length - 1])) {
    const m = parts[0].match(/^Эпизод\s+(\d+)/i);
    return m ? { name: parts[parts.length - 2], season: null, episode: Number(m[1]) } : null;
  }
  return null;
}

const RULES = {
  'jut.su': (t) => {
    if (!t.includes('серия')) return null;
    const m = t.match(/^Смотреть\s+(.+?)(?:\s+(\d+)\s+сезон)?\s+(\d+)\s+серия/i);
    if (!m) return null;
    return {
      name: m[1].replace(/[\s\-–—:.]+$/, ''),
      season: m[2] ? Number(m[2]) : null,
      episode: Number(m[3])
    };
  },
  'jutsu.tv': (t) => {
    const m = t.match(/^(.+?)\s+смотреть все серии/i);
    return m ? { name: m[1], season: null, episode: null } : null;
  },
  'aniliberty.top': libRule,
  'aniliberty.tv': libRule,
  'animevost.org': (t) => {
    const m = t.match(/^(.+?)\s*\[/);
    return m ? { name: m[1].trim(), season: null, episode: null } : null;
  },
  'animego.me': (t) => {
    const m = t.match(/«(.+?)»/);
    return m ? { name: m[1], season: null, episode: null } : null;
  },
  'animego.org': (t) => {
    const m = t.match(/«(.+?)»/);
    return m ? { name: m[1], season: null, episode: null } : null;
  },
  'animego.gg': (t) => {
    const m = t.match(/«(.+?)»/);
    return m ? { name: m[1], season: null, episode: null } : null;
  }
};

function parse(e, h) {
  const t = (e.title || '').trim();
  const rule = RULES[h];
  if (rule) {
    const p = rule(t);
    if (p) return Object.assign({ raw: false }, p);
  }
  const g1 = t.match(/^Смотреть аниме\s*«(.+?)»/i);
  if (g1) return { name: g1[1], season: null, episode: null, raw: false };
  const g2 = t.match(/^(.+?)(?:\s+(\d+)\s+сезон)?\s+(\d+)\s+серия/i);
  if (g2) {
    const name = g2[1]
      .replace(/^смотреть\s+/i, '')
      .replace(/\s+смотреть.*$/i, '')
      .replace(/[\s\-–—:.]+$/, '')
      .trim();
    return { name: name, season: g2[2] ? Number(g2[2]) : null, episode: Number(g2[3]), raw: false };
  }
  const m = t.match(/^(.+?)\s+смотреть/i);
  if (m) return { name: m[1], season: null, episode: null, raw: false };
  return { name: t || e.url, season: null, episode: null, raw: true };
}

function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (err) { return ''; }
}
function category(h) { return state.sites[h] || SITE_CATEGORY[h] || 'other'; }
function typing() {
  const a = document.activeElement;
  return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
}
function titleOf(t, c) { return (c && c.name) || t.key; }

function build() {
  const titles = new Map();
  state.events.slice().sort((a, b) => new Date(a.at) - new Date(b.at)).forEach((e) => {
    const h = host(e.url);
    const p = parse(e, h);
    const name = p.name + (p.season ? ' — сезон ' + p.season : '');
    const c = state.catalog[name];
    const group = c && !c.missing ? 'id:' + c.id : 'name:' + name;
    const t = titles.get(group) || {
      key: name, name: p.name, season: p.season, parsed: !p.raw,
      names: new Set(), sources: new Set(), hosts: new Set(), urls: new Set(),
      episodes: new Map(), last: null, lastWatch: null, minutes: 0,
      pagePoster: null, partial: null
    };
    titles.set(group, t);
    t.names.add(name);
    if (h) { t.sources.add(h); t.hosts.add(h); }
    t.urls.add(e.url);
    if (e.poster) t.pagePoster = e.poster;
    if (!e.collected) t.lastWatch = e;

    const epNum = (p.episode !== null && p.episode !== undefined) ? p.episode : e.episode;
    const ep = (epNum !== null && epNum !== undefined) ? epNum : e.url;
    const views = t.episodes.get(ep) || [];
    const at = new Date(e.at).getTime();
    if (!views.length || at - views[views.length - 1] >= SAME_VIEW_MS) {
      views.push(at);
      t.minutes += (e.duration || 0) / 60;
    }
    t.episodes.set(ep, views);
    t.last = e;
  });

  Object.keys(state.imported).forEach((name) => {
    const imp = state.imported[name];
    const exists = [...titles.values()].some((t) => t.names.has(name));
    if (exists) return;
    const t = {
      key: name, name: name, season: null, parsed: true,
      names: new Set([name]), sources: new Set(['shikimori.io']), hosts: new Set(), urls: new Set(),
      episodes: new Map(), last: { at: imp.at, url: imp.url || CATALOG, title: name },
      lastWatch: null, minutes: 0, pagePoster: null, partial: null, imported: true
    };
    const n = imp.episodes || 0;
    for (let i = 1; i <= n; i++) t.episodes.set(i, [new Date(imp.at).getTime()]);
    titles.set('name:' + name, t);
  });

  Object.keys(state.positions || {}).forEach((url) => {
    const p = state.positions[url];
    if (!p) return;
    for (const t of titles.values()) {
      if (!t.urls.has(url)) continue;
      if (!t.partial || p.at > t.partial.at) {
        t.partial = { ep: p.ep, pct: p.pct, sec: p.sec || 0, at: p.at };
      }
      break;
    }
  });

  return [...titles.values()].sort((a, b) => new Date(b.last.at) - new Date(a.last.at));
}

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

async function anilistFull(name, idMal) {
  const q = idMal
    ? 'query($m:Int){Media(idMal:$m,type:ANIME){coverImage{extraLarge large} genres isAdult}}'
    : 'query($s:String){Media(search:$s,type:ANIME){coverImage{extraLarge large} genres isAdult}}';
  const body = { query: q, variables: idMal ? { m: Number(idMal) } : { s: name } };
  const r = await fetch(ANILIST, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) return null;
  const j = await r.json();
  const m = j && j.data && j.data.Media;
  if (!m) return null;
  return {
    cover: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || null,
    genres: m.genres || [],
    adult: !!m.isAdult
  };
}

async function lookup(t) {
  const query = t.name + (t.season && t.season > 1 ? ' ' + t.season : '');
  const found = await api('/api/animes?limit=1&search=' + encodeURIComponent(query));
  let base = { missing: true, genres: [], cover: null };
  let sequel = null;
  if (found.length) {
    await sleep(300);
    const a = await api('/api/animes/' + found[0].id);
    base = {
      id: a.id,
      name: a.russian || a.name,
      url: CATALOG + a.url,
      preview: (a.image && a.image.preview) || null,
      original: (a.image && a.image.original) || null,
      genres: (a.genres || []).map((g) => g.russian || g.name),
      rating: a.rating || null,
      episodes: a.episodes,
      aired: a.episodes_aired,
      status: a.status,
      nextAt: a.next_episode_at || null,
      cover: null
    };
    try {
      await sleep(300);
      const related = await api('/api/animes/' + a.id + '/related');
      const seq = related.find((r) => r.relation === 'Sequel' && r.anime);
      if (seq) {
        sequel = {
          name: seq.anime.russian || seq.anime.name,
          url: CATALOG + seq.anime.url,
          status: seq.anime.status
        };
      }
    } catch (err) {}
  }
  if (!base.cover) {
    try {
      const al = await anilistFull(base.name || t.name, base.id || null);
      if (al) {
        base.cover = al.cover;
        if (!base.genres.length) base.genres = al.genres;
        if (al.adult && !base.rating) base.rating = 'r_plus';
      }
    } catch (err) {}
  }
  return Object.assign(base, { sequel: sequel, checkedAt: Date.now(), v: CATALOG_VERSION });
}

function totalOf(t, c) {
  if (c && !c.missing && c.episodes) return c.episodes;
  const imp = state.imported[t.key];
  if (imp && imp.total) return imp.total;
  return null;
}

function progress(t, c) {
  const mmss = (s) => {
    if (!s) return '';
    const m = Math.floor(s / 60);
    const r = Math.round(s % 60);
    return m + ':' + String(r).padStart(2, '0');
  };
  const nums = [...t.episodes.keys()].filter((k) => typeof k === 'number');
  const last = nums.length ? Math.max(...nums) : 0;
  const total = totalOf(t, c);
  const p = t.partial;
  const live = (p && p.pct < 99 && (p.ep === null || p.ep >= last)) ? p : null;
  const tm = live && live.sec ? ' · ' + mmss(live.sec) : '';
  const tail = live ? tm + ' · ' + live.pct + '%' : '';

  if (!nums.length) {
    if (live) return 'серия ' + (live.ep === null ? '?' : live.ep) + tail;
    return t.episodes.size ? 'серия отмечена' : '—';
  }

  let base;
  if (!total) {
    base = String(last);
  } else if (c && c.status === 'released' && last >= total) {
    base = 'сезон просмотрен (' + total + ')';
  } else if (c && c.status === 'ongoing') {
    if (c.aired > last) {
      base = last + ' из ' + total + ' · есть новая (вышло ' + c.aired + ')';
    } else {
      const next = c.nextAt ? ' · следующая ' + new Date(c.nextAt).toLocaleDateString() : '';
      base = last + ' из ' + total + ' · догнал' + next;
    }
  } else if (last >= total) {
    base = 'сезон просмотрен (' + total + ')';
  } else {
    base = last + ' из ' + total;
  }
  return base + tail;
}

function shortProgress(t, c) {
  const p = progress(t, c);
  return p === '—' ? '—' : p.split(' · ')[0].replace(' из ', '/');
}

function pct(t, c) {
  const nums = [...t.episodes.keys()].filter((k) => typeof k === 'number');
  const last = nums.length ? Math.max(...nums) : 0;
  const total = totalOf(t, c);
  const p = t.partial;
  const live = (p && p.pct < 99 && (p.ep === null || p.ep >= last)) ? p : null;
  if (total) {
    let done = last;
    if (live && live.ep === last) done = Math.max(0, last - 1 + live.pct / 100);
    return Math.min(100, Math.round(done / total * 100));
  }
  if (live) return Math.min(99, live.pct);
  return 0;
}

function genresOf(t) {
  const c = state.catalog[t.key];
  const imp = state.imported[t.key];
  return [...new Set([].concat(
    (c && c.genres) || [],
    (imp && imp.genres) || [],
    state.tags[t.key] || []
  ))];
}

function ratingOf(t) {
  const c = state.catalog[t.key];
  if (c && c.rating) return c.rating;
  const imp = state.imported[t.key];
  if (imp && imp.rating) return imp.rating;
  return null;
}

function statusOf(t, c) {
  const own = state.status[t.key];
  if (own) return own;
  const imp = state.imported[t.key];
  if (imp && imp.status) return imp.status;
  const total = totalOf(t, c);
  if (total && total > 1) {
    const nums = [...t.episodes.keys()].filter((k) => typeof k === 'number');
    if (nums.length && Math.max(...nums) >= total) return 'done';
  }
  return 'watching';
}

function fmtTime(min) {
  if (!min) return '0 мин';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? h + ' ч ' + m + ' мин' : m + ' мин';
}

function pick(arr, seed) {
  let s = 0;
  for (let i = 0; i < seed.length; i++) s += seed.charCodeAt(i);
  return arr[s % arr.length];
}

function jokeFor(t, c) {
  const r = ratingOf(t);
  if (r === 'r_plus' || r === 'rx') return pick(HENTAI_JOKES, t.key);

  const st = statusOf(t, c);
  const p = pct(t, c);
  const seed = t.key;
  const eps = [...t.episodes.keys()].filter((k) => typeof k === 'number');
  const last = eps.length ? Math.max(...eps) : 0;

  if (st === 'done') return pick(['Просмотрено. Теперь можно спорить о финале.', 'Сезон закрыт. На полке на одну историю больше.', 'Досмотрено. Осталось только пересмотреть.'], seed);
  if (st === 'paused') return pick(['Отложено. Оно подождёт, оно привыкло.', 'Пауза. Главное — помнить, где остановился.', 'Отложено на потом. Потом уже близко.'], seed);
  if (st === 'dropped') return pick(['Брошено. Иногда это мудрее, чем досмотреть.', 'Не зашло — и это нормально.', 'Брошено без сожалений.'], seed);
  if (p === 0) {
    if (last >= 3) return pick(['Уже ' + last + ' серий позади. Обратной дороги нет.', 'Счётчик растёт, а ты всё ещё здесь.', last + ' серий — это уже не случайность.'], seed);
    if (last > 0) return pick(['Начало положено. Дальше обычно легче.', 'Первые серии — самые честные.'], seed);
    return pick(['Ещё не распробовал.', 'Открыто, но не начато. Классика.', 'Знакомство состоялось, разговор впереди.'], seed);
  }
  if (p < 30) return pick(['Начало положено. Дальше обычно легче.', 'Первые серии — самые честные.'], seed);
  if (p < 70) return pick(['Середина. Самое опасное место: можно застрять.', 'Уже затянуло, но выйти ещё можно.'], seed);
  return pick(['Финиш близко. Осталось чуть-чуть.', 'Ещё пара серий — и в статистику.'], seed);
}

function actionLabel(t, c) {
  const st = statusOf(t, c);
  if (st === 'done') return 'пересмотреть';
  if (st === 'paused') return 'продолжить';
  if (st === 'dropped') return 'вернуться';
  return pct(t, c) > 0 ? 'продолжить' : 'смотреть';
}

function enabled(t) {
  if (t.imported) return true;
  return [...t.hosts].some((h) => {
    const cat = category(h);
    if ((cat === 'youtube' || cat === 'dorama') && !isPro()) return false;
    return state.cats[cat];
  });
}
function markOf(t) { return state.marks[t.key] || null; }

function linkCell(row, text, url) {
  const cell = row.insertCell();
  if (!url) { cell.textContent = text; return; }
  const a = document.createElement('a');
  a.href = url; a.textContent = text; a.target = '_blank';
  a.addEventListener('click', (ev) => ev.stopPropagation());
  cell.appendChild(a);
}

function renderNews() {
  const box = document.getElementById('news');
  if (!box) return;
  box.innerHTML = '';
  if (state.events.length || Object.keys(state.imported).length) return;
  const h = document.createElement('h3');
  h.textContent = 'С чего начать';
  box.appendChild(h);
  [
    'Откройте любую серию на сайте, где смотрите аниме, и досмотрите её до конца — запись появится здесь сама.',
    'Ничего настраивать не нужно: расширение ловит плеер на любом сайте.',
    'Список из Shikimori подтягивается в разделе «Shikimori» в настройках.'
  ].forEach((line) => {
    const p = document.createElement('p');
    p.textContent = line;
    box.appendChild(p);
  });
}

function renderNewsBadge() {
  const b = document.getElementById('newsBtn');
  if (!b) return;
  b.textContent = state.news.length ? 'Новости (' + state.news.length + ')' : 'Новости';
  b.className = state.news.length ? 'on' : '';
}

function renderNewsPage() {
  const page = document.getElementById('newsPage');
  if (!page) return;
  if (!state.newsOpen) { page.classList.add('hidden'); return; }
  page.classList.remove('hidden');
  page.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'head';
  const h2 = document.createElement('h2');
  h2.textContent = 'Новости';
  const grow = document.createElement('span');
  grow.className = 'grow';
  const close = document.createElement('button');
  close.textContent = 'Закрыть';
  close.addEventListener('click', () => { state.newsOpen = false; render(); });
  head.append(h2, grow, close);
  page.appendChild(head);

  if (!state.news.length) {
    const p = document.createElement('p');
    p.className = 'joke';
    p.textContent = 'Пока пусто. Здесь появятся новые серии, закрытые сезоны и анонсы продолжений.';
    page.appendChild(p);
    return;
  }

  const list = document.createElement('div');
  list.className = 'top3';
  state.news.slice().reverse().forEach((n) => {
    const row = document.createElement('div');
    const d = document.createElement('span');
    d.className = 'tm';
    d.textContent = new Date(n.at).toLocaleDateString();
    const a = document.createElement('a');
    a.href = n.url;
    a.textContent = n.text;
    a.target = '_blank';
    a.style.flex = '1';
    row.append(d, a);
    list.appendChild(row);
  });
  page.appendChild(list);

  const btn = document.createElement('button');
  btn.textContent = 'Прочитать все';
  btn.style.marginTop = '16px';
  btn.addEventListener('click', () => {
    state.news = [];
    chrome.storage.local.set({ news: [] });
    chrome.action.setBadgeText({ text: '' });
    render();
  });
  page.appendChild(btn);
}

function renderFilters(all) {
  const box = document.getElementById('filters');
  if (!box) return;
  box.innerHTML = '';

  const cats = [['all', 'Все']].concat(
    Object.keys(CAT_LABEL).filter((k) => {
      if (k === 'youtube' || k === 'dorama') return isPro() && state.cats[k];
      return state.cats[k];
    }).map((k) => [k, CAT_LABEL[k]])
  );
  cats.forEach(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'chip' + (state.catFilter === id ? ' on' : '');
    b.textContent = label;
    b.addEventListener('click', () => { state.catFilter = id; render(); });
    box.appendChild(b);
  });

  const sep1 = document.createElement('span');
  sep1.className = 'sep';
  box.appendChild(sep1);

  [['all', 'Все'], ['watching', 'Смотрю'], ['paused', 'Отложено'], ['dropped', 'Брошено'], ['done', 'Просмотрено']].forEach(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'chip' + (state.statusFilter === id ? ' on' : '');
    b.textContent = label;
    b.addEventListener('click', () => { state.statusFilter = id; render(); });
    box.appendChild(b);
  });

  const sep2 = document.createElement('span');
  sep2.className = 'sep';
  box.appendChild(sep2);

  const set = new Set();
  all.forEach((t) => genresOf(t).forEach((g) => set.add(g)));
  [...set].sort().forEach((g) => {
    const b = document.createElement('button');
    b.className = 'chip' + (state.genres.includes(g) ? ' on' : '');
    b.textContent = g;
    b.addEventListener('click', () => {
      state.genres = state.genres.includes(g)
        ? state.genres.filter((x) => x !== g)
        : state.genres.concat(g);
      render();
    });
    box.appendChild(b);
  });

  const sep3 = document.createElement('span');
  sep3.className = 'sep';
  box.appendChild(sep3);

  const nb = document.createElement('button');
  nb.className = 'chip' + (state.noGenre ? ' on' : '');
  nb.textContent = 'без жанра';
  nb.addEventListener('click', () => { state.noGenre = !state.noGenre; render(); });
  box.appendChild(nb);

  const sep4 = document.createElement('span');
  sep4.className = 'sep';
  box.appendChild(sep4);

  const fb = document.createElement('button');
  fb.className = 'chip' + (state.favOnly ? ' on' : '');
  fb.textContent = '★ избранное';
  fb.addEventListener('click', () => { state.favOnly = !state.favOnly; render(); });
  box.appendChild(fb);
}

function visible(all) {
  let list = all.filter(enabled);
  if (state.catFilter !== 'all') list = list.filter((t) => [...t.hosts].some((h) => category(h) === state.catFilter));
  if (state.statusFilter !== 'all') list = list.filter((t) => statusOf(t, state.catalog[t.key]) === state.statusFilter);
  if (state.genres.length) list = list.filter((t) => state.genres.every((g) => genresOf(t).includes(g)));
  if (state.noGenre) list = list.filter((t) => !genresOf(t).length);
  if (state.favOnly) list = list.filter((t) => state.favs[t.key]);

  const q = state.q.trim().toLowerCase();
  if (q) list = list.filter((t) => (t.key + ' ' + titleOf(t, state.catalog[t.key])).toLowerCase().includes(q));

  const dir = state.sortDir === 'asc' ? 1 : -1;
  const val = (t) => {
    if (state.sort === 'name') return titleOf(t, state.catalog[t.key]).toLowerCase();
    if (state.sort === 'prog') return pct(t, state.catalog[t.key]);
    if (state.sort === 'time') return t.minutes;
    return new Date((t.lastWatch || t.last).at).getTime();
  };
  list = list.slice().sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (typeof x === 'string') return x.localeCompare(y, 'ru') * dir;
    return (x - y) * dir;
  });
  return list;
}

function renderList(titles) {
  const table = document.getElementById('list');
  if (!table) return;
  table.innerHTML = '';
  if (!titles.length) return;
  const head = table.insertRow();
  ['Тайтл', 'Статус', 'Прогресс', 'Пересмотров', 'Когда', 'Источник', 'Категория', 'В каталоге', 'Продолжение', 'Заметка'].forEach((h) => {
    const th = document.createElement('th'); th.textContent = h; head.appendChild(th);
  });
  titles.forEach((t) => {
    const c = state.catalog[t.key];
    const st = ST[statusOf(t, c)];
    const rewatches = [...t.episodes.values()].reduce((s, v) => s + v.length - 1, 0);
    const row = table.insertRow();
    row.style.cursor = 'pointer';
    const mk = markOf(t);
    if (mk) row.style.boxShadow = 'inset 3px 0 0 ' + mk;
    row.addEventListener('click', () => openCard(t, c));
    row.insertCell().textContent = t.key;

    const sc = row.insertCell();
    const sb = document.createElement('span');
    sb.textContent = st.label;
    sb.style.color = st.color;
    sb.style.fontWeight = '600';
    sc.appendChild(sb);

    row.insertCell().textContent = progress(t, c);
    row.insertCell().textContent = rewatches;
    row.insertCell().textContent = new Date((t.lastWatch || t.last).at).toLocaleString();
    linkCell(row, [...t.sources].join(', ') || 'открыть', t.last.url);

    const cell = row.insertCell();
    const h = [...t.hosts][0] || '';
    if (SITE_CATEGORY[h]) cell.textContent = CAT_LABEL[category(h)];
    else {
      const sel = document.createElement('select');
      Object.keys(CAT_LABEL).forEach((id) => {
        const o = document.createElement('option');
        o.value = id; o.textContent = CAT_LABEL[id];
        if (category(h) === id) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener('click', (ev) => ev.stopPropagation());
      sel.addEventListener('change', () => {
        state.sites[h] = sel.value;
        chrome.storage.local.set({ sites: state.sites });
        render();
      });
      cell.appendChild(sel);
    }

    if (!c) linkCell(row, t.parsed ? 'ищу…' : '—');
    else if (c.missing) linkCell(row, 'не найден');
    else linkCell(row, c.name, c.url);

    if (c && c.sequel) linkCell(row, c.sequel.name + ' — ' + (STATUS[c.sequel.status] || c.sequel.status), c.sequel.url);
    else linkCell(row, c && !c.missing ? 'нет' : '');

    const nc = row.insertCell();
    const nb = document.createElement('button');
    const noteKey = [...t.names].find((n) => state.notes[n]) || t.key;
    nb.textContent = state.notes[noteKey] ? '✎ есть' : '✎';
    nb.style.cssText = 'padding:3px 9px;font-size:12px';
    nb.addEventListener('click', (ev) => { ev.stopPropagation(); openCard(t, c); });
    nc.appendChild(nb);
  });
}

function posterUrls(t, c) {
  const bad = (u) => /404|placeholder|noimage|no_image|stub|not[-_]?found/i.test(u);
  const out = [];
  const add = (u) => { if (u && !bad(u)) out.push(u); };

  if (state.icons[t.key]) add(state.icons[t.key]);
  const imp = state.imported[t.key];
  if (imp && imp.cover) add(imp.cover);
  if (c && c.cover) add(c.cover);
  [c && c.original, c && c.preview].forEach((p) => {
    if (!p) return;
    if (/^https?:/.test(p)) add(p);
    else { add(CATALOG + p); add('https://shikimori.one' + p); }
  });
  if (t.pagePoster) add(t.pagePoster);

  const h = [...t.hosts][0] || '';
  if (h) out.push('https://www.google.com/s2/favicons?domain=' + h + '&sz=128');
  return out;
}

async function cacheCover(url) {
  if (!url || /^data:/.test(url) || state.covers[url]) return;
  try {
    const r = await fetch(url);
    if (!r.ok) return;
    const b = await r.blob();
    if (b.size > 400000) return;
    const data = await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.readAsDataURL(b);
    });
    state.covers[url] = data;
    chrome.storage.local.set({ covers: state.covers });
  } catch (e) {}
}

function makePoster(t, c) {
  const wrap = document.createElement('div');
  wrap.className = 'poster';
  const ph = document.createElement('div');
  ph.className = 'ph';
  ph.textContent = titleOf(t, c).trim().charAt(0).toUpperCase();
  wrap.appendChild(ph);

  const urls = posterUrls(t, c);
  const known = state.posterOk[t.key];
  if (known && urls.indexOf(known) > 0) {
    urls.splice(urls.indexOf(known), 1);
    urls.unshift(known);
  }

  if (urls.length) {
    const img = document.createElement('img');
    let i = 0;
    const apply = (u) => {
      img.src = state.covers[u] || u;
      img.className = /favicons/.test(u) ? 'icon' : '';
    };
    img.addEventListener('error', () => {
      i += 1;
      if (i < urls.length) apply(urls[i]);
      else img.remove();
    });
    img.addEventListener('load', () => {
      if (img.naturalWidth && img.naturalWidth < 200 && i < urls.length - 1) {
        i += 1;
        apply(urls[i]);
        return;
      }
      const u = urls[i];
      cacheCover(u);
      if (state.posterOk[t.key] !== u) {
        state.posterOk[t.key] = u;
        chrome.storage.local.set({ posterOk: state.posterOk });
      }
    });
    apply(urls[0]);
    img.loading = 'lazy';
    img.decoding = 'async';
    wrap.appendChild(img);
  }

  const badge = document.createElement('div');
  badge.className = 'badge';
  badge.textContent = shortProgress(t, c);
  wrap.appendChild(badge);

  const r = ratingOf(t);
  if (r && RATING[r]) {
    const rb = document.createElement('div');
    rb.className = 'rate';
    rb.textContent = RATING[r];
    wrap.appendChild(rb);
  }

  if (state.favs[t.key]) {
    const star = document.createElement('div');
    star.className = 'rate';
    star.style.background = 'rgba(230,180,40,.9)';
    star.style.left = '8px';
    star.style.right = 'auto';
    star.textContent = '★';
    wrap.appendChild(star);
  }

  const h = [...t.hosts][0];
  if (h) {
    const site = document.createElement('div');
    site.className = 'site';
    site.textContent = h.replace(/^www\./, '').split('.')[0];
    wrap.appendChild(site);
  }
  return wrap;
}

function renderGrid(titles) {
  const box = document.getElementById('grid');
  if (!box) return;
  box.innerHTML = '';
  titles.forEach((t) => {
    const c = state.catalog[t.key];
    const st = ST[statusOf(t, c)];
    const card = document.createElement('div');
    card.className = 'card';
    const mk = markOf(t);
    if (mk) card.style.borderColor = mk;
    card.addEventListener('click', () => openCard(t, c));
    card.appendChild(makePoster(t, c));

    const body = document.createElement('div');
    body.className = 'body';

    const tl = document.createElement('div');
    tl.className = 'tl';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = st.color;
    const name = document.createElement('div');
    name.className = 't';
    name.textContent = titleOf(t, c);
    name.title = t.key;
    tl.append(dot, name);
    body.appendChild(tl);

    const stxt = document.createElement('div');
    stxt.className = 'stxt';
    stxt.textContent = st.label;
    stxt.style.color = st.color;
    body.appendChild(stxt);

    const bar = document.createElement('div');
    bar.className = 'pbar';
    const fill = document.createElement('i');
    fill.style.width = pct(t, c) + '%';
    if (mk) fill.style.background = mk;
    bar.appendChild(fill);
    body.appendChild(bar);

    const p = document.createElement('div');
    p.className = 'p';
    p.textContent = progress(t, c);
    body.appendChild(p);

    const jk = document.createElement('div');
    jk.className = 'jk';
    jk.textContent = jokeFor(t, c);
    body.appendChild(jk);

    const tags = document.createElement('div');
    genresOf(t).slice(0, 2).forEach((g) => {
      const s = document.createElement('span');
      s.className = 'tag';
      s.textContent = g;
      tags.appendChild(s);
    });
    body.appendChild(tags);

    const row = document.createElement('div');
    row.className = 'row';
    const act = document.createElement('button');
    act.className = 'act';
    act.textContent = actionLabel(t, c);
    act.addEventListener('click', (ev) => {
      ev.stopPropagation();
      chrome.tabs.create({ url: t.last.url });
    });
    const dots = document.createElement('button');
    dots.className = 'dots';
    dots.textContent = '⋯';
    dots.title = 'меню';
    dots.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openMenu(t, c, ev.currentTarget);
    });
    row.append(act, dots);
    body.appendChild(row);

    card.appendChild(body);
    box.appendChild(card);
  });
}

function openMenu(t, c, anchor) {
  const menu = document.getElementById('menu');
  if (!menu) return;
  menu.innerHTML = '';
  menu.classList.remove('hidden');

  const add = (label, fn) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => { menu.classList.add('hidden'); fn(); });
    menu.appendChild(b);
  };

  add('искать похожее', () => {
    chrome.tabs.create({ url: CATALOG + '/animes?search=' + encodeURIComponent(t.name) });
  });
  add('отметить просмотренным', () => {
    state.status[t.key] = 'done';
    chrome.storage.local.set({ status: state.status });
    render();
  });
  add('отложить', () => {
    state.status[t.key] = 'paused';
    chrome.storage.local.set({ status: state.status });
    render();
  });
  add('бросить', () => {
    state.status[t.key] = 'dropped';
    chrome.storage.local.set({ status: state.status });
    render();
  });
  add(state.favs[t.key] ? 'убрать из избранного' : 'в избранное', () => {
    if (state.favs[t.key]) delete state.favs[t.key];
    else state.favs[t.key] = true;
    chrome.storage.local.set({ favs: state.favs });
    render();
  });
  add('заметка и карточка', () => openCard(t, c));
  if (c && c.url) add('страница в каталоге', () => chrome.tabs.create({ url: c.url }));

  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth || 210;
  menu.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px';
  menu.style.top = Math.min(r.bottom + 6, window.innerHeight - menu.offsetHeight - 8) + 'px';

  setTimeout(() => {
    const off = (ev) => {
      if (!menu.contains(ev.target)) {
        menu.classList.add('hidden');
        document.removeEventListener('click', off);
      }
    };
    document.addEventListener('click', off);
  }, 0);
}

function barsPanel(title, pairs) {
  const box = document.createElement('div');
  box.className = 'kpi';
  const hh = document.createElement('b');
  hh.textContent = title;
  hh.style.fontSize = '13px';
  hh.style.marginBottom = '8px';
  box.appendChild(hh);
  const max = Math.max(1, ...pairs.map((p) => p[1]));
  pairs.forEach(([label, n]) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:5px';
    const nm = document.createElement('span');
    nm.textContent = label;
    nm.style.cssText = 'width:92px;color:var(--dim);flex:0 0 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    const track = document.createElement('span');
    track.style.cssText = 'flex:1;height:7px;background:var(--line);border-radius:999px;overflow:hidden';
    const fill = document.createElement('i');
    fill.style.cssText = 'display:block;height:100%;background:var(--acc);border-radius:999px';
    fill.style.width = Math.round(n / max * 100) + '%';
    track.appendChild(fill);
    const v = document.createElement('span');
    v.textContent = n;
    v.style.cssText = 'width:34px;text-align:right;color:var(--dim)';
    row.append(nm, track, v);
    box.appendChild(row);
  });
  return box;
}

function renderStatsPage(all) {
  const page = document.getElementById('statsPage');
  if (!page) return;
  if (!isPro() || !state.showStats) {
    state.stats = false;
    page.classList.add('hidden');
    return;
  }
  if (!state.stats) { page.classList.add('hidden'); return; }
  page.classList.remove('hidden');
  page.style.backgroundImage = (state.skin && state.skin.url) ? 'url("' + state.skin.url + '")' : '';
  page.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'head';
  const h2 = document.createElement('h2');
  h2.textContent = 'Статистика';
  const grow = document.createElement('span');
  grow.className = 'grow';
  const close = document.createElement('button');
  close.textContent = 'Закрыть';
  close.addEventListener('click', () => { state.stats = false; render(); });
  head.append(h2, grow, close);
  page.appendChild(head);

  const minutes = all.reduce((s, t) => s + t.minutes, 0);
  const eps = all.reduce((s, t) => s + t.episodes.size, 0);
  const rew = all.reduce((s, t) => s + [...t.episodes.values()].reduce((x, v) => x + v.length - 1, 0), 0);
  const first = all.length ? Math.min(...all.map((t) => new Date(t.last.at).getTime())) : 0;
  const days = first ? Math.max(1, Math.round((Date.now() - first) / 86400000)) : 0;
  const hours = minutes / 60;
  const avg = eps ? Math.round(minutes / eps) : 0;

  const kpis = document.createElement('div');
  kpis.className = 'kpis';
  [
    [all.length, 'тайтлов', 'сколько разных историй в базе'],
    [eps, 'серий отмечено', 'разных серий записано, без повторов'],
    [rew, 'пересмотров', 'сколько раз возвращался к уже отмеченной серии'],
    [hours.toFixed(1), 'часов просмотра', 'по длительности плеера, не по времени с вкладкой'],
    [days, 'дней в базе', 'от самой ранней записи до сегодня'],
    [avg + ' мин', 'средняя серия', 'общее время, делённое на число серий']
  ].forEach(([v, l, tip]) => {
    const k = document.createElement('div');
    k.className = 'kpi';
    k.title = tip;
    const b = document.createElement('b'); b.textContent = v;
    const s = document.createElement('span'); s.textContent = l;
    k.append(b, s);
    kpis.appendChild(k);
  });
  page.appendChild(kpis);

  const cols = document.createElement('div');
  cols.className = 'twocol';

  const counts = {};
  let noGenre = 0;
  all.forEach((t) => {
    const gs = genresOf(t);
    if (!gs.length) { noGenre += 1; return; }
    gs.forEach((g) => { counts[g] = (counts[g] || 0) + 1; });
  });
  const entries = Object.keys(counts).map((k) => [k, counts[k]]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const sum = entries.reduce((s, e) => s + e[1], 0) || 1;
  let acc = 0;
  const segs = [];
  entries.forEach(([g, n], i) => {
    const p = n / sum * 100;
    segs.push(PALETTE[i % PALETTE.length] + ' ' + acc + '% ' + (acc + p) + '%');
    acc += p;
  });

  const left = document.createElement('div');
  const pie = document.createElement('div');
  pie.className = 'pie';
  pie.style.background = segs.length ? 'conic-gradient(' + segs.join(',') + ')' : 'var(--line)';
  const lbl = document.createElement('div');
  lbl.className = 'lbl';
  lbl.textContent = entries.length ? 'жанры' : 'нет данных';
  pie.appendChild(lbl);
  left.appendChild(pie);

  const legend = document.createElement('div');
  legend.className = 'legend';
  entries.forEach(([g, n], i) => {
    const row = document.createElement('div');
    const dot = document.createElement('i');
    dot.style.background = PALETTE[i % PALETTE.length];
    row.appendChild(dot);
    row.appendChild(document.createTextNode(g + ' — ' + n));
    legend.appendChild(row);
  });
  if (noGenre) {
    const row = document.createElement('div');
    row.style.marginTop = '6px';
    row.textContent = 'без жанра — ' + noGenre;
    legend.appendChild(row);
  }
  left.appendChild(legend);
  cols.appendChild(left);

  const right = document.createElement('div');
  const cap = document.createElement('div');
  cap.style.cssText = 'font-size:12px;color:var(--dim);margin-bottom:8px';
  cap.textContent = 'больше всего времени';
  right.appendChild(cap);
  const top = document.createElement('div');
  top.className = 'top3';
  all.slice().sort((a, b) => b.minutes - a.minutes).slice(0, 3).forEach((t, i) => {
    const c = state.catalog[t.key];
    const row = document.createElement('div');
    const rank = document.createElement('span');
    rank.className = 'rank';
    rank.textContent = i === 0 ? '👑' : String(i + 1);
    const n = document.createElement('span');
    n.className = 'nm';
    n.textContent = titleOf(t, c);
    const v = document.createElement('span');
    v.className = 'tm';
    v.textContent = fmtTime(t.minutes);
    row.append(rank, n, v);
    top.appendChild(row);
  });
  right.appendChild(top);
  cols.appendChild(right);
  page.appendChild(cols);

  const extra = document.createElement('div');
  extra.className = 'kpis';
  extra.style.marginTop = '22px';

  const stCount = { watching: 0, paused: 0, dropped: 0, done: 0 };
  all.forEach((t) => { stCount[statusOf(t, state.catalog[t.key])] += 1; });
  extra.appendChild(barsPanel('статусы', Object.keys(ST).map((k) => [ST[k].label, stCount[k]])));

  const catCount = {};
  all.forEach((t) => {
    const k = t.imported ? 'other' : category([...t.hosts][0] || '');
    catCount[CAT_LABEL[k]] = (catCount[CAT_LABEL[k]] || 0) + 1;
  });
  extra.appendChild(barsPanel('источники', Object.keys(catCount).map((k) => [k, catCount[k]])));

  const days7 = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  const byDay = [0, 0, 0, 0, 0, 0, 0];
  all.forEach((t) => {
    t.episodes.forEach((views) => views.forEach((v) => {
      const d = new Date(v).getDay();
      byDay[d === 0 ? 6 : d - 1] += 1;
    }));
  });
  extra.appendChild(barsPanel('по дням недели', days7.map((d, i) => [d, byDay[i]])));

  page.appendChild(extra);

  let joke = 'Меньше часа. Ты ещё можешь остановиться.';
  if (hours >= 1 && hours < 10) joke = hours.toFixed(1) + ' ч. Разминка перед настоящим марафоном.';
  if (hours >= 10 && hours < 50) joke = hours.toFixed(0) + ' ч. Уже не случайность, уже привычка.';
  if (hours >= 50 && hours < 200) joke = hours.toFixed(0) + ' ч. Это уже образ жизни, а не хобби.';
  if (hours >= 200) joke = hours.toFixed(0) + ' ч. Это ' + (hours / 24).toFixed(1) + ' суток чистого экрана.';
  const j = document.createElement('div');
  j.className = 'joke';
  j.textContent = joke;
  page.appendChild(j);
}

function render() {
  const all = build();
  const titles = visible(all);
  document.documentElement.style.setProperty('--cols', state.cols);

  const count = document.getElementById('count');
  if (count) count.textContent = '';

  renderFilters(all.filter(enabled));
  renderStatsPage(all.filter(enabled));
  renderNewsPage();
  renderNewsBadge();

  const list = document.getElementById('list');
  const grid = document.getElementById('grid');
  if (list) list.classList.toggle('hidden', state.grid);
  if (grid) grid.classList.toggle('hidden', !state.grid);
  if (state.grid) renderGrid(titles); else renderList(titles);
}

function openCard(t, c) {
  const box = document.getElementById('modal');
  if (!box) return;
  const noteKey = [...t.names].find((n) => state.notes[n]) || t.key;
  box.classList.remove('hidden');
  box.innerHTML = '';

  const win = document.createElement('div');
  win.className = 'win';

  const h = document.createElement('h3');
  h.textContent = titleOf(t, c);
  win.appendChild(h);
  const sub = document.createElement('div');
  sub.className = 'sub';
  sub.textContent = progress(t, c) + ' · ' + ([...t.sources].join(', ') || 'shikimori');
  win.appendChild(sub);

  const kv = document.createElement('div');
  kv.className = 'kv';
  const rewatches = [...t.episodes.values()].reduce((s, v) => s + v.length - 1, 0);
  [
    [fmtTime(t.minutes), 'время просмотра'],
    [t.episodes.size, 'серий отмечено'],
    [rewatches, 'пересмотров'],
    [new Date((t.lastWatch || t.last).at).toLocaleDateString(), 'последний раз']
  ].forEach(([v, l]) => {
    const d = document.createElement('div');
    const b = document.createElement('b');
    b.textContent = v;
    d.appendChild(b);
    d.appendChild(document.createTextNode(l));
    kv.appendChild(d);
  });
  win.appendChild(kv);

  const sel = document.createElement('select');
  Object.keys(ST).forEach((k) => {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = ST[k].label;
    if (statusOf(t, c) === k) o.selected = true;
    sel.appendChild(o);
  });
  sel.addEventListener('change', () => {
    state.status[t.key] = sel.value;
    chrome.storage.local.set({ status: state.status });
    render();
  });
  win.appendChild(sel);

  const s1 = document.createElement('div');
  s1.className = 'sect';
  s1.textContent = 'цвет метки';
  win.appendChild(s1);
  const marks = document.createElement('div');
  marks.style.marginBottom = '10px';
  MARKS.forEach((col) => {
    const sw = document.createElement('span');
    sw.className = 'sw';
    sw.style.background = col;
    sw.title = col;
    sw.addEventListener('click', () => {
      state.marks[t.key] = col;
      chrome.storage.local.set({ marks: state.marks });
      render();
    });
    marks.appendChild(sw);
  });
  const noMark = document.createElement('button');
  noMark.textContent = 'без метки';
  noMark.style.cssText = 'padding:3px 9px;font-size:12px';
  noMark.addEventListener('click', () => {
    delete state.marks[t.key];
    chrome.storage.local.set({ marks: state.marks });
    render();
  });
  marks.appendChild(noMark);
  win.appendChild(marks);

  const ta = document.createElement('textarea');
  ta.value = state.notes[noteKey] || '';
  ta.placeholder = 'впечатления, мысли, что зацепило';
  win.appendChild(ta);

  const tags = document.createElement('input');
  tags.value = (state.tags[t.key] || []).join(', ');
  tags.placeholder = 'свои жанры через запятую';
  win.appendChild(tags);

  if (state.dev) {
    const s2 = document.createElement('div');
    s2.className = 'sect';
    s2.textContent = 'своя иконка (URL)';
    win.appendChild(s2);
    const icon = document.createElement('input');
    icon.value = state.icons[t.key] || '';
    icon.placeholder = 'https://…';
    icon.id = 'iconInput';
    win.appendChild(icon);
  }

  const joke = document.createElement('div');
  joke.className = 'joke';
  joke.textContent = jokeFor(t, c);
  win.appendChild(joke);

  const row = document.createElement('div');
  row.className = 'row';

  const favBtn = document.createElement('button');
  favBtn.textContent = state.favs[t.key] ? '★ убрать из избранного' : '★ в избранное';
  favBtn.addEventListener('click', () => {
    if (state.favs[t.key]) delete state.favs[t.key];
    else state.favs[t.key] = true;
    chrome.storage.local.set({ favs: state.favs });
    favBtn.textContent = state.favs[t.key] ? '★ убрать из избранного' : '★ в избранное';
    render();
  });
  row.appendChild(favBtn);

  if (state.shiki && state.shiki.token && state.imported[t.key] && state.imported[t.key].rateId) {
    const push = document.createElement('button');
    push.textContent = 'Отметить на Shikimori';
    push.addEventListener('click', () => shikiIncrement(t.key, push));
    row.appendChild(push);
  }

  const save = document.createElement('button');
  save.textContent = 'Сохранить';
  const cancel = document.createElement('button');
  cancel.textContent = 'Закрыть';
  const close = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  save.addEventListener('click', () => {
    state.notes[noteKey] = ta.value;
    state.tags[t.key] = tags.value.split(',').map((s) => s.trim()).filter(Boolean);
    const ic = document.getElementById('iconInput');
    if (ic) {
      if (ic.value.trim()) state.icons[t.key] = ic.value.trim();
      else delete state.icons[t.key];
    }
    chrome.storage.local.set({
      notes: state.notes, tags: state.tags, status: state.status, icons: state.icons
    });
    close();
    render();
  });
  cancel.addEventListener('click', close);
  row.append(save, cancel);
  win.appendChild(row);

  box.appendChild(win);
  box.onclick = (ev) => { if (ev.target === box) close(); };
}

function openSettings() {
  const box = document.getElementById('modal');
  if (!box) return;
  box.classList.remove('hidden');
  box.innerHTML = '';
  const win = document.createElement('div');
  win.className = 'win';
  const close = () => { box.classList.add('hidden'); box.innerHTML = ''; };

  const h = document.createElement('h3');
  h.textContent = 'Настройки';
  win.appendChild(h);

  const s0 = document.createElement('div');
  s0.className = 'sect';
  s0.textContent = 'полная версия';
  win.appendChild(s0);

  const proInput = document.createElement('input');
  proInput.placeholder = 'ключ AH.МЕТКА.ПОДПИСЬ';
  proInput.value = state.proKey || '';
  win.appendChild(proInput);

  const proRow = document.createElement('div');
  proRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px';

  const proState = document.createElement('div');
  proState.className = 'sub';

  const proBtn = document.createElement('button');
  proBtn.textContent = isPro() ? 'ключ активен' : 'применить ключ';
  proBtn.className = isPro() ? 'on' : '';
  proBtn.addEventListener('click', async () => {
    const k = proInput.value.trim();
    state.proKey = k;
    state.proOk = await verifyKey(k);
    if (!isPro()) {
      state.cats.youtube = false;
      state.cats.dorama = false;
      if (state.catFilter === 'youtube' || state.catFilter === 'dorama') state.catFilter = 'all';
    }
    await chrome.storage.local.set({ proKey: state.proKey, cats: state.cats });
    close();
    openSettings();
    applyStatsVisibility();
    render();
  });

  const proOff = document.createElement('button');
  proOff.textContent = 'сбросить';
  proOff.addEventListener('click', async () => {
    state.proKey = '';
    state.proOk = false;
    state.cats.youtube = false;
    state.cats.dorama = false;
    if (state.catFilter === 'youtube' || state.catFilter === 'dorama') state.catFilter = 'all';
    await chrome.storage.local.set({ proKey: '', cats: state.cats });
    close();
    openSettings();
    applyStatsVisibility();
    render();
  });

  proRow.append(proBtn, proOff);
  win.appendChild(proRow);

  const proHint = document.createElement('div');
  proHint.className = 'sub';
  proHint.textContent = 'Бесплатно: аниме, список, прогресс, позиция, заметки, избранное, экспорт, импорт Shikimori. По ключу: разделы YouTube и Дорамы, свои скины, отчёты и синхронизация.';
  win.appendChild(proHint);

  proState.style.marginTop = '4px';
  proState.textContent = isPro()
    ? 'ключ активен: ' + proRole()
    : 'без ключа: аниме, список, прогресс, позиции, заметки, избранное, экспорт, Shikimori.';
  win.appendChild(proState);

  const showLab = document.createElement('label');
  showLab.className = 'chk';
  const showCb = document.createElement('input');
  showCb.type = 'checkbox';
  showCb.checked = !!state.showStats;
  showCb.disabled = !isPro();
  showCb.addEventListener('change', () => {
    state.showStats = showCb.checked;
    chrome.storage.local.set({ showStats: state.showStats });
    applyStatsVisibility();
  });
  showLab.appendChild(showCb);
  showLab.appendChild(document.createTextNode('показывать кнопку «Статистика»' + (isPro() ? '' : ' — по ключу')));
  win.appendChild(showLab);

  const s1 = document.createElement('div');
  s1.className = 'sect';
  s1.textContent = 'разделы';
  win.appendChild(s1);

  Object.keys(CAT_LABEL).forEach((k) => {
    const paid = (k === 'youtube' || k === 'dorama');
    const lab = document.createElement('label');
    lab.className = 'chk';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!state.cats[k];
    cb.disabled = (k === 'anime') || (paid && !isPro());
    cb.addEventListener('change', () => {
      state.cats[k] = cb.checked;
      chrome.storage.local.set({ cats: state.cats });
      render();
    });
    lab.appendChild(cb);
    let label = CAT_LABEL[k];
    if (k === 'anime') label += ' (всегда)';
    if (paid && !isPro()) label += ' — по ключу';
    lab.appendChild(document.createTextNode(label));
    win.appendChild(lab);
  });

  const s2 = document.createElement('div');
  s2.className = 'sect';
  s2.textContent = 'приколюхи';
  win.appendChild(s2);

  const devBtn = document.createElement('button');
  devBtn.className = state.dev ? 'on' : '';
  devBtn.textContent = state.dev ? 'режим разработчика: вкл' : 'режим разработчика: выкл';
  devBtn.style.cssText = 'width:100%;margin-bottom:6px';
  devBtn.addEventListener('click', () => {
    state.dev = !state.dev;
    devBtn.className = state.dev ? 'on' : '';
    devBtn.textContent = state.dev ? 'режим разработчика: вкл' : 'режим разработчика: выкл';
    chrome.storage.local.set({ dev: state.dev });
  });
  win.appendChild(devBtn);
  const devHint = document.createElement('div');
  devHint.className = 'sub';
  devHint.textContent = 'открывает в карточке тайтла поле для своей иконки. Ключ не подменяет.';
  win.appendChild(devHint);

  const s5 = document.createElement('div');
  s5.className = 'sect';
  s5.textContent = 'скин' + (isPro() ? '' : ' — по ключу');
  win.appendChild(s5);

  const skinUrl = document.createElement('input');
  skinUrl.placeholder = 'ссылка на картинку фона';
  skinUrl.value = (state.skin && state.skin.url && !/^data:/.test(state.skin.url)) ? state.skin.url : '';
  skinUrl.disabled = !isPro();
  win.appendChild(skinUrl);

  const skinFile = document.createElement('input');
  skinFile.type = 'file';
  skinFile.accept = 'image/*';
  skinFile.style.marginBottom = '10px';
  skinFile.disabled = !isPro();
  win.appendChild(skinFile);

  const skinRow = document.createElement('div');
  skinRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px';

  const bSkin = document.createElement('button');
  bSkin.textContent = 'Применить';
  bSkin.disabled = !isPro();
  bSkin.addEventListener('click', async () => {
    state.skin = { url: skinUrl.value.trim() };
    await chrome.storage.local.set({ skin: state.skin });
    render();
  });

  const bReset = document.createElement('button');
  bReset.textContent = 'Сбросить';
  bReset.disabled = !isPro();
  bReset.addEventListener('click', async () => {
    state.skin = {};
    skinUrl.value = '';
    await chrome.storage.local.set({ skin: {} });
    render();
  });

  skinRow.append(bSkin, bReset);
  win.appendChild(skinRow);

  skinFile.addEventListener('change', () => {
    const f = skinFile.files && skinFile.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      state.skin = { url: r.result };
      await chrome.storage.local.set({ skin: state.skin });
      render();
    };
    r.readAsDataURL(f);
  });

  const s3 = document.createElement('div');
  s3.className = 'sect';
  s3.textContent = 'Shikimori (бесплатно)';
  win.appendChild(s3);

  const redirect = document.createElement('div');
  redirect.className = 'code';
  redirect.textContent = chrome.identity.getRedirectURL('shiki');
  win.appendChild(redirect);

  const hint = document.createElement('div');
  hint.className = 'sub';
  [
    '1. Скопируйте адрес из серой плашки выше.',
    '2. Откройте shikimori.io/oauth/applications и нажмите «Создать».',
    '3. Имя — любое. В поле Redirect URI вставьте скопированный адрес, символ в символ.',
    '4. Scope — user_rates. Поставьте галочку и сохраните.',
    '5. Скопируйте client_id и client_secret с сайта.',
    '6. Вставьте их в поля ниже и нажмите «Подключить».'
  ].forEach((line) => {
    const d = document.createElement('div');
    d.style.marginBottom = '3px';
    d.textContent = line;
    hint.appendChild(d);
  });
  win.appendChild(hint);

  const cid = document.createElement('input');
  cid.placeholder = 'client_id';
  cid.value = (state.shiki && state.shiki.clientId) || '';
  win.appendChild(cid);
  const csec = document.createElement('input');
  csec.placeholder = 'client_secret';
  csec.value = (state.shiki && state.shiki.clientSecret) || '';
  win.appendChild(csec);

  const shRow = document.createElement('div');
  shRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px';

  const bConnect = document.createElement('button');
  bConnect.textContent = state.shiki && state.shiki.token ? 'Переподключить' : 'Подключить';
  bConnect.addEventListener('click', async () => {
    state.shiki = Object.assign({}, state.shiki, { clientId: cid.value.trim(), clientSecret: csec.value.trim() });
    await chrome.storage.local.set({ shiki: state.shiki });
    bConnect.disabled = true;
    try { await shikiConnect(); } catch (err) { showError(err.message); }
    bConnect.disabled = false;
    close();
    openSettings();
  });

  const bImport = document.createElement('button');
  bImport.textContent = 'Импортировать список';
  bImport.disabled = !(state.shiki && state.shiki.token);
  bImport.addEventListener('click', async () => {
    bImport.disabled = true;
    bImport.textContent = 'Тяну…';
    try { await shikiImport(); bImport.textContent = 'Готово'; } catch (err) { showError(err.message); bImport.textContent = 'Импортировать список'; }
    bImport.disabled = false;
    render();
  });

  const bOut = document.createElement('button');
  bOut.textContent = 'Отключить';
  bOut.disabled = !(state.shiki && state.shiki.token);
  bOut.addEventListener('click', async () => {
    state.shiki = { clientId: cid.value.trim(), clientSecret: csec.value.trim() };
    await chrome.storage.local.set({ shiki: state.shiki });
    close();
    openSettings();
  });

  shRow.append(bConnect, bImport, bOut);
  win.appendChild(shRow);

  const who = document.createElement('div');
  who.className = 'sub';
  if (state.shiki && state.shiki.nick) {
    const at = state.shiki.at ? new Date(state.shiki.at) : null;
    const days = at ? Math.round((Date.now() - at.getTime()) / 86400000) : null;
    let line = 'подключено: ' + state.shiki.nick;
    if (at) {
      line += ' · импорт ' + at.toLocaleDateString();
      if (days >= 7) line += ' (' + days + ' дн. назад)';
    } else {
      line += ' · список ещё не импортирован';
    }
    who.textContent = line;
  } else {
    who.textContent = 'не подключено';
  }
  win.appendChild(who);

  const note = document.createElement('div');
  note.className = 'sub';
  note.style.marginTop = '4px';
  note.textContent = 'Импорт — разовый снимок списка, а не живая синхронизация. Новое, что отмечено на Shikimori, появится здесь только после повторного «Импортировать список». Обратно уходят лишь одиночные отметки кнопкой в карточке.';
  win.appendChild(note);

  const s4 = document.createElement('div');
  s4.className = 'sect';
  s4.textContent = 'действия';
  win.appendChild(s4);

  const actRow = document.createElement('div');
  actRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px';

  const bCollect = document.createElement('button');
  bCollect.textContent = 'Собрать вкладки';
  bCollect.addEventListener('click', (ev) => collectTabs(ev, bCollect));

  const bImp = document.createElement('button');
  bImp.textContent = 'Импорт JSON';
  bImp.addEventListener('click', importJson);

  const bJson = document.createElement('button');
  bJson.textContent = 'Экспорт JSON';
  bJson.addEventListener('click', exportJson);

  const bCsv = document.createElement('button');
  bCsv.textContent = 'Экспорт CSV';
  bCsv.addEventListener('click', exportCsv);

  const bMd = document.createElement('button');
  bMd.textContent = 'Экспорт Markdown';
  bMd.addEventListener('click', exportMd);

  actRow.append(bCollect, bImp, bJson, bCsv, bMd);
  win.appendChild(actRow);

  const row = document.createElement('div');
  row.className = 'row';
  const done = document.createElement('button');
  done.textContent = 'Готово';
  done.addEventListener('click', close);
  row.appendChild(done);
  win.appendChild(row);

  box.appendChild(win);
  box.onclick = (ev) => { if (ev.target === box) close(); };
}

const SHIKI = 'https://shikimori.io';

async function shikiConnect() {
  const sh = state.shiki || {};
  if (!sh.clientId || !sh.clientSecret) throw new Error('впишите client_id и client_secret');
  const redirect = chrome.identity.getRedirectURL('shiki');
  const url = SHIKI + '/oauth/authorize?client_id=' + encodeURIComponent(sh.clientId) +
    '&redirect_uri=' + encodeURIComponent(redirect) +
    '&response_type=code&scope=user_rates';
  const back = await chrome.identity.launchWebAuthFlow({ url: url, interactive: true });
  if (!back) throw new Error('вход отменён');
  const code = new URL(back).searchParams.get('code');
  if (!code) throw new Error('код не получен');

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: sh.clientId,
    client_secret: sh.clientSecret,
    code: code,
    redirect_uri: redirect
  });
  const r = await fetch(SHIKI + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  if (!r.ok) throw new Error('токен: HTTP ' + r.status);
  const j = await r.json();
  if (!j.access_token) throw new Error('токен не получен');

  const me = await fetch(SHIKI + '/api/users/whoami', {
    headers: { Authorization: 'Bearer ' + j.access_token }
  }).then((x) => x.json());

  state.shiki = Object.assign({}, sh, {
    token: j.access_token,
    refresh: j.refresh_token || null,
    nick: (me && me.nickname) || null
  });
  await chrome.storage.local.set({ shiki: state.shiki });
}

const SHIKI_MAP = { watching: 'watching', planned: 'watching', rewatching: 'watching', on_hold: 'paused', dropped: 'dropped', completed: 'done' };

async function shikiImport() {
  const sh = state.shiki || {};
  if (!sh.token || !sh.nick) throw new Error('сначала подключите Shikimori');
  const r = await fetch(SHIKI + '/api/users/' + encodeURIComponent(sh.nick) + '/anime_rates?limit=1000', {
    headers: { Authorization: 'Bearer ' + sh.token }
  });
  if (!r.ok) throw new Error('импорт: HTTP ' + r.status);
  const list = await r.json();
  const at = new Date().toISOString();
  list.forEach((rate) => {
    const a = rate.anime || {};
    const name = a.russian || a.name;
    if (!name) return;
    state.imported[name] = {
      rateId: rate.id,
      malId: a.id || null,
      status: SHIKI_MAP[rate.status] || 'watching',
      episodes: rate.episodes || 0,
      total: a.episodes || null,
      url: CATALOG + (a.url || ''),
      at: at,
      rating: a.rating || null,
      genres: (a.genres || []).map((g) => g.russian || g.name),
      cover: (a.image && (a.image.original || a.image.preview)) || null
    };
    if (!state.status[name]) state.status[name] = SHIKI_MAP[rate.status] || 'watching';
  });
  state.shiki = Object.assign({}, sh, { at: at });
  await chrome.storage.local.set({ imported: state.imported, status: state.status, shiki: state.shiki });
}

async function shikiIncrement(key, btn) {
  const sh = state.shiki || {};
  const imp = state.imported[key];
  if (!sh.token || !imp || !imp.rateId) return;
  btn.disabled = true;
  try {
    const r = await fetch(SHIKI + '/api/v2/user_rates/' + imp.rateId + '/increment', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + sh.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    btn.textContent = r.ok ? 'Отмечено' : 'HTTP ' + r.status;
  } catch (err) {
    btn.textContent = 'Ошибка';
  }
  btn.disabled = false;
}

async function collectTabs(ev, btn) {
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Собираю…';
  try {
    const tabs = await chrome.tabs.query({});
    const { events } = await chrome.storage.local.get({ events: [] });
    const now = Date.now();
    let added = 0;
    tabs.forEach((tb) => {
      if (!tb.url || !/^https?:/.test(tb.url)) return;
      const h = host(tb.url);
      if (!h) return;
      if (!SITE_CATEGORY[h] && !state.sites[h]) return;
      const dup = events.some((e) => e.url === tb.url && now - new Date(e.at).getTime() < SAME_VIEW_MS);
      if (dup) return;
      events.push({
        url: tb.url,
        title: tb.title || tb.url,
        duration: 0,
        episode: null,
        poster: null,
        at: new Date(now).toISOString(),
        collected: true
      });
      added += 1;
    });
    await chrome.storage.local.set({ events });
    state.events = events;
    render();
    fill();
    btn.textContent = 'Добавлено: ' + added;
    setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1600);
  } catch (err) {
    showError(err.message);
    btn.textContent = old;
    btn.disabled = false;
  }
}

async function fill() {
  if (busy) return;
  busy = true;
  state.error = '';
  try {
    for (const t of build()) {
      if (!t.parsed || t.imported) continue;
      const c = state.catalog[t.key];
      if (c && c.v === CATALOG_VERSION) continue;
      state.catalog[t.key] = await lookup(t);
      await chrome.storage.local.set({ catalog: state.catalog });
      if (!typing()) render();
      await sleep(400);
    }
  } catch (err) {
    state.error = 'каталог недоступен: ' + err.message;
  }
  busy = false;
  if (!typing()) render();
}

async function enrich(onTick) {
  if (busy) return;
  busy = true;
  try {
    const list = build();
    let n = 0;
    for (const t of list) {
      const c = state.catalog[t.key];
      const imp = state.imported[t.key];
      const hasGenres = genresOf(t).length > 0;
      const hasCover = (c && (c.cover || c.original || c.preview)) || (imp && imp.cover) || t.pagePoster;
      if (hasGenres && hasCover) continue;
      try {
        const idMal = (c && c.id) || (imp && imp.malId) || null;
        const al = await anilistFull(t.name, idMal);
        if (al) {
          const base = c || { missing: true, checkedAt: Date.now() };
          if (!base.genres || !base.genres.length) base.genres = al.genres;
          if (!base.cover) base.cover = al.cover;
          if (al.adult && !base.rating) base.rating = 'r_plus';
          base.v = CATALOG_VERSION;
          state.catalog[t.key] = base;
          await chrome.storage.local.set({ catalog: state.catalog });
        }
      } catch (err) {}
      n += 1;
      if (onTick && n % 5 === 0) onTick(n);
      await sleep(800);
    }
  } catch (err) {}
  busy = false;
  if (!typing()) render();
}

async function recheck(ev) {
  const btn = ev.currentTarget;
  if (btn.dataset.busy === '1') return;
  btn.dataset.busy = '1';
  const old = btn.textContent;
  try {
    const { catalog } = await chrome.storage.local.get({ catalog: {} });
    Object.keys(catalog).forEach((key) => {
      if (!catalog[key] || catalog[key].missing) delete catalog[key];
      else catalog[key].checkedAt = 0;
    });
    await chrome.storage.local.set({ catalog });
    state.catalog = catalog;

    btn.textContent = 'Каталог…';
    await chrome.runtime.sendMessage({ type: 'check' });
    const data = await chrome.storage.local.get({ catalog: {}, news: [] });
    state.catalog = data.catalog;
    state.news = data.news;
    render();
    renderNews();

    btn.textContent = 'Обложки…';
    await enrich((n) => { btn.textContent = 'Обложки: ' + n; });

    btn.textContent = 'Готово';
  } catch (err) {
    showError(err.message);
  }
  setTimeout(() => { btn.textContent = old; btn.dataset.busy = '0'; }, 1400);
}

async function exportJson() {
  const data = await chrome.storage.local.get(null);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'anime-hub-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importJson() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.addEventListener('change', () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const d = JSON.parse(r.result);
        const ev = state.events.slice();
        const seen = new Set(ev.map((e) => e.url + '|' + (e.episode ?? '') + '|' + e.at));
        let added = 0;
        let skipped = 0;
        (d.events || []).forEach((e) => {
          const k = e.url + '|' + (e.episode ?? '') + '|' + e.at;
          if (seen.has(k)) { skipped += 1; return; }
          seen.add(k);
          ev.push(e);
          added += 1;
        });
        state.events = ev;
        Object.assign(state.notes, d.notes || {});
        Object.assign(state.tags, d.tags || {});
        Object.assign(state.status, d.status || {});
        Object.assign(state.imported, d.imported || {});
        Object.assign(state.catalog, d.catalog || {});
        await chrome.storage.local.set({
          events: state.events, notes: state.notes, tags: state.tags,
          status: state.status, imported: state.imported, catalog: state.catalog
        });
        render();
        fill();
        alert('Импорт завершён. Добавлено событий: ' + added + ', совпало с имеющимися: ' + skipped);
      } catch (err) {
        showError('импорт: ' + err.message);
      }
    };
    r.readAsText(f);
  });
  inp.click();
}

function exportCsv() {
  const rows = [['Название', 'Статус', 'Прогресс', 'Серий', 'Пересмотров', 'Минут', 'Последний просмотр', 'Источники', 'Категория', 'Заметка']];
  build().forEach((t) => {
    const c = state.catalog[t.key];
    const noteKey = [...t.names].find((n) => state.notes[n]) || t.key;
    const rew = [...t.episodes.values()].reduce((s, v) => s + v.length - 1, 0);
    rows.push([
      titleOf(t, c),
      ST[statusOf(t, c)].label,
      progress(t, c),
      t.episodes.size,
      rew,
      Math.round(t.minutes),
      new Date((t.lastWatch || t.last).at).toLocaleString(),
      [...t.sources].join(', '),
      CAT_LABEL[category([...t.hosts][0] || '')],
      state.notes[noteKey] || ''
    ]);
  });
  const csv = rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(';')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'anime-hub-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportMd() {
  const lines = ['---', 'tags: [anime-hub]', 'created: ' + new Date().toISOString().slice(0, 10), '---', '', '# Anime Hub', ''];
  build().forEach((t) => {
    const c = state.catalog[t.key];
    const noteKey = [...t.names].find((n) => state.notes[n]) || t.key;
    const rew = [...t.episodes.values()].reduce((s, v) => s + v.length - 1, 0);
    lines.push('## ' + titleOf(t, c));
    lines.push('');
    lines.push('- статус: ' + ST[statusOf(t, c)].label);
    lines.push('- прогресс: ' + progress(t, c));
    lines.push('- время: ' + fmtTime(t.minutes));
    lines.push('- серий: ' + t.episodes.size + ', пересмотров: ' + rew);
    lines.push('- источники: ' + ([...t.sources].join(', ') || '—'));
    if (c && c.url) lines.push('- каталог: ' + c.url);
    const gs = genresOf(t);
    if (gs.length) lines.push('- жанры: ' + gs.join(', '));
    if (c && c.sequel) lines.push('- продолжение: ' + c.sequel.name);
    const note = state.notes[noteKey];
    if (note) {
      lines.push('');
      lines.push('> ' + note.replace(/\n/g, '\n> '));
    }
    lines.push('');
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'anime-hub-' + new Date().toISOString().slice(0, 10) + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function applyTheme() {
  document.body.classList.toggle('light', state.theme === 'light');
  document.documentElement.style.setProperty('--acc', state.accent);
}

function buildSkinPanel() {
  const p = document.getElementById('skinPanel');
  if (!p) return;
  p.innerHTML = '';

  const t0 = document.createElement('div');
  t0.className = 't';
  t0.textContent = 'вид';
  p.appendChild(t0);
  const viewBtn = document.createElement('button');
  viewBtn.textContent = state.grid ? 'плитка' : 'список';
  viewBtn.style.cssText = 'width:100%;margin-bottom:10px';
  viewBtn.addEventListener('click', () => {
    state.grid = !state.grid;
    chrome.storage.local.set({ grid: state.grid });
    viewBtn.textContent = state.grid ? 'плитка' : 'список';
    render();
  });
  p.appendChild(viewBtn);

  const t3 = document.createElement('div');
  t3.className = 't';
  t3.textContent = 'плиток в ряду: ' + state.cols;
  p.appendChild(t3);
  const cols = document.createElement('input');
  cols.type = 'range';
  cols.min = 2;
  cols.max = 12;
  cols.step = 1;
  cols.value = state.cols;
  cols.style.cssText = 'width:100%;margin-bottom:10px';
  cols.addEventListener('input', () => {
    state.cols = Number(cols.value);
    t3.textContent = 'плиток в ряду: ' + state.cols;
    document.documentElement.style.setProperty('--cols', state.cols);
    chrome.storage.local.set({ cols: state.cols });
    render();
  });
  p.appendChild(cols);

  const t1 = document.createElement('div');
  t1.className = 't';
  t1.textContent = 'тема';
  p.appendChild(t1);
  const themeBtn = document.createElement('button');
  themeBtn.textContent = state.theme === 'light' ? 'светлая' : 'тёмная';
  themeBtn.style.cssText = 'width:100%;margin-bottom:10px';
  themeBtn.addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    chrome.storage.local.set({ theme: state.theme });
    applyTheme();
    themeBtn.textContent = state.theme === 'light' ? 'светлая' : 'тёмная';
  });
  p.appendChild(themeBtn);

  const t2 = document.createElement('div');
  t2.className = 't';
  t2.textContent = 'цвет';
  p.appendChild(t2);
  ACCENTS.forEach((col) => {
    const s = document.createElement('span');
    s.className = 'sw';
    s.style.background = col;
    s.addEventListener('click', () => {
      state.accent = col;
      chrome.storage.local.set({ accent: col });
      applyTheme();
      render();
    });
    p.appendChild(s);
  });
}

function bind() {
  const on = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', fn);
  };
  on('check', recheck);
  on('stats', () => { state.stats = !state.stats; render(); });
  on('newsBtn', () => { state.newsOpen = !state.newsOpen; render(); });
  on('settings', openSettings);

  const bar = document.getElementById('bar');
  const tb = document.getElementById('toolbar');
  const wrap = document.getElementById('topWrap');
  if (tb) tb.classList.toggle('pinned', state.pinned);
  if (wrap && tb) {
    wrap.addEventListener('mouseenter', () => tb.classList.add('show'));
    wrap.addEventListener('mouseleave', () => tb.classList.remove('show'));
  }
  if (bar && tb) {
    const setHint = () => {
      const text = state.pinned ? 'открепить панель' : 'закрепить панель';
      bar.title = text;
      bar.setAttribute('aria-label', text);
    };
    setHint();
    bar.addEventListener('click', () => {
      state.pinned = !state.pinned;
      tb.classList.toggle('pinned', state.pinned);
      chrome.storage.local.set({ pinned: state.pinned });
      setHint();
    });
  }

  const filtersBtn = document.getElementById('filtersBtn');
  const filters = document.getElementById('filters');
  if (filtersBtn && filters) {
    filters.classList.toggle('show', state.filtersOpen);
    filtersBtn.classList.toggle('on', state.filtersOpen);
    filtersBtn.addEventListener('click', () => {
      state.filtersOpen = !state.filtersOpen;
      filters.classList.toggle('show', state.filtersOpen);
      filtersBtn.classList.toggle('on', state.filtersOpen);
    });
  }

  const dir = document.getElementById('dir');
  if (dir) {
    dir.textContent = state.sortDir === 'asc' ? '↑' : '↓';
    dir.title = state.sortDir === 'asc' ? 'по возрастанию' : 'по убыванию';
    dir.addEventListener('click', () => {
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      dir.textContent = state.sortDir === 'asc' ? '↑' : '↓';
      dir.title = state.sortDir === 'asc' ? 'по возрастанию' : 'по убыванию';
      render();
    });
  }

  const skinBtn = document.getElementById('skinBtn');
  const skinPanel = document.getElementById('skinPanel');
  if (skinBtn && skinPanel) {
    buildSkinPanel();
    skinBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      skinPanel.classList.toggle('show');
    });
    document.addEventListener('click', (ev) => {
      if (!skinPanel.contains(ev.target) && ev.target !== skinBtn) skinPanel.classList.remove('show');
    });
  }

  const q = document.getElementById('q');
  const qWrap = document.getElementById('searchWrap');
  const qClear = document.getElementById('qClear');
  if (q) {
    q.value = state.q;
    q.addEventListener('input', (ev) => {
      state.q = ev.target.value;
      if (qWrap) qWrap.classList.toggle('has', !!state.q);
      render();
    });
    if (qWrap) qWrap.classList.toggle('has', !!state.q);
  }
  if (qClear) {
    qClear.addEventListener('click', () => {
      state.q = '';
      if (q) q.value = '';
      if (qWrap) qWrap.classList.remove('has');
      render();
    });
  }

  const s = document.getElementById('sort');
  if (s) {
    s.value = state.sort;
    s.addEventListener('change', (ev) => { state.sort = ev.target.value; render(); });
  }

  const title = document.getElementById('title');
  if (title) title.textContent = state.appName;

  applyStatsVisibility();
}

async function load() {
  try {
    const data = await chrome.storage.local.get({
      events: [], notes: {}, tags: {}, catalog: {}, news: [], sites: {}, status: {},
      icons: {}, marks: {}, imported: {}, shiki: {}, skin: {}, positions: {},
      covers: {}, posterOk: {}, favs: {},
      proKey: '', showStats: true,
      grid: false, theme: 'dark', accent: ACCENTS[0], appName: 'Nyashori',
      pinned: false, filtersOpen: false, dev: false, cols: 6, newsOpen: false,
      sortDir: 'desc', sort: 'last', statusFilter: 'watching', catFilter: 'all',
      noGenre: false, favOnly: false,
      cats: { anime: true, dorama: false, youtube: false, other: false }
    });
    Object.assign(state, data);
    if (!state.tags) state.tags = {};
    if (!state.status) state.status = {};
    if (!state.icons) state.icons = {};
    if (!state.marks) state.marks = {};
    if (!state.imported) state.imported = {};
    if (!state.shiki) state.shiki = {};
    if (!state.skin) state.skin = {};
    if (!state.positions) state.positions = {};
    if (!state.covers) state.covers = {};
    if (!state.posterOk) state.posterOk = {};
    if (!state.favs) state.favs = {};
    if (!state.cats) state.cats = { anime: true, dorama: false, youtube: false, other: false };

    state.proOk = state.proKey ? await verifyKey(state.proKey) : false;

    if (!isPro()) {
      state.cats.youtube = false;
      state.cats.dorama = false;
      if (state.catFilter === 'youtube' || state.catFilter === 'dorama') state.catFilter = 'all';
    }

    applyTheme();
    bind();
    render();
    renderNews();
    fill();
  } catch (err) {
    showError(err.message);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.news) {
    state.news = changes.news.newValue || [];
    renderNews();
    renderNewsBadge();
    if (state.newsOpen) renderNewsPage();
  }
  if (changes.positions) {
    state.positions = changes.positions.newValue || {};
    if (!typing()) render();
  }
  if (changes.catalog && !busy) {
    state.catalog = changes.catalog.newValue || {};
    if (!typing()) render();
  }
  if (changes.events) {
    state.events = changes.events.newValue || [];
    if (!typing()) render();
    fill();
  }
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
else load();