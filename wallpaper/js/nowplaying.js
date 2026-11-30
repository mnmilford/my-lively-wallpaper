/* SIGNAL//WALL — now-playing sources.
   Every source produces the same normalised track:
     { title, artist, album, art (img src), isPlaying, progressMs, durationMs, at (ms timestamp of progress), source }
   and calls SW.np.update(track | null).

   Sources
   - lively : Lively Wallpaper's built-in Windows media-session hook (livelyCurrentTrack). No Spotify API,
              no auth; works with the Spotify desktop app. Needs "--system-nowplaying" in LivelyInfo.json.
   - relay  : polls the droplet's /api/now-playing (server/server.js), which talks to the Spotify Web API.
              Used on macOS (Plash) or in any normal browser.
   - demo   : fake tracks with procedurally painted covers, to see the colour engine work with no music.
   - auto   : lively if it fires, else relay if it answers, else demo.

   Calm rules: a short gap (ad, 204, pause, skip) doesn't count as "nothing playing" for 15 s, so the
   palette and scene don't bounce; resuming the same song is not a track change. */
(function () {
  'use strict';
  const cfg = SW.cfg;
  const NULL_GRACE_MS = 15000;
  let current = null;          // what the HUD shows
  let lastReal = null;         // last non-null track (for "did the song change?")
  let currentKey = '';
  let mode = 'none';
  let gen = 0;                 // bumps on every mode change; stale async work checks it and bails
  let relayTimer = 0, demoTimer = 0, autoTimer = 0, nullTimer = 0;
  let livelyPayload;           // last raw livelyCurrentTrack payload (undefined = never received)

  const keyOf = t => t ? [t.title, t.artist, t.album, (t.art || '').length].join('|') : '';
  const sameSong = (a, b) => !!a && !!b && a.title === b.title && a.artist === b.artist;

  function fetchT(url, ms = 8000) {
    // AbortSignal.timeout isn't in older WKWebView; do it by hand
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), ms);
    return fetch(url, { cache: 'no-store', signal: ac.signal }).finally(() => clearTimeout(to));
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function update(track) {
    if (track && !track.title) track = null;
    if (!track) {
      // grace period: keep the last track (shown as paused) instead of dropping straight to "nothing"
      if (current && !nullTimer) {
        current = Object.assign({}, current, { isPlaying: false, progressMs: null, durationMs: null });
        SW.emit('progress', current);
        nullTimer = setTimeout(() => { nullTimer = 0; commit(null); }, NULL_GRACE_MS);
      } else if (!current) commit(null);
      return;
    }
    clearTimeout(nullTimer); nullTimer = 0;
    commit(track);
  }

  async function commit(track) {
    const key = keyOf(track);
    current = track;
    SW.emit('progress', track);
    if (key === currentKey) return;
    const trackChanged = !!track && !sameSong(lastReal, track);
    if (track) lastReal = track;
    currentKey = key;
    const myGen = gen;

    let palette = null;
    if (track && track.art) {
      try {
        const img = await loadImage(track.art);
        if (keyOf(current) !== key || myGen !== gen) return; // a newer track/mode arrived while loading
        palette = SW.color.extract(img);
      } catch (e) {
        console.warn('[np] art load/extract failed', e);
      }
    }
    SW.emit('track', { track, palette, trackChanged });
  }

  // ---------------- Lively ----------------
  function applyLively(data) {
    let o = null;
    try { o = data ? JSON.parse(data) : null; } catch (e) { o = null; }
    if (!o || !o.Title) { update(null); return; }
    let art = o.Thumbnail || '';
    if (art && !art.startsWith('data:')) art = 'data:image/png;base64,' + art; // Lively sends raw base64
    update({
      title: o.Title, artist: o.Artist || o.AlbumArtist || '', album: o.AlbumTitle || '',
      art, isPlaying: true, progressMs: null, durationMs: null, at: Date.now(), source: 'Windows media',
    });
  }
  window.livelyCurrentTrack = function (data) {
    SW.isLively = true;
    livelyPayload = data;
    if (mode !== 'lively' && (cfg.source === 'auto' || cfg.source === 'lively')) { setMode('lively'); return; } // setMode replays
    if (mode === 'lively') applyLively(data);
  };

  // ---------------- Relay (droplet) ----------------
  function relayBase() { return (cfg.relay || '').replace(/\/+$/, ''); }
  function relayUrl(path) {
    const u = new URL(relayBase() + path, location.href);
    if (cfg.key) u.searchParams.set('key', cfg.key);
    return u.toString();
  }

  async function pollRelay() {
    clearTimeout(relayTimer);
    if (mode !== 'relay') return;
    const myGen = gen;
    let next = cfg.pollMs;
    try {
      const r = await fetchT(relayUrl('/api/now-playing'));
      if (myGen !== gen) return;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (myGen !== gen) return;
      if (!j || !j.title) { update(null); next = 15000; }
      else {
        const at = Date.now() - (j.ageMs || 0);
        update({
          title: j.title, artist: j.artist, album: j.album,
          art: j.art ? relayUrl('/api/art?u=' + encodeURIComponent(j.art)) : '',
          isPlaying: !!j.isPlaying, progressMs: j.progressMs, durationMs: j.durationMs, at, source: 'Spotify',
        });
        if (!j.isPlaying) next = 15000;
        else if (j.durationMs && j.progressMs != null) {
          // poll right after the song should end, so the next song shows up promptly
          const remaining = j.durationMs - j.progressMs - (j.ageMs || 0);
          next = Math.max(1000, Math.min(cfg.pollMs, remaining + 600));
        }
      }
      SW.emit('status', '');
    } catch (e) {
      if (myGen !== gen) return;
      SW.emit('status', 'relay error: ' + (e.name === 'AbortError' ? 'timeout' : e.message));
      next = Math.max(cfg.pollMs, 10000);
    }
    relayTimer = setTimeout(pollRelay, document.hidden ? next * 4 : next);
  }

  async function probeRelay() {
    try {
      const r = await fetchT(relayUrl('/api/now-playing'), 4000);
      return r.ok && (r.headers.get('content-type') || '').includes('json');
    } catch (e) { return false; }
  }

  // ---------------- Demo ----------------
  // Fictional tracks; covers are painted on a canvas so they never taint pixel reads.
  const DEMO = [
    { title: 'Kickoff Overtime', artist: 'Boost Pad Collective', album: 'Aerial Theory', hues: [205, 28, 260], style: 'stripes' },
    { title: 'Follow the Glyphs', artist: 'Null Pointer', album: 'Green Rain', hues: [135, 95, 165], style: 'rain' },
    { title: 'Leonida After Dark', artist: 'Palm Static', album: 'Ocean Drive FM', hues: [325, 35, 190], style: 'sun' },
    { title: 'Packet Loss Lullaby', artist: 'Kilobyte Kid', album: 'Low Latency', hues: [185, 270, 330], style: 'grid' },
    { title: 'Ember Protocol', artist: 'Overclock', album: 'Thermal Throttle', hues: [14, 42, 350], style: 'rings' },
    { title: 'Cold Boot', artist: 'Frost Cache', album: 'BIOS', hues: [210, 200, 0], style: 'mono' },
  ];
  let demoIdx = 0;

  function paintCover(d, size = 320) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d');
    const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
    const [h1, h2, h3] = d.hues;
    const g = x.createLinearGradient(0, 0, size, size);
    if (d.style === 'mono') { g.addColorStop(0, '#0d0f12'); g.addColorStop(1, '#3a3f47'); }
    else { g.addColorStop(0, hsl(h1, 70, 14)); g.addColorStop(1, hsl(h2, 60, 22)); }
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    let seed = d.title.length * 977;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    x.globalCompositeOperation = 'lighter';
    switch (d.style) {
      case 'stripes':
        for (let i = 0; i < 9; i++) { x.fillStyle = hsl(i % 2 ? h1 : h2, 90, 50, .5); x.save(); x.translate(size / 2, size / 2); x.rotate(-.5); x.fillRect(-size, -size + i * size / 4.5, size * 2, size / 14); x.restore(); }
        x.fillStyle = hsl(h3, 90, 60, .8); x.beginPath(); x.arc(size * .7, size * .32, size * .14, 0, 7); x.fill();
        break;
      case 'rain':
        x.font = `${size / 16}px monospace`;
        for (let i = 0; i < 220; i++) { x.fillStyle = hsl(rnd() > .8 ? h2 : h1, 90, 30 + rnd() * 40, .9); x.fillText(String.fromCharCode(0x30A0 + (rnd() * 90 | 0)), rnd() * size, rnd() * size); }
        break;
      case 'sun':
        { const sg = x.createLinearGradient(0, size * .2, 0, size * .7); sg.addColorStop(0, hsl(h2, 100, 60)); sg.addColorStop(1, hsl(h1, 100, 55));
          x.fillStyle = sg; x.beginPath(); x.arc(size / 2, size * .55, size * .3, Math.PI, 0); x.fill();
          x.globalCompositeOperation = 'source-over'; x.fillStyle = hsl(h1, 70, 14);
          for (let i = 0; i < 5; i++) x.fillRect(0, size * (.42 + i * .03), size, 2 + i * 2);
          x.globalCompositeOperation = 'lighter'; x.strokeStyle = hsl(h3, 100, 55, .7);
          for (let i = 0; i < 8; i++) { x.beginPath(); x.moveTo(0, size * .6 + i * i * 4); x.lineTo(size, size * .6 + i * i * 4); x.stroke(); } }
        break;
      case 'grid':
        x.strokeStyle = hsl(h1, 100, 55, .6); x.lineWidth = 2;
        for (let i = 0; i < 40; i++) { x.beginPath(); let px = rnd() * size, py = rnd() * size; x.moveTo(px, py); for (let j = 0; j < 4; j++) { if (j % 2) px += (rnd() - .5) * 140; else py += (rnd() - .5) * 140; x.lineTo(px, py); } x.stroke(); }
        x.fillStyle = hsl(h3, 100, 60, .9); for (let i = 0; i < 18; i++) { x.beginPath(); x.arc(rnd() * size, rnd() * size, 3 + rnd() * 4, 0, 7); x.fill(); }
        break;
      case 'rings':
        for (let i = 9; i > 0; i--) { x.strokeStyle = hsl(i % 2 ? h1 : h2, 95, 50, .55); x.lineWidth = size / 40; x.beginPath(); x.arc(size * .5, size * .55, i * size / 18, 0, 7); x.stroke(); }
        break;
      case 'mono':
        x.globalCompositeOperation = 'source-over'; x.fillStyle = 'rgba(230,235,240,.85)'; x.font = `900 ${size / 5}px sans-serif`; x.fillText('BIOS', size * .12, size * .62);
        break;
    }
    x.globalCompositeOperation = 'source-over';
    return c.toDataURL('image/png');
  }

  function demoNext() {
    clearTimeout(demoTimer);
    if (mode !== 'demo') return;
    const d = DEMO[demoIdx++ % DEMO.length];
    const dur = cfg.demoSeconds * 1000;
    update({ title: d.title, artist: d.artist, album: d.album, art: d.cover || (d.cover = paintCover(d)),
      isPlaying: true, progressMs: 0, durationMs: dur, at: Date.now(), source: 'Demo' });
    demoTimer = setTimeout(demoNext, dur);
  }

  // ---------------- mode control ----------------
  function clearTimers() { clearTimeout(relayTimer); clearTimeout(demoTimer); clearTimeout(autoTimer); }
  function setMode(m) {
    if (mode === m) return;
    mode = m; gen++;
    clearTimers();
    SW.emit('source', m);
    if (m === 'relay') pollRelay();
    else if (m === 'demo') demoNext();
    else if (m === 'lively') { if (livelyPayload !== undefined) applyLively(livelyPayload); }
    else if (m === 'none') update(null);
  }

  function start() {
    const s = cfg.source;
    // Lively may call livelyCurrentTrack before boot; don't clobber it
    if (mode === 'lively' && (s === 'auto' || s === 'lively')) return;
    if (s === 'off') return setMode('none');
    if (s === 'demo') return setMode('demo');
    if (s === 'relay') return setMode('relay');
    if (s === 'lively') return setMode('lively');
    // auto: give Lively a moment to call livelyCurrentTrack, then try the relay, then demo
    mode = 'auto-wait'; gen++;
    const myGen = gen;
    autoTimer = setTimeout(async () => {
      if (myGen !== gen) return;
      const ok = await probeRelay();
      if (myGen !== gen) return;
      setMode(ok ? 'relay' : (SW.isLively ? 'lively' : 'demo'));
    }, 2500);
  }

  SW.on('config', ({ key }) => {
    if (key === 'source' || key === 'relay' || key === 'key') {
      // explicit source change: drop the old source's track right away (no grace period)
      clearTimers(); clearTimeout(nullTimer); nullTimer = 0;
      mode = 'restart'; gen++; currentKey = '\u0000'; current = null; lastReal = null;
      commit(null);
      start();
    }
  });

  SW.np = { start, update, get track() { return current; }, get mode() { return mode; }, DEMO, paintCover };
})();
