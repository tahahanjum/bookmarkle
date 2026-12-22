(global => {
  'use strict';

  // Full HD and landscape, for every site in this file.
  const MIN_WIDTH = 1920;
  const MIN_HEIGHT = 1080;
  const MIN_RATIO = 1.3;

  function isFullHd(w, h) {
    return w >= MIN_WIDTH && h >= MIN_HEIGHT && w / h >= MIN_RATIO;
  }

  // Repeated requests within five minutes are answered from memory.
  const recent = new Map();

  function getJson(url) {
    const hit = recent.get(url);
    if (hit && Date.now() - hit.at < 300000) { return hit.job; }
    const job = fetchJson(url);
    recent.set(url, { at: Date.now(), job });
    job.catch(() => { recent.delete(url); });
    if (recent.size > 60) { recent.delete(recent.keys().next().value); }
    return job;
  }

  async function fetchJson(url) {
    const r = await Catalog.request(url, 15000);
    if (r.status === 429) {
      throw Object.assign(new Error('too many requests, wait a minute'), { busy: true });
    }
    if (!r.ok) { throw new Error(`answered ${r.status}`); }
    return r.json();
  }

  function item(source, id, fields) {
    return {
      id: `${source}/${id}`,
      isLight: null,
      builtin: false,
      source,
      style: null,
      ...fields
    };
  }

  // "mixed" is a hidden category used by the main screen.
  function findChip(source, id) {
    if (source.mixed && id === 'mixed') { return source.mixed; }
    return source.chips.find(c => c.id === id) || source.chips[0];
  }

  function shuffle(list) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // Wallhaven's safe rating still allows suggestive art, so these tags are left out.
  const LEFT_OUT = ['ass', 'cleavage', 'bikini', 'swimwear', 'underwear', 'panties', 'lingerie', 'pantyhose',
    'stockings', 'thighs', 'thigh-highs', 'boobs', 'feet']
    .map(t => `-${t}`).join(' ');

  // How deep into a category's best-loved pages a random pick may land.
  const RANDOM_PAGES = 100;

  // Every load() resolves to { items, next }. "next" is handed back to get the
  // following page and is null at the end.

  // Spreads several lists evenly through one another.
  function weave(lists) {
    return lists
      .flatMap(list => list.map((w, i) => ({ w, at: (i + 0.5) / list.length })))
      .sort((a, b) => a.at - b.at)
      .map(x => x.w);
  }

  const HEROES = [
    ['goku', 'Goku', 'son goku'], ['luffy', 'Luffy', 'monkey d. luffy'],
    ['naruto-uzumaki', 'Naruto Uzumaki', 'uzumaki naruto'], ['gojo', 'Gojo', 'gojo satoru'],
    ['zoro', 'Zoro', 'roronoa zoro'], ['tanjiro', 'Tanjiro', 'kamado tanjirou'],
    ['my-hero-academia', 'My Hero Academia', 'my hero academia'], ['saitama', 'Saitama', 'saitama'],
    ['ichigo', 'Ichigo', 'kurosaki ichigo'], ['vegeta', 'Vegeta', 'vegeta'],
    ['sasuke', 'Sasuke', 'uchiha sasuke'], ['itachi', 'Itachi', 'uchiha itachi'],
    ['kakashi', 'Kakashi', 'hatake kakashi'], ['eren', 'Eren Yeager', 'eren yeager'],
    ['levi', 'Levi', 'levi ackerman'], ['deku', 'Deku', 'midoriya izuku'],
    ['guts', 'Guts', 'guts berserk'], ['edward-elric', 'Edward Elric', 'edward elric'],
    ['killua', 'Killua', 'killua zoldyck'], ['sukuna', 'Sukuna', 'ryomen sukuna'],
    ['jin-woo', 'Sung Jin-Woo', 'sung jin-woo']
  ].map(h => ({ id: h[0], label: h[1], cat: '010', q: h[2] }));

  const wallhaven = {
    id: 'wallhaven',
    label: 'Art',
    searchable: true,
    sorts: [['favorites', 'Most loved'], ['date_added', 'Newest'], ['views', 'Most viewed'], ['random', 'Random']],
    // cat: general, anime, people
    chips: [
      { id: 'anime', label: 'Anime', cat: '010' },
      { id: 'anime-heroes', label: 'Anime Heroes', mix: HEROES },
      { id: 'anime-4k', label: 'Anime 4K', cat: '010', min: '3840x2160' },
      { id: 'anime-scenery', label: 'Anime Scenery', cat: '010', q: 'landscape' },
      { id: 'one-piece', label: 'One Piece', cat: '010', q: 'one piece' },
      { id: 'naruto', label: 'Naruto', cat: '010', q: 'naruto' },
      { id: 'demon-slayer', label: 'Demon Slayer', cat: '010', q: 'kimetsu no yaiba' },
      { id: 'jujutsu-kaisen', label: 'Jujutsu Kaisen', cat: '010', q: 'jujutsu kaisen' },
      { id: 'attack-on-titan', label: 'Attack on Titan', cat: '010', q: 'shingeki no kyojin' },
      { id: 'dragon-ball', label: 'Dragon Ball', cat: '010', q: 'dragon ball' },
      { id: 'ghibli', label: 'Studio Ghibli', cat: '010', q: 'studio ghibli' },
      ...HEROES,
      { id: 'everything', label: 'Everything', cat: '110' },
      { id: 'nature', label: 'Nature', cat: '100', q: 'nature' },
      { id: 'forest', label: 'Forests', cat: '100', q: 'forest' },
      { id: 'mountains', label: 'Mountains', cat: '100', q: 'mountains' },
      { id: 'ocean', label: 'Oceans', cat: '100', q: 'sea' },
      { id: 'beach', label: 'Beaches', cat: '100', q: 'beach' },
      { id: 'sunset', label: 'Sunsets', cat: '100', q: 'sunset' },
      { id: 'waterfall', label: 'Waterfalls', cat: '100', q: 'waterfall' },
      { id: 'lake', label: 'Lakes', cat: '100', q: 'lake' },
      { id: 'flowers', label: 'Flowers', cat: '100', q: 'flowers' },
      { id: 'snow', label: 'Snow', cat: '100', q: 'snow' },
      { id: 'autumn', label: 'Autumn', cat: '100', q: 'autumn' },
      { id: 'night-sky', label: 'Night Sky', cat: '100', q: 'night sky' },
      { id: 'games', label: 'Games', cat: '100', q: 'video games' },
      { id: 'city', label: 'City', cat: '100', q: 'cityscape' },
      { id: 'cars', label: 'Cars', cat: '100', q: 'car' },
      { id: 'space', label: 'Space', cat: '100', q: 'space' },
      { id: 'cyberpunk', label: 'Cyberpunk', cat: '110', q: 'cyberpunk' },
      { id: 'fantasy', label: 'Fantasy', cat: '100', q: 'fantasy art' },
      { id: 'minimal', label: 'Minimal', cat: '110', q: 'minimalism' },
      { id: 'abstract', label: 'Abstract', cat: '100', q: 'abstract' },
      { id: 'animals', label: 'Animals', cat: '100', q: 'animals' }
    ],
    async load({ chip, query, sort, next }) {
      const c = query ? { label: query, cat: '110', q: query } : findChip(this, chip);
      if (c.mix) { return this.rotate(c.mix, sort, next); }
      return this.fetchPage(c, sort, next);
    },

    // Three heroes at a time, so every hero turns up while scrolling.
    async rotate(list, sort, next) {
      const start = list.map(c => ({ c, at: null }));
      const line = next || (sort === 'random' ? shuffle(start) : start);
      const turn = line.slice(0, 3);
      const pages = await Promise.all(turn.map(x => this.fetchPage(x.c, sort, x.at)));
      const rest = line.slice(3);
      pages.forEach((p, i) => { if (p.next) { rest.push({ c: turn[i].c, at: p.next }); } });
      return { items: weave(pages.map(p => p.items)), next: rest.length ? rest : null };
    },

    async fetchPage(c, sort, next) {
      // Picks random pages of well-loved wallpapers, so random stays good looking.
      const dip = sort === 'random' && c.dip;
      const at = dip ? { page: 1 + Math.floor(Math.random() * RANDOM_PAGES) } : next || { page: 1 };
      const p = new URLSearchParams({
        categories: c.cat,
        purity: '100',
        atleast: c.min || `${MIN_WIDTH}x${MIN_HEIGHT}`,
        ratios: 'landscape',
        sorting: dip ? 'favorites' : sort,
        order: 'desc',
        page: at.page
      });
      p.set('q', `${c.q || ''} ${LEFT_OUT}`.trim());
      if (at.seed) { p.set('seed', at.seed); }
      const json = await getJson(`https://wallhaven.cc/api/v1/search?${p}`);
      const items = json.data
        .filter(w => w.purity === 'sfw' && isFullHd(w.dimension_x, w.dimension_y))
        .map(w => item('wallhaven', w.id, {
          name: `${c.label} ${w.id}`,
          src: w.path,
          thumb: w.thumbs.large,
          page: w.url,
          width: w.dimension_x,
          height: w.dimension_y,
          bytes: w.file_size,
          color: w.colors?.[0]
        }));
      const more = dip || json.meta.current_page < json.meta.last_page;
      return {
        items,
        total: json.meta.total,
        next: more ? { page: at.page + 1, seed: json.meta.seed } : null
      };
    }
  };

  // Every big category, for the main screen.
  wallhaven.mixed = {
    id: 'mixed',
    label: 'Mixed',
    mix: wallhaven.chips
      .filter(c => ['anime', 'anime-4k', 'everything', 'nature', 'forest', 'mountains', 'ocean', 'beach',
        'sunset', 'lake', 'flowers', 'snow', 'autumn', 'night-sky', 'games', 'city', 'cars', 'space',
        'cyberpunk', 'fantasy', 'minimal', 'abstract', 'animals'].includes(c.id))
      .map(c => ({ ...c, dip: true }))
  };

  const nasa = {
    id: 'nasa',
    label: 'Space',
    searchable: true,
    sorts: [],
    chips: [
      ['nebula', 'Nebulas'], ['galaxy', 'Galaxies'], ['earth from space', 'Earth'],
      ['milky way', 'Milky Way'], ['aurora', 'Auroras'], ['moon', 'Moon'], ['mars', 'Mars'],
      ['jupiter', 'Jupiter'], ['saturn', 'Saturn'], ['sun', 'Sun'],
      ['spacewalk', 'Spacewalks'], ['rocket launch', 'Launches'], ['james webb', 'James Webb']
    ].map(c => ({ id: c[0].replace(/ /g, '-'), label: c[1], q: c[0] })),
    async load({ chip, query, next }) {
      if (!query && chip === 'mixed') {
        const line = next || shuffle(this.chips);
        const { items } = await this.load({ chip: line[0].id });
        return { items: shuffle(items).slice(0, 12), next: line.length > 1 ? line.slice(1) : null };
      }
      const page = next || 1;
      const p = new URLSearchParams({
        q: query || findChip(this, chip).q, media_type: 'image', page_size: 100, page
      });
      const { collection } = await getJson(`https://images-api.nasa.gov/search?${p}`);
      const items = [];
      collection.items.forEach(row => {
        const info = row.data?.[0];
        const files = (row.links || [])
          .filter(l => l.render === 'image' && /\.(jpe?g|png)$/i.test(l.href))
          .sort((a, b) => b.width - a.width);
        const big = files.find(f => isFullHd(f.width, f.height));
        if (!info || !big) { return; }
        const small = files.filter(f => f.width >= 480).pop() || big;
        const link = f => encodeURI(decodeURI(f.href)).replace(/^http:/, 'https:');
        items.push(item('nasa', info.nasa_id, {
          name: info.title,
          src: link(big),
          thumb: link(small),
          page: `https://images.nasa.gov/details/${encodeURIComponent(info.nasa_id)}`,
          width: big.width,
          height: big.height,
          bytes: big.size
        }));
      });
      const more = (collection.links || []).some(l => l.rel === 'next');
      return { items, next: more ? page + 1 : null };
    }
  };

  // Unsplash itself needs an API key. Picsum is a free mirror of its photos.
  const unsplash = {
    id: 'unsplash',
    // Its pictures take seconds to arrive, so they never fill the first screen.
    slow: true,
    label: 'Photos',
    searchable: false,
    sorts: [],
    chips: [{ id: 'photos', label: 'All photos' }],
    async load({ sort, next }) {
      // The mirror holds about ten pages.
      const line = next || (sort === 'random' ? shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) : null);
      const page = Array.isArray(line) ? line[0] : line || 1;
      const rows = await getJson(`https://picsum.photos/v2/list?page=${page}&limit=100`);
      const items = rows.filter(r => isFullHd(r.width, r.height)).map(r => {
        const width = Math.min(r.width, 2560);
        const height = Math.round(r.height * width / r.width);
        return item('unsplash', r.id, {
          name: `Photo by ${r.author}`,
          src: `https://picsum.photos/id/${r.id}/${width}/${height}.jpg`,
          thumb: `https://picsum.photos/id/${r.id}/480/${Math.round(480 * height / width)}.webp`,
          page: r.url,
          width,
          height
        });
      });
      if (Array.isArray(line)) { return { items: shuffle(items), next: line.length > 1 ? line.slice(1) : null }; }
      return { items, next: rows.length === 100 ? page + 1 : null };
    }
  };

  // Wallpaper Cave only publishes albums. They are opened here, a few at a time,
  // so the gallery shows nothing but wallpapers.
  const cave = {
    id: 'cave',
    label: 'Albums',
    searchable: true,
    sorts: [],
    chips: [{ id: 'featured', label: 'Featured' }, ...Catalog.CATEGORIES],
    async start(chip, query) {
      if (query) { return { queue: (await Catalog.search(query)).albums, subs: [], items: [] }; }
      if (chip === 'mixed') {
        const line = shuffle(this.chips.slice(1));
        const tops = await Promise.allSettled(line.splice(0, 3).map(c => Catalog.loadCategory(c.id)));
        const queue = tops.flatMap(t => (t.status === 'fulfilled' ? t.value.albums : []));
        if (!queue.length) { throw tops[0].reason || new Error('no albums'); }
        return { queue: shuffle(queue), subs: line, items: [] };
      }
      const c = findChip(this, chip);
      if (c.id === 'featured') {
        const d = await Catalog.loadRemote();
        if (d.error) { throw new Error(d.error); }
        return { queue: d.albums, subs: [], items: d.items };
      }
      const d = await Catalog.loadCategory(c.id);
      return { queue: d.albums, subs: d.subs, items: [] };
    },
    async load({ chip, query, sort, next }) {
      let at = next;
      if (!at) {
        const first = await this.start(chip, query);
        at = { queue: sort === 'random' ? shuffle(first.queue) : first.queue.slice(), subs: first.subs.slice(), seen: new Set(first.queue.map(a => a.slug)) };
        if (first.items.length) { return { items: first.items, next: at.queue.length ? at : null }; }
      }
      let items = [];
      let failure = null;
      for (let round = 0; round < 4 && !items.length; round++) {
        if (!at.queue.length && at.subs.length) {
          const more = await Catalog.loadCategory(at.subs.shift().id);
          more.albums.forEach(a => {
            if (!at.seen.has(a.slug)) { at.seen.add(a.slug); at.queue.push(a); }
          });
        }
        const turn = at.queue.splice(0, 3);
        const done = await Promise.allSettled(turn.map(a => Catalog.loadAlbum(a.slug)));
        const ok = done.filter(d => d.status === 'fulfilled').map(d => (chip === 'mixed' ? shuffle(d.value.items).slice(0, 8) : d.value.items));
        failure = done.length && !ok.length ? done[0].reason : null;
        items = weave(ok);
        if (!at.queue.length && !at.subs.length) { break; }
      }
      if (failure) { throw failure; }
      return { items, next: at.queue.length || at.subs.length ? at : null };
    }
  };

  const bundled = {
    id: 'bundled',
    label: 'Bundled',
    searchable: false,
    sorts: [],
    chips: [{ id: 'bundled', label: 'Bundled' }],
    async load() { return { items: await Catalog.loadBuiltin(), next: null }; }
  };

  // The main screen: [site, category, how many per helping].
  const all = {
    id: 'all',
    label: 'All',
    searchable: true,
    sorts: [['random', 'Random'], ...wallhaven.sorts.filter(x => x[0] !== 'random')],
    chips: [
      { id: 'everything', label: 'Everything', parts: [
        [wallhaven, 'mixed', 34], [wallhaven, 'anime-heroes', 8], [cave, 'mixed', 12],
        [unsplash, 'photos', 6], [nasa, 'mixed', 4]] },
      { id: 'anime', label: 'Anime', parts: [[wallhaven, 'anime', 24], [cave, 'anime-manga', 16]] },
      { id: 'anime-heroes', label: 'Anime Heroes', parts: [[wallhaven, 'anime-heroes', 48]] },
      { id: 'nature', label: 'Nature', parts: [[wallhaven, 'nature', 24], [cave, 'nature', 16]] },
      { id: 'games', label: 'Games', parts: [[wallhaven, 'games', 24], [cave, 'games', 16]] },
      { id: 'space', label: 'Space', parts: [
        [wallhaven, 'space', 16], [nasa, 'galaxy', 8], [nasa, 'nebula', 8], [cave, 'universe', 12]] },
      { id: 'cars', label: 'Cars', parts: [[wallhaven, 'cars', 24], [cave, 'vehicles', 16]] },
      { id: 'city', label: 'City', parts: [[wallhaven, 'city', 24], [cave, 'places', 16]] },
      { id: 'movies', label: 'Movies & TV', parts: [[cave, 'movies', 24], [cave, 'tv-shows', 24]] },
      { id: 'photos', label: 'Photos', parts: [[unsplash, 'photos', 48]] }
    ],
    async load({ chip, query, sort, next }) {
      const parts = next || (query
        ? [[wallhaven, null, 24], [cave, null, 16], [nasa, null, 6]]
        : findChip(this, chip).parts
      ).map(([feed, id, share]) => ({ feed, id, share, buf: [], next: null, done: false, fails: 0, job: null }));

      function fill(p) {
        p.job ||= p.feed.load({ chip: p.id, query, sort, next: p.next })
          .then(d => {
            p.buf.push(...(sort === 'random' ? shuffle(d.items) : d.items));
            p.next = d.next;
            p.done = !d.next;
          })
          .catch(err => {
            p.error = err;
            // A site that is only busy gets a rest and joins in again later.
            if (err.busy) { p.restUntil = Date.now() + 20000; }
            else { p.done = ++p.fails > 1; }
          })
          .finally(() => { p.job = null; });
        return p.job;
      }

      // A slow site never holds up the others: it joins in on a later helping.
      // As soon as one has answered, the rest get a brief moment and no more.
      let deadline = 0;
      for (;;) {
        const jobs = parts
          .filter(p => !p.done && p.buf.length < p.share && !(p.restUntil > Date.now()))
          .map(fill);
        if (!jobs.length) { break; }
        const quickLeft = jobs.length > 0 && parts.some(p => !p.feed.slow && p.job);
        const have = parts.some(p => p.buf.length && !(p.feed.slow && quickLeft));
        if (have) { deadline ||= Date.now() + 200; }
        const left = deadline - Date.now();
        if (have && left <= 0) { break; }
        await Promise.race(have ? [...jobs, new Promise(ok => { setTimeout(ok, left); })] : jobs);
      }

      const picked = weave(parts.map(p => p.buf.splice(0, p.share)));
      const mixed = sort === 'random' ? shuffle(picked) : picked;
      const quick = mixed.filter(w => w.source !== 'unsplash');
      const top = quick.slice(0, 12);
      const items = top.concat(mixed.filter(w => !top.includes(w)));
      if (!items.length) {
        const failed = parts.find(p => p.restUntil > Date.now()) || (parts.every(p => p.error) && parts[0]);
        if (failed) { throw failed.error; }
      }
      return { items, next: parts.some(p => p.buf.length || !p.done) ? parts : null };
    }
  };

  global.Sources = {
    shuffle,
    forget: () => recent.clear(),
    feeds: { all, wallhaven, cave, nasa, unsplash, bundled },
    names: {
      wallhaven: 'Wallhaven', wallpapercave: 'Wallpaper Cave', nasa: 'NASA', unsplash: 'Unsplash', builtin: 'Bundled'
    }
  };
})(window);
