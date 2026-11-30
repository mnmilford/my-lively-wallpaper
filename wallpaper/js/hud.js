/* SIGNAL//WALL — HUD: clock, now-playing card, system stats, audio visualiser. */
(function () {
  'use strict';
  const cfg = SW.cfg;
  const $ = id => document.getElementById(id);
  const el = {
    hud: $('hud'), clock: $('clock'), hh: $('hh'), mm: $('mm'), ss: $('ss'), date: $('date'), sceneLabel: $('sceneLabel'),
    np: $('np'), artA: $('art'), artB: $('art2'), title: $('title'), artist: $('artist'), album: $('album'), npSource: $('npSource'),
    progress: $('progress'), bar: $('bar'), tCur: $('tCur'), tDur: $('tDur'), swatches: $('swatches'),
    stats: $('stats'), viz: $('viz'), status: $('status'), statusLine: $('statusLine'),
  };
  const setText = (node, s) => { if (node.textContent !== s) node.textContent = s; }; // avoid needless layout

  // ---------- clock (aligned to the wall-clock second, so it never skips or repeats) ----------
  const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const pad = n => String(n).padStart(2, '0');
  function tickClock() {
    const d = new Date();
    let h = d.getHours();
    const ampm = cfg.clock24 ? '' : (h < 12 ? 'AM' : 'PM');
    if (!cfg.clock24) h = h % 12 || 12;
    setText(el.hh, cfg.clock24 ? pad(h) : String(h));
    setText(el.mm, pad(d.getMinutes()));
    setText(el.ss, cfg.seconds ? pad(d.getSeconds()) + (ampm ? ' ' + ampm : '') : ampm);
    setText(el.date, `${DAYS[d.getDay()]} · ${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`);
    // only wake up every second if seconds are shown; otherwise at the top of the next minute
    const ms = cfg.seconds ? 1000 - d.getMilliseconds() : 60000 - (d.getSeconds() * 1000 + d.getMilliseconds());
    clearTimeout(tickClock.t); tickClock.t = setTimeout(tickClock, ms + 15);
  }

  // ---------- now playing ----------
  const fmt = ms => { if (ms == null || !isFinite(ms)) return ''; const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  let artFront = el.artA, artBack = el.artB;

  function showArt(src) {
    if (!src) { el.artA.classList.remove('on'); el.artB.classList.remove('on'); return; }
    if (artFront.getAttribute('src') === src && artFront.classList.contains('on')) return;
    // cross-fade: load into the back image, then swap which one is visible
    artBack.onload = () => {
      artBack.classList.add('on'); artFront.classList.remove('on');
      const t = artFront; artFront = artBack; artBack = t;
    };
    artBack.src = src;
  }

  SW.on('track', ({ track, palette }) => {
    if (!track) {
      el.np.dataset.state = 'idle';
      setText(el.title, 'Nothing playing');
      setText(el.artist, SW.np.mode === 'relay' ? 'Spotify is idle' : 'Play something to sync colours');
      setText(el.album, '');
      showArt('');
      return;
    }
    setText(el.title, track.title);
    setText(el.artist, track.artist || '');
    setText(el.album, track.album || '');
    showArt(track.art || '');
    setText(el.npSource, (track.source || '').toUpperCase());
    if (palette) {
      el.swatches.innerHTML = '';
      [palette.a1, palette.a2, palette.a3, ...palette.swatches.slice(0, 3)].forEach(c => {
        const i = document.createElement('i'); i.style.background = SW.color.toHex(c); el.swatches.appendChild(i);
      });
    }
  });

  SW.on('progress', track => {
    if (!track) return;
    el.np.dataset.state = track.isPlaying ? 'playing' : 'paused';
  });

  function tickProgress() {
    const tr = SW.np && SW.np.track;
    const known = !!tr && tr.durationMs != null && tr.progressMs != null;
    el.np.classList.toggle('no-dur', !known);  // Lively gives no duration: hide the bar instead of animating forever
    if (!known) return;
    const pos = Math.min(tr.durationMs, tr.progressMs + (tr.isPlaying ? Date.now() - tr.at : 0));
    el.bar.style.transform = `scaleX(${(pos / tr.durationMs).toFixed(4)})`;
    setText(el.tCur, fmt(pos)); setText(el.tDur, fmt(tr.durationMs));
  }

  // ---------- system stats (Lively --system-information) ----------
  let statsSeen = false;
  window.livelySystemInformation = function (data) {
    let o; try { o = JSON.parse(data); } catch (e) { return; }
    if (!statsSeen) { statsSeen = true; applyVisibility(); }
    const pct = v => Math.max(0, Math.min(100, +v || 0));
    const set = (m, v, val) => { $(m).style.transform = `scaleX(${pct(val) / 100})`; setText($(v), pct(val).toFixed(0) + '%'); };
    set('mCpu', 'vCpu', o.CurrentCpu);
    set('mGpu', 'vGpu', o.CurrentGpu3D);
    if (o.TotalRam) set('mRam', 'vRam', (o.TotalRam - o.CurrentRamAvail) / o.TotalRam * 100);
    const mbps = b => (b * 8 / 1048576).toFixed(1);
    setText($('vNet'), `↓ ${mbps(o.CurrentNetDown || 0)}  ↑ ${mbps(o.CurrentNetUp || 0)} Mb/s`);
    if (o.NameCpu) setText($('cpuName'), String(o.NameCpu).replace(/\(R\)|\(TM\)|CPU|Processor/gi, '').replace(/\s+/g, ' ').trim().toUpperCase());
  };

  // ---------- visualiser ----------
  const vctx = el.viz.getContext('2d');
  const bins = new Float32Array(64), smooth = new Float32Array(64);
  let haveAudio = false, lastAudio = 0;
  SW.audioIn = function (arr) {
    haveAudio = true; lastAudio = performance.now();
    // 128 values from Lively; fold to 64 bars with a log-ish spread (more resolution in the lows)
    const n = arr.length;
    for (let i = 0; i < 64; i++) {
      const a = Math.floor(Math.pow(i / 64, 1.6) * n * .9), b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / 64, 1.6) * n * .9));
      let m = 0; for (let k = a; k < b; k++) m = Math.max(m, arr[k] || 0);
      bins[i] = Math.min(1.5, m);
    }
  };
  let vizGrad = null, vizGradV = -1;
  function drawViz(t, P, dt) {
    const c = el.viz, dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; vizGradV = -1; }
    vctx.clearRect(0, 0, W, H);
    if (performance.now() - lastAudio > 1500) haveAudio = false;
    const playing = SW.np && SW.np.track && SW.np.track.isPlaying;
    const N = 64, gap = W / N, bw = gap * .5, mid = H * .62;
    if (vizGradV !== SW.paletteVersion) {
      const css = (k, a) => `rgba(${P[k][0] | 0},${P[k][1] | 0},${P[k][2] | 0},${a})`;
      vizGrad = vctx.createLinearGradient(0, 0, W, 0);
      vizGrad.addColorStop(0, css('a2', 0)); vizGrad.addColorStop(.2, css('a2', .9)); vizGrad.addColorStop(.5, css('a1', 1)); vizGrad.addColorStop(.8, css('a3', .9)); vizGrad.addColorStop(1, css('a3', 0));
      vizGradV = SW.paletteVersion;
    }
    vctx.fillStyle = vizGrad;
    // asymmetric smoothing: rise fairly quickly, fall slowly -> fluid, not jittery
    const up = 1 - Math.exp(-dt * 9), down = 1 - Math.exp(-dt * 2.2);
    for (let i = 0; i < N; i++) {
      const src = Math.abs(i - N / 2 + .5) | 0; // mirrored from the centre: bass in the middle
      const v = haveAudio ? bins[src * 2 % 64]
        : playing ? .14 + .08 * Math.sin(t * .9 + src * .35) * Math.sin(t * .3 + src * .11)
          : .03 + .015 * Math.sin(t * .6 + i * .25);
      const target = Math.max(0, v);
      smooth[i] += (target - smooth[i]) * (target > smooth[i] ? up : down);
      const bh = Math.max(H * .02, smooth[i] * H * .58);
      const x = i * gap + (gap - bw) / 2;
      vctx.fillRect(x, mid - bh, bw, bh);
      vctx.globalAlpha = .2; vctx.fillRect(x, mid + H * .04, bw, bh * .5); vctx.globalAlpha = 1;
    }
  }

  // ---------- visibility ----------
  let lastStatus = '';
  function applyVisibility() {
    el.hud.hidden = !cfg.hud;
    el.hud.classList.toggle('drift', !!cfg.drift);
    el.clock.style.display = cfg.clock ? '' : 'none';
    el.np.style.display = cfg.nowPlaying ? '' : 'none';
    el.viz.style.display = cfg.visualizer ? '' : 'none';
    el.stats.hidden = !(cfg.stats && statsSeen);
    el.status.hidden = !(cfg.status || /error/.test(lastStatus));
  }
  SW.on('config', ({ key }) => { applyVisibility(); if (key === 'seconds' || key === 'clock24') tickClock(); });

  SW.on('source', () => setStatus());
  SW.on('status', s => { lastStatus = s || ''; setStatus(); applyVisibility(); });
  function setStatus() {
    const src = SW.np ? SW.np.mode : '';
    const parts = [`SRC ${String(src).toUpperCase()}`, `SCENE ${(SW.currentSceneName || '').toUpperCase()}`];
    if (/error/.test(lastStatus)) parts.push(lastStatus.toUpperCase());
    setText(el.statusLine, parts.join('  ·  '));
  }

  SW.hud = {
    init() { applyVisibility(); tickClock(); setInterval(tickProgress, 1000); },
    frame(t, P, energy, dt) { if (cfg.hud && cfg.visualizer) drawViz(t, P, dt || 1 / 30); },
    setScene(label) { setText(el.sceneLabel, label); setStatus(); },
    setStatus,
  };
})();
