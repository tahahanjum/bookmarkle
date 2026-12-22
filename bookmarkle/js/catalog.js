(global => {
  'use strict';

  const SITE = 'https://wallpapercave.com';
  const CACHE_KEY = 'bookmarkle:wallpapercave';
  const OLD_CACHE_KEY = 'bookmarkle:catalog';
  const CACHE_TTL = 12 * 60 * 60 * 1000;

  // Desktop only: landscape shape and at least 1280px wide.
  const MIN_RATIO = 1.3;
  const MIN_WIDTH = 1280;
  const PHONE_WORDS = /\b(i?phones?|smartphones?|mobiles?(?! (?:suit|legends))|ipads?|tablets?|lock ?screens?|portrait|vertical)\b/i;

  const CATEGORIES = [
    ['nature', 'Nature'], ['anime-manga', 'Anime & Manga'], ['games', 'Games'],
    ['movies', 'Movies'], ['tv-shows', 'TV Shows'], ['universe', 'Universe'],
    ['vehicles', 'Vehicles'], ['places', 'Places'], ['abstract', 'Abstract'],
    ['fantasy', 'Fantasy'], ['characters', 'Characters'], ['design', 'Design'],
    ['technology', 'Technology'], ['sports', 'Sports'], ['music', 'Music'],
    ['pokemon', 'Pok\u00e9mon'], ['science', 'Science'], ['holidays', 'Holidays'],
    ['food-drinks', 'Food & Drinks'], ['culture', 'Culture'], ['history', 'History'],
    ['ambience', 'Ambience'], ['operating-systems', 'Operating Systems']
  ].map(c => ({ id: c[0], label: c[1] }));

  let builtinCache = null;
  let remoteCache = null;
  let inflight = null;

  function extUrl(p) {
    return (global.chrome?.runtime?.getURL)
      ? chrome.runtime.getURL(p)
      : p;
  }

  async function loadBuiltin() {
    if (builtinCache) { return builtinCache; }
    try {
      const r = await fetch(extUrl('wallpapers/manifest.json'));
      const rows = await r.json();
      builtinCache = rows.map(w => ({
          id: w.id,
          name: w.name,
          src: extUrl(w.file),
          thumb: extUrl(w.file),
          isLight: !!w.isLight,
          builtin: true,
          source: 'builtin',
          categoryId: 'bundled',

          style: {
            primary: w.accent,
            board: w.board || (w.isLight ? '#EFF0F1' : '#14161C'),
            opacity: typeof w.opacity === 'number' ? w.opacity : (w.isLight ? 0.35 : 0.5),
            blur: typeof w.blur === 'number' ? w.blur : 16
          }
      }));
    } catch {
      builtinCache = [];
    }
    return builtinCache;
  }

  // Wallpaper Cave has no public API, so its ordinary pages are read instead.
  const pages = new Map();

  // Connections to the site drop now and then, so failed requests get two more tries.
  async function request(url, timeout) {
    for (let left = 2; ; left--) {
      try {
        const r = await fetch(url, {
          credentials: 'omit',
          signal: timeout ? AbortSignal.timeout(timeout) : undefined
        });
        if (r.status < 500 || !left) { return r; }
      } catch (err) {
        if (!left) { throw err; }
      }
      await new Promise(done => { setTimeout(done, 400); });
    }
  }

  function getPage(path) {
    if (!pages.has(path)) {
      const job = (async () => {
        const r = await request(SITE + path, 12000);
        if (r.status === 404) { return null; }
        if (!r.ok) { throw new Error(`answered ${r.status}`); }
        return new DOMParser().parseFromString(await r.text(), 'text/html');
      })();
      job.catch(() => { pages.delete(path); });
      pages.set(path, job);
    }
    return pages.get(path);
  }

  function isDesktop(width, height) {
    return width >= MIN_WIDTH && width / height >= MIN_RATIO;
  }

  function wallpaper(file, name, width, height) {
    const id = file.replace(/\.\w+$/, '');
    return {
      id: `wallpapercave/${id}`,
      name: name || 'Wallpaper',
      src: `${SITE}/wp/${file}`,
      thumb: `${SITE}/fwp-510/${file}`,
      shape: `${SITE}/wpr/${file}`,
      page: `${SITE}/w/${id}`,
      width: width || 0,
      height: height || 0,
      isLight: null,
      builtin: false,
      source: 'wallpapercave',
      style: null
    };
  }

  function styleFor(pal) {
    return {
      primary: pal.accent,
      board: pal.isLight ? '#EFF0F1' : '#14161C',
      opacity: pal.isLight ? 0.35 : 0.5,
      blur: 16
    };
  }

  function fileOf(img) {
    const m = /\/([\w-]+\.(?:jpe?g|png|webp))$/i.exec(img?.getAttribute('src') || '');
    return m ? m[1] : null;
  }

  function parseAlbums(doc) {
    const seen = new Set();
    const out = [];
    doc.querySelectorAll('a.albumthumbnail, a.falbumthumbnail').forEach(a => {
      const slug = /^\/([\w-]+)$/.exec(a.getAttribute('href') || '')?.[1];
      const file = fileOf(a.querySelector('img'));
      if (!slug || !file || seen.has(slug)) { return; }
      const title = a.querySelector('.title')?.textContent || a.querySelector('img').alt;
      const name = title.replace(/\s+wallpapers?$/i, '').trim();
      if (PHONE_WORDS.test(name)) { return; }
      seen.add(slug);
      out.push({
        slug,
        name,
        count: parseInt(/\d+/.exec(a.getAttribute('title') || '')?.[0] || '0', 10),
        thumb: `${SITE}/fwp-510/${file}`
      });
    });
    return out;
  }

  function parseAlbumWallpapers(doc, name) {
    const out = [];
    doc.querySelectorAll('img.wimg').forEach(img => {
      const file = fileOf(img);
      const w = parseInt(img.getAttribute('width'), 10);
      const h = parseInt(img.getAttribute('height'), 10);
      if (file && isDesktop(w, h)) { out.push(wallpaper(file, img.alt || name, w, h)); }
    });
    return out;
  }

  // The page and the extension have different origins, so pixels are only
  // readable from a fetched blob, not from a plain <img>.
  async function readBitmap(url) {
    const r = await request(url);
    if (!r.ok) { throw new Error(`image ${r.status}`); }
    return createImageBitmap(await r.blob());
  }

  async function analyse(w) {
    if (w.isLight !== null) { return w; }
    const bmp = await readBitmap(w.width ? w.thumb : w.shape);
    const pal = ColorUtil.fromImage(bmp);
    w.ratio = bmp.width / bmp.height;
    w.isLight = pal.isLight;
    w.style = styleFor(pal);
    bmp.close();
    return w;
  }

  async function analyseAll(items, onProgress) {
    const queue = items.filter(w => w.isLight === null);
    let done = 0;
    const total = queue.length;
    async function worker() {
      while (queue.length) {
        const w = queue.shift();
        try { await analyse(w); } catch { /* left unknown */ }
        done++;
        if (onProgress) { onProgress(done, total); }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    return items;
  }

  async function readCache() {
    if (!global.chrome || !chrome.storage) { return null; }
    const res = await chrome.storage.local.get(CACHE_KEY);
    const hit = res && res[CACHE_KEY];
    const fresh = hit?.at && Date.now() - hit.at < CACHE_TTL && hit.data;
    return fresh ? hit.data : null;
  }

  async function writeCache(data) {
    if (!global.chrome || !chrome.storage) { return; }
    try {
      await chrome.storage.local.set({ [CACHE_KEY]: { at: Date.now(), data } });
      await chrome.storage.local.remove(OLD_CACHE_KEY);
    } catch { /* cache is optional */ }
  }

  async function fetchFeatured() {
    const doc = await getPage('/');
    if (!doc) { throw new Error('home page is missing'); }
    const found = [];
    doc.querySelectorAll('a[href^="/w/"] img[src^="/fwp-"]').forEach(img => {
      const file = fileOf(img);
      if (file && !PHONE_WORDS.test(img.alt)) {
        found.push(wallpaper(file, img.alt.replace(/\s+(desktop|pc)?\s*wallpaper$/i, '')));
      }
    });
    // The home page gives no sizes, so the shape comes from the preview image.
    await analyseAll(found);
    const data = {
      items: found.filter(w => w.ratio >= MIN_RATIO),
      albums: parseAlbums(doc)
    };
    if (data.items.length) { writeCache(data); }
    return data;
  }

  function loadRemote(force) {
    if (remoteCache && !force) { return Promise.resolve(remoteCache); }
    if (inflight && !force) { return inflight; }

    inflight = (async () => {
      let out;
      try {
        out = (force ? null : await readCache()) || await fetchFeatured();
        remoteCache = out;
      } catch (err) {
        out = { items: [], albums: [], error: String(err?.message || err) };
      }
      inflight = null;
      return out;
    })();

    return inflight;
  }

  async function loadCategory(id) {
    const doc = await getPage(`/categories/${id}`);
    if (!doc) { return { albums: [], subs: [] }; }
    const top = id.split('/')[0];
    const seen = new Set();
    const subs = [];
    doc.querySelectorAll(`a[href^="/categories/${top}/"]`).forEach(a => {
      const sub = /^\/categories\/([\w-]+\/([\w-]+))$/.exec(a.getAttribute('href'));
      if (!sub || seen.has(sub[1])) { return; }
      seen.add(sub[1]);
      const label = sub[2].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      subs.push({ id: sub[1], label });
    });
    return { albums: parseAlbums(doc), subs };
  }

  async function search(query) {
    const doc = await getPage(`/search?q=${encodeURIComponent(query)}`);
    return { albums: doc ? parseAlbums(doc) : [] };
  }

  async function loadAlbum(slug) {
    const doc = await getPage(`/${slug}`);
    if (!doc) { return { name: 'Album', items: [] }; }
    const name = (doc.querySelector('h1')?.textContent || 'Album').replace(/\s+wallpapers?$/i, '').trim();
    return { name, items: parseAlbumWallpapers(doc, name) };
  }

  async function fetchImage(src) {
    if (/^stored:/.test(src)) { return (await fetch(await Store.readImage(src))).blob(); }
    const url = /^(https?|data|blob|chrome-extension):/.test(src) ? src : extUrl(src);
    const r = await request(url);
    if (!r.ok) { throw new Error(`image ${r.status}`); }
    const blob = await r.blob();
    if (!blob.type.startsWith('image/')) { throw new Error('not an image'); }
    return blob;
  }

  // Saves a real file. Without the blob step a cross-site link just opens a tab.
  async function saveFile(w) {
    const blob = await fetchImage(w.src);
    const ext = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }[blob.type] || 'jpg';
    const base = String(w.name || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    const size = w.width ? `-${w.width}x${w.height}` : '';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${base || 'wallpaper'}${size}.${ext}`;
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); }, 60000);
  }

  async function loadAll(force) {
    const [builtin, remote] = await Promise.all([loadBuiltin(), loadRemote(force)]);
    return {
      builtin,
      remote: remote.items,
      albums: remote.albums,
      error: remote.error || null,
      all: builtin.concat(remote.items)
    };
  }

  global.Catalog = {
    SITE,
    CATEGORIES,
    loadBuiltin,
    loadRemote,
    loadAll,
    loadCategory,
    loadAlbum,
    search,
    request,
    analyse,
    analyseAll,
    readBitmap,
    styleFor,
    fetchImage,
    saveFile
  };
})(typeof window !== 'undefined' ? window : globalThis);
