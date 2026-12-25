(global => {
  'use strict';

  // The first gallery's image host. It has shut down, but old backups still link to it.
  const OLD_GALLERY = /^https:\/\/xbccmcszhnybxzlirjgk\.supabase\.co\//;

  function toDataUrl(blob) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
    return promise;
  }

  function imageLoads(url) {
    const { promise, resolve } = Promise.withResolvers();
    const img = new Image();
    const timer = setTimeout(() => resolve('timeout'), 15000);
    const finish = ok => { clearTimeout(timer); resolve(ok); };
    img.onload = () => finish('ok');
    img.onerror = () => finish('failed');
    img.src = url;
    return promise;
  }

  // Returns the backup text and how many images could only be kept as links.
  async function build() {
    const data = structuredClone(Store.state);
    const users = data.wallpapers.user;
    const themes = Object.values(data.themes);

    // A background that is also in the list is stored once and looked up again on import.
    themes.forEach(t => {
      if (users.some(w => w.id === t.wallpaperId && w.src === t.wallpaperSrc)) {
        t.wallpaperSrc = '';
        delete t.wallpaperThumb;
      }
    });

    // Deleted uploads exist nowhere else, so they go along too; the rest stay links.
    const trashed = data.trash.filter(t => t.kind === 'wallpaper' && /^stored:/.test(t.payload?.src)).map(t => t.payload);
    const jobs = users.concat(trashed).map(w => ({ box: w, key: 'src' }))
      .concat(themes.map(t => ({ box: t, key: 'wallpaperSrc' })))
      .filter(j => /^(https?|stored):/.test(j.box[j.key]));
    let missing = 0;

    async function worker() {
      while (jobs.length) {
        const j = jobs.shift();
        try {
          j.box[j.key] = await toDataUrl(await Catalog.fetchImage(j.box[j.key]));
          delete j.box.thumb;
          delete j.box.wallpaperThumb;
        } catch {
          missing++;
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    return { text: JSON.stringify(data, null, 2), missing };
  }

  async function download() {
    const { text, missing } = await build();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `bookmarkle-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); }, 60000);
    return missing;
  }

  // Loads a backup, dropping old-gallery wallpapers whose image is gone.
  async function restore(file) {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data?.pages) || !data.pages.length) { throw new Error('not a Bookmarkle backup'); }

    const users = (data.wallpapers?.user || []).filter(w => w && w.src);
    const themes = Object.entries(data.themes || {}).filter(([, t]) => t);

    themes.forEach(([, t]) => {
      if (!t.wallpaperSrc) { t.wallpaperSrc = users.find(w => w.id === t.wallpaperId)?.src || ''; }
    });

    const links = new Set(users.map(w => w.src)
      .concat(themes.map(([, t]) => t.wallpaperSrc))
      .filter(src => OLD_GALLERY.test(src)));
    const dead = new Set();
    if (navigator.onLine) {
      const results = await Promise.all([...links].map(async src => [src, await imageLoads(src)]));
      const hostUp = results.some(([, res]) => res === 'ok');
      const anyFailed = results.some(([, res]) => res === 'failed');
      results.forEach(([src, res]) => {
        // A slow link only counts as gone when nothing else on that host works.
        if (res === 'failed' || (res === 'timeout' && anyFailed && !hostUp)) { dead.add(src); }
      });
    }

    const kept = users.filter(w => !dead.has(w.src));
    data.wallpapers = { ...data.wallpapers, user: kept };
    // An empty theme is filled in with the default background and colours.
    themes.forEach(([mode, t]) => {
      if (dead.has(t.wallpaperSrc)) { data.themes[mode] = {}; }
    });

    await Store.importData(data);
    return users.length - kept.length;
  }

  global.Backup = { build, download, restore };
})(window);
