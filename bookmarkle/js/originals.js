// Keeps the full-size file of the wallpapers in use on this computer, so a new
// tab opens with the original instead of downloading it or showing a preview.
(global => {
  'use strict';

  const NAME = 'bookmarkle-originals';
  const LAST = 'bookmarkle:lastoriginal';
  const isRemote = src => /^(https?|stored):/.test(src || '');
  // The cache only takes web addresses, so stored uploads get a made-up one.
  const keyFor = src => new URL(src.replace(/^stored:/, 'https://bookmarkle.invalid/')).href;

  async function read(src) {
    const hit = await (await caches.open(NAME)).match(keyFor(src));
    return hit ? hit.blob() : null;
  }

  // The lock stops several open tabs from downloading the same file.
  function save(src) {
    return navigator.locks.request(`${NAME}:${src}`, async () => {
      const have = await read(src);
      if (have) { return have; }
      const blob = await Catalog.fetchImage(src);
      const cache = await caches.open(NAME);
      await cache.put(keyFor(src), new Response(blob, { headers: { 'Content-Type': blob.type } }));
      return blob;
    });
  }

  async function prune(keep) {
    const cache = await caches.open(NAME);
    const wanted = new Set(keep.filter(isRemote).map(keyFor));
    for (const req of await cache.keys()) {
      if (!wanted.has(req.url)) { await cache.delete(req); }
    }
  }

  function last() {
    try { return localStorage.getItem(LAST) || ''; } catch { return ''; }
  }

  function setLast(src) {
    try { localStorage.setItem(LAST, src); } catch { /* optional */ }
  }

  global.Originals = { isRemote, read, save, prune, last, setLast };
})(window);
