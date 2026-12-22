(() => {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);

  const state = {
    route: { source: 'all', chip: 'everything' },
    next: null,
    total: 0,
    loadingMore: false,
    loaded: false,
    walls: [],
    theme: 'both',
    sort: '',
    shuffled: false,
    checking: '',
    filtered: [],
    viewerIndex: -1
  };

  let loadToken = 0;

  // The following page is fetched before it is asked for. Every view keeps its own.
  let ahead = null;
  // Recently opened views, so going back or searching again is instant.
  const views = new Map();
  const MIX_KEY = 'bookmarkle:nextmix';
  const FROM_START = 'start';

  function viewKey() {
    const r = state.route;
    return [r.source, r.chip || '', r.query || '', state.sort].join('|');
  }

  function isMainMix() {
    return state.route.source === 'all' && state.route.chip === 'everything' && state.sort === 'random';
  }

  // One unseen mix is kept on disk, so the next visit opens with it at once.
  function saveMix(walls) {
    try { localStorage.setItem(MIX_KEY, JSON.stringify(walls.slice(0, 60))); } catch { /* optional */ }
  }

  function takeMix() {
    try {
      const walls = JSON.parse(localStorage.getItem(MIX_KEY));
      localStorage.removeItem(MIX_KEY);
      return Array.isArray(walls) && walls.length ? walls : null;
    } catch { return null; }
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(msg, isErr) {
    const host = $('#g-toasts');
    const el = document.createElement('div');
    el.className = `g-toast${isErr ? ' err' : ''}`;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .3s';
      el.style.opacity = '0';
      setTimeout(() => { el.remove(); }, 320);
    }, 2600);
  }

  // Every view lives in the hash, so the browser Back button works.
  function readRoute() {
    const m = /^#\/(\w+)(?:\/(search\/)?(.+))?$/.exec(location.hash);
    const feed = m && Object.hasOwn(Sources.feeds, m[1]) ? Sources.feeds[m[1]] : Sources.feeds.all;
    if (m?.[2] && feed.searchable) {
      try { return { source: feed.id, query: decodeURIComponent(m[3]) }; } catch { /* bad hash */ }
    }
    const known = feed.chips.find(c => c.id === m?.[3]) || feed.chips[0];
    return { source: feed.id, chip: known.id };
  }

  function chip(label, href, active) {
    const a = document.createElement('a');
    a.className = `g-chip${active ? ' active' : ''}`;
    a.href = href;
    a.textContent = label;
    if (active) { a.setAttribute('aria-current', 'page'); }
    return a;
  }

  function renderChips() {
    const r = state.route;
    const host = $('#g-chips');
    const left = host.scrollLeft;
    const feed = Sources.feeds[r.source];
    host.hidden = feed.chips.length === 1;
    host.replaceChildren(...feed.chips.map(c =>
      chip(c.label, `#/${feed.id}/${c.id}`, !r.query && c.id === r.chip)));
    host.scrollLeft = left;
    const on = $('.active', host);
    if (on) {
      const box = host.getBoundingClientRect();
      const b = on.getBoundingClientRect();
      if (b.left < box.left || b.right > box.right) {
        host.scrollLeft += b.left - box.left - (box.width - b.width) / 2;
      }
    }
  }

  function renderControls() {
    const sorts = Sources.feeds[state.route.source].sorts;
    $('.g-sort').hidden = !sorts.length;
    if (!sorts.some(s => s[0] === state.sort)) { state.sort = sorts[0]?.[0] || ''; }
    $('#g-sort').innerHTML = sorts.map(s => `<option value="${s[0]}">${s[1]}</option>`).join('');
    $('#g-sort').value = state.sort;
  }

  // Switching site keeps the current search where the other site has one.
  function renderSites() {
    const r = state.route;
    const at = r.source;
    const q = r.query ? `/search/${encodeURIComponent(r.query)}` : '';
    const sites = Object.values(Sources.feeds)
      .map(f => [f.id, f.label, `#/${f.id}${f.searchable ? q : ''}`]);
    $('#g-sites').replaceChildren(...sites.map(([id, label, href]) => {
      const a = document.createElement('a');
      a.href = href;
      a.textContent = label;
      a.classList.toggle('active', id === at);
      if (id === at) { a.setAttribute('aria-current', 'page'); }
      return a;
    }));
  }

  function applyFilters() {
    const open = state.filtered[state.viewerIndex];
    const walls = state.walls.filter(w =>
      state.theme === 'both' || w.isLight === (state.theme === 'light'));
    state.filtered = walls;
    if (open) { state.viewerIndex = walls.indexOf(open); }
  }

  function isSaved(w) {
    const pool = (Store.state && Store.state.wallpapers.user) || [];
    return pool.some(x => x.sourceId === w.id);
  }

  // Only pictures near the screen are downloaded. Ones that scroll away or belong
  // to a view that was left are stopped, so they do not slow down the rest.
  const wanted = new Set();

  function startImage(img) {
    if (img.getAttribute('src') || img.classList.contains('ready')) { return; }
    wanted.add(img);
    img.src = img.dataset.src;
  }

  function stopImage(img) {
    if (!wanted.delete(img)) { return; }
    img.removeAttribute('src');
  }

  const watcher = new IntersectionObserver(entries => {
    entries.forEach(e => {
      const img = e.target.firstElementChild;
      if (e.isIntersecting) { startImage(img); } else { stopImage(img); }
    });
  }, { rootMargin: '700px 0px' });

  function picture(src, alt, card) {
    const img = document.createElement('img');
    img.decoding = 'async';
    img.alt = alt;
    img.dataset.src = src;
    let tries = 2;
    img.addEventListener('load', () => {
      wanted.delete(img);
      img.classList.add('ready');
    });
    img.addEventListener('error', () => {
      if (!wanted.has(img)) { return; }
      if (!tries--) { wanted.delete(img); card.style.display = 'none'; return; }
      setTimeout(() => { if (wanted.has(img)) { img.src = src; } }, 400);
    });
    return img;
  }

  // Cards are reused when the grid is drawn again, which keeps loaded pictures.
  const cards = new WeakMap();

  function cardFor(w) {
    if (!cards.has(w)) { cards.set(w, wallCard(w)); }
    return cards.get(w);
  }

  function showCards(walls, append) {
    const list = walls.map(cardFor);
    const grid = $('#g-grid');
    if (append) {
      grid.append(...list);
    } else {
      const keep = new Set(list);
      [...grid.children].forEach(el => {
        if (keep.has(el)) { return; }
        watcher.unobserve(el);
        if (el.firstElementChild) { stopImage(el.firstElementChild); }
      });
      grid.replaceChildren(...list);
      // The first screenful does not wait to be measured.
      list.slice(0, 12).forEach(el => {
        el.firstElementChild.fetchPriority = 'high';
        startImage(el.firstElementChild);
      });
    }
    list.forEach(el => { watcher.observe(el); });
  }

  function showSkeleton() {
    showCards([]);
    $('#g-grid').replaceChildren(...Array.from({ length: 12 }, () => {
      const el = document.createElement('div');
      el.className = 'g-skel';
      return el;
    }));
  }

  function wallCard(w) {
    const el = document.createElement('article');
    el.className = 'g-card';
    if (/^#[0-9a-f]{6}$/i.test(w.color || '')) { el.style.backgroundColor = w.color; }
    el.appendChild(picture(w.thumb || w.src, w.name, el));

    const ov = document.createElement('div');
    ov.className = 'g-overlay';
    ov.innerHTML =
      `<div class="g-card-name">${esc(w.name)}</div>${w.width ? `<div class="g-card-size">${w.width} × ${w.height}</div>` : ''}<div class="g-card-actions"><button class="g-btn g-btn-primary${isSaved(w) ? ' added' : ''}" data-add>${isSaved(w) ? 'Added' : 'Add to BookMarkle'}</button><button class="g-icon-btn" data-open title="Preview"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5.4A1.6 1.6 0 0116.4 21H4.6A1.6 1.6 0 013 19.4V7.6A1.6 1.6 0 014.6 6H10"/></svg></button></div>`;
    el.appendChild(ov);

    ov.querySelector('[data-add]').addEventListener('click', function (e) {
      e.stopPropagation();
      addWallpaper(w, this);
    });
    el.addEventListener('click', () => { openViewer(state.filtered.indexOf(w)); });
    return el;
  }

  function statusText() {
    if (!state.loaded) { return 'Loading wallpapers...'; }
    if (state.checking) { return state.checking; }
    const n = state.filtered.length;
    if (state.loadingMore) { return 'Loading more...'; }
    const of = state.total && state.theme === 'both' ? ` of ${state.total.toLocaleString('en')}` : '';
    if (!n) { return state.next ? `No ${state.theme === 'both' ? '' : `${state.theme} `}wallpapers so far.` : 'No wallpapers found.'; }
    return `${n}${of} wallpapers${state.next ? '' : '. That is all of them.'}`;
  }

  function renderGrid() {
    showCards(state.filtered);
    paintStatus();
  }

  function paintStatus() {
    $('#g-status').textContent = statusText();
    if (state.loaded && state.next && !state.loadingMore && !state.checking) {
      const b = document.createElement('button');
      b.className = 'g-btn';
      b.textContent = 'Load more';
      b.addEventListener('click', () => { emptyLoads = 0; loadMore(); });
      $('#g-status').appendChild(b);
    }
  }

  function nearEnd() {
    return $('#g-status').getBoundingClientRect().top < window.innerHeight + 1500;
  }

  // Stops scrolling through page after page when a filter matches almost nothing.
  let emptyLoads = 0;

  // Both "load more" and Shuffle draw from here, never at the same time twice.
  function takeNext() {
    if (isMainMix()) { try { localStorage.removeItem(MIX_KEY); } catch { /* optional */ } }
    if (!ahead) {
      const job = loadFeed(state.route, state.next);
      ahead = job;
      job.catch(() => { if (ahead === job) { ahead = null; } });
    }
    return ahead;
  }

  async function prepareNext() {
    const token = loadToken;
    if (!state.next || ahead) { return; }
    const job = loadFeed(state.route, state.next);
    ahead = job;
    let data = null;
    try { data = await job; } catch { if (ahead === job) { ahead = null; } }
    if (!data || token !== loadToken || ahead !== job) { return; }
    if (isMainMix()) { saveMix(data.walls); }
    // Its first pictures are fetched too, once those on screen are in.
    for (let i = 0; wanted.size && i < 40; i++) {
      await new Promise(done => { setTimeout(done, 250); });
      if (token !== loadToken || ahead !== job) { return; }
    }
    data.walls.slice(0, 12).forEach(w => {
      const img = new Image();
      img.fetchPriority = 'low';
      img.src = w.thumb || w.src;
    });
  }

  async function loadMore() {
    if (!state.loaded || !state.next || state.loadingMore || state.checking) { return; }
    const token = loadToken;
    state.loadingMore = true;
    paintStatus();
    try {
      const data = await takeNext();
      if (token !== loadToken) { return; }
      ahead = null;
      const have = new Set(state.walls.map(w => w.id));
      const fresh = data.walls.filter(w => !have.has(w.id));
      if (state.theme !== 'both') { await Catalog.analyseAll(fresh); }
      if (token !== loadToken) { return; }

      const before = state.filtered;
      state.next = data.next;
      state.walls = state.walls.concat(fresh);
      state.loadingMore = false;
      applyFilters();
      const grid = $('#g-grid');
      const added = state.filtered.length - before.length;
      if (grid.children.length === before.length && before.every((w, i) => state.filtered[i] === w)) {
        showCards(state.filtered.slice(before.length), true);
        paintStatus();
      } else {
        renderGrid();
      }
      emptyLoads = added > 0 ? 0 : emptyLoads + 1;
      prepareNext();
      if (nearEnd() && emptyLoads < 4) { loadMore(); }
    } catch (err) {
      if (token !== loadToken) { return; }
      state.loadingMore = false;
      paintStatus();
      toast(`Could not load more: ${err.message}`, true);
    }
  }

  // Light or dark is not published by the site, so it is read from the previews.
  async function refresh() {
    const token = loadToken;
    const walls = state.walls;
    if (state.theme !== 'both' && walls.some(w => w.isLight === null)) {
      state.checking = 'Checking colours...';
      applyFilters();
      renderGrid();
      await Catalog.analyseAll(walls, (done, total) => {
        if (token !== loadToken) { return; }
        state.checking = `Checking colours... ${done} of ${total}`;
        if (done % 8 === 0) { applyFilters(); renderGrid(); }
        paintStatus();
      });
      if (token !== loadToken) { return; }
    }
    state.checking = '';
    applyFilters();
    renderGrid();
    emptyLoads = 0;
    if (nearEnd()) { loadMore(); }
  }

  async function loadFeed(r, next) {
    const feed = Sources.feeds[r.source];
    const data = await feed.load({ chip: r.chip, query: r.query, sort: state.shuffled ? 'random' : state.sort, next: next === FROM_START ? null : next });
    // Sites without a random order of their own are shuffled here.
    const items = state.shuffled ? Sources.shuffle(data.items) : data.items;
    const chosen = feed.chips.find(c => c.id === r.chip) || feed.chips[0];
    return {
      title: r.query ? `Results for "${r.query}"` : chosen.label,
      walls: items,
      next: data.next,
      total: data.total
    };
  }

  function remember() {
    if (!state.loaded || state.shuffled) { return; }
    const { walls, next, total } = state;
    views.delete(state.key);
    views.set(state.key, { walls, next, total, ahead, title: $('#g-title').textContent });
    if (views.size > 12) { views.delete(views.keys().next().value); }
  }

  async function show(data) {
    state.walls = [...new Map(data.walls.map(w => [w.id, w])).values()];
    state.next = data.next || null;
    state.total = data.total || 0;
    state.loaded = true;
    $('#g-title').textContent = data.title;
    await refresh();
    prepareNext();
  }

  async function go({ fresh } = {}) {
    remember();
    const token = ++loadToken;
    const r = readRoute();
    closeViewer();
    Object.assign(state, {
      route: r, loaded: false, checking: '', walls: [], filtered: [],
      next: null, total: 0, loadingMore: false
    });
    ahead = null;

    $('#g-search').value = r.query || '';
    renderSites();
    renderChips();
    renderControls();
    state.key = viewKey();
    const chosen = Sources.feeds[r.source].chips.find(c => c.id === r.chip);
    const title = r.query ? `Results for "${r.query}"` : chosen.label;
    $('#g-title').textContent = title;
    window.scrollTo(0, 0);

    const seen = !fresh && views.get(state.key);
    if (seen) {
      ahead = seen.ahead;
      show(seen);
      return;
    }
    let mix = !fresh && isMainMix() && takeMix();
    if (!mix && !fresh && isMainMix()) {
      // Nothing prepared yet: the bundled ones need no internet, the rest follow below.
      const local = await Sources.feeds.bundled.load({}).catch(() => null);
      if (token !== loadToken) { return; }
      if (local?.items.length) { mix = Sources.shuffle(local.items); }
    }
    if (mix) {
      show({ walls: mix, next: FROM_START, title });
      return;
    }

    showSkeleton();
    paintStatus();
    try {
      const data = await loadFeed(r, null);
      if (token !== loadToken) { return; }
      await show(data);
    } catch (err) {
      if (token !== loadToken) { return; }
      console.warn('Gallery:', err);
      showCards([]);
      $('#g-title').textContent = 'Could not load';
      $('#g-status').textContent = `${r.source === 'all' ? 'The wallpapers' : Sources.feeds[r.source].label} could not be loaded (${err.message}). Try another tab above.`;
      const b = document.createElement('button');
      b.className = 'g-btn';
      b.textContent = 'Try again';
      b.addEventListener('click', () => { go({ fresh: true }); });
      $('#g-status').appendChild(b);
    }
  }

  // In a random view the prepared next page is already a new mix, so it is used.
  async function shuffleNow() {
    const ready = state.loaded && state.next && state.sort === 'random';
    if (Sources.feeds[state.route.source].sorts.some(x => x[0] === 'random')) { state.sort = 'random'; }
    else { state.shuffled = true; }
    if (!ready) {
      Sources.forget();
      go({ fresh: true });
      return;
    }
    const token = ++loadToken;
    closeViewer();
    state.loadingMore = false;
    state.checking = '';
    const title = $('#g-title').textContent;
    const { total } = state;
    window.scrollTo(0, 0);
    const job = takeNext();
    const quick = await Promise.race([job.catch(() => null), new Promise(ok => { setTimeout(ok, 60); })]);
    if (token !== loadToken) { return; }
    if (!quick) {
      state.loaded = false;
      showSkeleton();
      paintStatus();
    }
    let data = null;
    try { data = await job; } catch { /* start over below */ }
    if (token !== loadToken) { return; }
    ahead = null;
    if (!data?.walls.length) { state.loaded = false; go({ fresh: true }); return; }
    show({ ...data, title, total });
  }

  let storeReady = null;

  async function addWallpaper(w, btn) {
    await storeReady;
    if (isSaved(w)) { toast(`"${w.name}" is already in your wallpapers`); return; }
    btn.disabled = true;
    btn.textContent = 'Adding...';
    try {
      // The small preview is enough for the colours, so big files need no waiting.
      await Catalog.analyse(w);
      const isLight = w.isLight;
      const entry = Store.addUserWallpaper({
        sourceId: w.id,
        name: w.name,
        src: w.src,
        thumb: w.builtin ? null : w.thumb,
        source: w.source,
        isLight,
        style: w.style
      });
      Store.setTheme(isLight ? 'light' : 'dark');
      Store.applyWallpaperToTheme(entry, isLight ? 'light' : 'dark');
      if (Originals.isRemote(w.src)) { Originals.save(w.src).catch(() => { /* the new tab tries again */ }); }
      btn.textContent = 'Added';
      btn.classList.add('added');
      toast(`"${w.name}" added and applied`);
    } catch {
      btn.textContent = 'Add to BookMarkle';
      toast('Could not load that wallpaper', true);
    }
    btn.disabled = false;
  }

  async function download(w, btn) {
    btn.disabled = true;
    btn.textContent = 'Downloading...';
    try {
      await Catalog.saveFile(w);
      toast(`Saved "${w.name}"`);
    } catch {
      toast('Could not download that wallpaper', true);
    }
    btn.disabled = false;
    btn.textContent = 'Download';
  }

  function openViewer(index) {
    state.viewerIndex = index;
    $('#g-viewer').hidden = false;
    document.body.style.overflow = 'hidden';
    paintViewer();
  }

  function closeViewer() {
    $('#g-viewer').hidden = true;
    document.body.style.overflow = '';
    state.viewerIndex = -1;
  }

  function step(delta) {
    const n = state.filtered.length;
    if (!n) { return; }
    if (delta > 0 && state.viewerIndex >= n - 4) { loadMore(); }
    state.viewerIndex = (state.viewerIndex + delta + n) % n;
    paintViewer();
  }

  function paintViewer() {
    const w = state.filtered[state.viewerIndex];
    if (!w) { return; }
    const img = $('#g-viewer-img');
    img.src = w.thumb || w.src;
    img.alt = w.name;
    // The preview stands in until the full-size file has arrived.
    const full = new Image();
    full.onload = () => {
      if (state.filtered[state.viewerIndex] === w) { img.src = w.src; }
    };
    let tries = 2;
    full.onerror = () => { if (tries--) { setTimeout(() => { full.src = w.src; }, 600); } };
    full.src = w.src;
    $('#g-viewer-title').textContent = w.name;
    $('#g-viewer-sub').textContent = [
      Sources.names[w.source],
      w.width ? `${w.width} × ${w.height}` : '',
      w.bytes ? `${(w.bytes / 1048576).toFixed(1)} MB` : '',
      `${state.viewerIndex + 1} of ${state.filtered.length}`
    ].filter(Boolean).join(' · ');

    const src = $('#g-viewer-source');
    src.hidden = !w.page;
    if (w.page) {
      src.href = w.page;
      src.textContent = `View on ${Sources.names[w.source]}`;
    }

    const add = $('#g-viewer-add');
    const saved = isSaved(w);
    add.textContent = saved ? 'Added' : 'Add to BookMarkle';
    add.classList.toggle('added', saved);
  }

  function bind() {
    $('#g-theme').addEventListener('click', function (e) {
      const b = e.target.closest('[data-theme]');
      if (!b) { return; }
      state.theme = b.dataset.theme;
      Array.prototype.forEach.call(this.children, c => {
        c.classList.toggle('active', c === b);
      });
      if (state.loaded) { refresh(); }
    });

    $('#g-search').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') { return; }
      const q = this.value.trim();
      const at = Sources.feeds[state.route.source].searchable ? state.route.source : 'all';
      location.hash = q ? `#/${at}/search/${encodeURIComponent(q)}` : `#/${at}`;
    });

    $('#g-sort').addEventListener('change', function () {
      state.sort = this.value;
      state.shuffled = false;
      go();
    });

    $('#g-chips').addEventListener('wheel', function (e) {
      if (!e.deltaY || this.scrollWidth <= this.clientWidth) { return; }
      e.preventDefault();
      this.scrollLeft += e.deltaY;
    }, { passive: false });

    $('#g-shuffle').addEventListener('click', shuffleNow);

    $('#g-close').addEventListener('click', closeViewer);
    $('#g-prev').addEventListener('click', () => { step(-1); });
    $('#g-next').addEventListener('click', () => { step(1); });
    $('#g-viewer').addEventListener('click', function (e) {
      if (e.target === this) { closeViewer(); }
    });
    $('#g-viewer-add').addEventListener('click', function () {
      const w = state.filtered[state.viewerIndex];
      if (w) { addWallpaper(w, this); }
    });
    $('#g-viewer-download').addEventListener('click', function () {
      const w = state.filtered[state.viewerIndex];
      if (w) { download(w, this); }
    });

    document.addEventListener('keydown', e => {
      if ($('#g-viewer').hidden) { return; }
      if (e.key === 'Escape') { closeViewer(); }
      if (e.key === 'ArrowLeft') { step(-1); }
      if (e.key === 'ArrowRight') { step(1); }
    });

    $('#g-back').addEventListener('click', e => {
      e.preventDefault();
      if (chrome.tabs && chrome.tabs.update) {
        chrome.tabs.update({ url: chrome.runtime.getURL('newtab.html') });
      } else {
        location.href = 'newtab.html';
      }
    });

    window.addEventListener('scroll', () => { if (nearEnd()) { loadMore(); } }, { passive: true });
    window.addEventListener('hashchange', () => {
      state.shuffled = false;
      go();
    });
  }

  bind();
  // Saved data can be large, so the gallery opens without waiting for it.
  storeReady = Store.load().then(() => {
    state.walls.filter(isSaved).forEach(w => {
      const b = $('[data-add]', cardFor(w));
      b.textContent = 'Added';
      b.classList.add('added');
    });
  });
  storeReady.catch(err => { toast(`Could not open your saved data. ${err?.message || ''}`, true); });
  go();
})();
