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
      setText(el.artist, 'Play something to sync colours');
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
    if (!statsSeen) { statsSeen = true; applyVisibility(); queueFit(); }
    const pct = v => Math.max(0, Math.min(100, +v || 0));
    const set = (m, v, val) => { $(m).style.transform = `scaleX(${pct(val) / 100})`; setText($(v), pct(val).toFixed(0) + '%'); };
    set('mCpu', 'vCpu', o.CurrentCpu);
    $('gpuRow').hidden = o.CurrentGpu3D == null;
    if (o.CurrentGpu3D != null) set('mGpu', 'vGpu', o.CurrentGpu3D);
    // battery (Mac helper only; Lively doesn't send it). CHG while charging.
    const hasBat = o.BatteryPercent != null;
    if ($('batRow').hidden === hasBat) { $('batRow').hidden = !hasBat; queueFit(); }
    if (hasBat) { set('mBat', 'vBat', o.BatteryPercent); setText($('batLabel'), o.BatteryCharging ? 'CHG' : 'BAT'); }
    if (o.TotalRam) set('mRam', 'vRam', (o.TotalRam - o.CurrentRamAvail) / o.TotalRam * 100);
    const mbps = b => (b * 8 / 1048576).toFixed(1);
    setText($('vNet'), `↓ ${mbps(o.CurrentNetDown || 0)}  ↑ ${mbps(o.CurrentNetUp || 0)} Mb/s`);
    if (o.NameCpu) setText($('cpuName'), String(o.NameCpu).replace(/\(R\)|\(TM\)|CPU|Processor/gi, '').replace(/\s+/g, ' ').trim().toUpperCase());
  };

  // Outside Lively (browser preview / README screenshots) there is no system feed; in demo mode, show
  // gently drifting sample numbers so the preview matches the real layout. Never runs inside Lively.
  setTimeout(function demoStats() {
    if (statsSeen || SW.isLively || !SW.np || SW.np.mode !== 'demo') return;
    let t = 0;
    const feed = () => {
      if (SW.isLively || SW.np.mode !== 'demo') return;
      t += 1;
      window.livelySystemInformation(JSON.stringify({
        NameCpu: 'Demo CPU', CurrentCpu: 18 + 6 * Math.sin(t / 7), CurrentGpu3D: 34 + 9 * Math.sin(t / 5 + 1),
        TotalRam: 32768, CurrentRamAvail: 17000 + 900 * Math.sin(t / 11),
        CurrentNetDown: 1.6e6 + 6e5 * Math.sin(t / 3), CurrentNetUp: 2.2e5,
      }));
      setTimeout(feed, 2000);
    };
    feed();
  }, 3000);

  // ---------- visualiser ----------
  // Pipeline: Lively's 128 FFT values -> log-spaced bands -> auto-gain (normalise to a slowly decaying
  // running peak, so quiet and loud tracks both fill the bars) -> sensitivity x soft-clip -> attack/release
  // smoothing -> one of four draw styles. Settings: vizStyle, vizSensitivity, vizAutoGain, vizSmoothing,
  // vizBars, vizHeight, vizOpacity (see config.js / LivelyProperties.json).
  const vctx = el.viz.getContext('2d');
  const ringCanvas = $('vizRing'), rctx = ringCanvas.getContext('2d');
  const MAXB = 128;
  const raw = new Float32Array(128);
  const band = new Float32Array(MAXB), smooth = new Float32Array(MAXB), caps = new Float32Array(MAXB), capHold = new Float32Array(MAXB);
  let haveAudio = false, lastAudio = 0, peak = .1, audioFrames = 0;
  SW.audioIn = function (arr) {
    lastAudio = performance.now(); audioFrames++;
    const n = Math.min(128, arr.length);
    for (let i = 0; i < n; i++) raw[i] = +arr[i] || 0;
  };
  SW.audioStatus = () => (performance.now() - lastAudio < 1500 ? 'LIVE' : audioFrames ? 'STALLED' : 'NONE');
  // console: SW.vizDebug() -> current auto-gain peak and bar levels (0..1)
  SW.vizDebug = () => { const n = 32; let s = 0, mx = 0; for (let i = 0; i < n; i++) { s += smooth[i]; mx = Math.max(mx, smooth[i]); } return { peak: +peak.toFixed(4), avg: +(s / n).toFixed(2), max: +mx.toFixed(2) }; };

  // log-spaced bands over the FFT bins (bin 0 is DC/rumble, skipped); more resolution in the lows
  function computeBands(N, dt, t, playing) {
    haveAudio = performance.now() - lastAudio < 1500;
    if (!haveAudio) {
      // no audio feed (plain browser preview, or audio off): a slow synthetic wave so the HUD isn't dead
      for (let i = 0; i < N; i++) {
        const x = i / N;
        band[i] = playing ? .22 + .14 * Math.sin(t * .9 + x * 9) * Math.sin(t * .31 + x * 3.7) : .05 + .03 * Math.sin(t * .6 + x * 12);
      }
      return;
    }
    const lo = 1, hi = 110;
    let frameMax = 0;
    for (let i = 0; i < N; i++) {
      const a = lo + Math.floor(Math.pow(i / N, 1.7) * (hi - lo));
      const b = Math.max(a + 1, lo + Math.floor(Math.pow((i + 1) / N, 1.7) * (hi - lo)));
      let m = 0; for (let k = a; k < b; k++) m = Math.max(m, raw[k]);
      m = Math.max(0, m - .005);       // noise gate: near-silence shouldn't wiggle the bars
      m *= 1 + (i / N) * 1.2;          // tilt: highs carry less energy, lift them so it isn't all bass
      band[i] = m; frameMax = Math.max(frameMax, m);
    }
    // running peak: jumps up instantly, decays over ~5 s; floor keeps silence from being amplified into noise
    peak = Math.max(frameMax, peak * Math.exp(-dt / 5), .03);
    const sens = Math.max(.05, cfg.vizSensitivity);
    for (let i = 0; i < N; i++) {
      const x = (cfg.vizAutoGain ? band[i] / peak : band[i] * 6) * sens;
      band[i] = 1 - Math.exp(-x * 1.5);   // soft clip: louder -> taller, but never slams into the ceiling
    }
  }

  const show = (node, on) => { const v = on ? 'block' : 'none'; if (node.style.display !== v) node.style.display = v; };
  let gradKey = '';
  let vizGrad = null;
  const css = (P, k, a) => `rgba(${P[k][0] | 0},${P[k][1] | 0},${P[k][2] | 0},${a})`;
  function sizeCanvas(c, ctx2) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
    if (W && H && (c.width !== W || c.height !== H)) { c.width = W; c.height = H; gradKey = ''; }
    return [W, H, dpr];
  }

  function drawViz(t, P, dt) {
    const style = cfg.vizStyle;
    const ring = style === 'ring';
    show(el.viz, !ring);
    show(ringCanvas, ring && cfg.nowPlaying);
    const c = ring ? ringCanvas : el.viz, x2 = ring ? rctx : vctx;
    const op = String(cfg.vizOpacity);
    if (c.style.opacity !== op) c.style.opacity = op;
    const [W, H, dpr] = sizeCanvas(c);
    if (!W || !H) return;
    const N = Math.max(16, Math.min(MAXB, Math.round(cfg.vizBars)));
    const half = style === 'mirror' ? N / 2 | 0 : N;
    const playing = SW.np && SW.np.track && SW.np.track.isPlaying;
    computeBands(half, dt, t, playing);
    // attack/release: smoothing 0 = snappy, 1 = very fluid
    const sm = Math.max(0, Math.min(1, cfg.vizSmoothing));
    const up = 1 - Math.exp(-dt * (32 - 22 * sm)), down = 1 - Math.exp(-dt * (16 - 14 * sm));
    for (let i = 0; i < half; i++) {
      smooth[i] += (band[i] - smooth[i]) * (band[i] > smooth[i] ? up : down);
      // peak caps: hold briefly, then fall slowly
      if (smooth[i] >= caps[i]) { caps[i] = smooth[i]; capHold[i] = .35; }
      else if ((capHold[i] -= dt) <= 0) caps[i] = Math.max(smooth[i], caps[i] - dt * .45);
    }
    x2.clearRect(0, 0, W, H);
    const key = `${SW.paletteVersion}|${style}|${W}x${H}`;
    if (key !== gradKey) {
      gradKey = key;
      if (ring) vizGrad = null;
      else {
        vizGrad = x2.createLinearGradient(0, 0, W, 0);
        vizGrad.addColorStop(0, css(P, 'a2', 0)); vizGrad.addColorStop(.15, css(P, 'a2', .9)); vizGrad.addColorStop(.5, css(P, 'a1', 1));
        vizGrad.addColorStop(.85, css(P, 'a3', .9)); vizGrad.addColorStop(1, css(P, 'a3', 0));
      }
    }
    if (style === 'wave') drawWave(x2, W, H, half, P, dpr);
    else if (ring) drawRing(x2, W, H, half, P, t, dpr);
    else drawBars(x2, W, H, N, half, style === 'mirror', P);
  }

  function drawBars(x2, W, H, N, half, mirror, P) {
    const gap = W / N, bw = Math.max(1, gap * .55), base = H * .66, maxH = H * .64;
    x2.fillStyle = vizGrad;
    for (let i = 0; i < N; i++) {
      const src = mirror ? Math.abs(i - N / 2 + .5) | 0 : i;   // mirror: bass in the centre
      const v = smooth[Math.min(half - 1, src)];
      const bh = Math.max(H * .015, v * maxH);
      const x = i * gap + (gap - bw) / 2;
      x2.fillRect(x, base - bh, bw, bh);
      x2.globalAlpha = .18; x2.fillRect(x, base + H * .04, bw, bh * .45); x2.globalAlpha = 1;  // reflection
      if (!mirror) { const cy = base - Math.max(H * .015, caps[src] * maxH) - H * .035; x2.globalAlpha = .8; x2.fillRect(x, cy, bw, Math.max(1, H * .018)); x2.globalAlpha = 1; }
    }
  }

  function drawWave(x2, W, H, n, P, dpr) {
    // a smooth mirrored waveform: bass in the centre, highs toward the edges
    const mid = H * .5, amp = H * .46, pts = [];
    for (let i = 0; i <= n * 2; i++) {
      const src = Math.min(n - 1, Math.abs(i - n) | 0);
      const edge = Math.sin(Math.PI * i / (n * 2));              // taper to zero at both ends
      pts.push([i / (n * 2) * W, smooth[src] * amp * (.15 + .85 * edge)]);
    }
    const trace = sign => {
      x2.moveTo(pts[0][0], mid);
      for (let i = 1; i < pts.length; i++) {
        const [xa, ya] = pts[i - 1], [xb, yb] = pts[i];
        x2.quadraticCurveTo(xa, mid - sign * ya, (xa + xb) / 2, mid - sign * (ya + yb) / 2);
      }
      x2.lineTo(W, mid);
    };
    x2.beginPath(); trace(1); for (let i = pts.length - 1; i >= 0; i--) x2.lineTo(pts[i][0], mid + pts[i][1] * .6); x2.closePath();
    x2.globalAlpha = .4; x2.fillStyle = vizGrad; x2.fill(); x2.globalAlpha = 1;
    x2.lineWidth = 2.5 * dpr; x2.strokeStyle = vizGrad;
    x2.beginPath(); trace(1); x2.stroke();
    x2.globalAlpha = .45; x2.beginPath(); trace(-.6); x2.stroke(); x2.globalAlpha = 1;
  }

  function drawRing(x2, W, H, n, P, t, dpr) {
    // radial "halo" drawn BEHIND the album art: rays start under the cover and peek out past its edges,
    // so it reads as light bursting from behind the art without covering any text.
    // The canvas overhangs the art by 22% per side and sits behind the card's text (see #vizRing in style.css).
    const cx = W / 2, cy = H / 2, art = W / 1.44, r0 = art * .42, len = art * .3;
    const count = n * 2;
    x2.lineCap = 'round'; x2.lineWidth = Math.max(1.5, (Math.PI * 2 * r0 / count) * .45);
    const rot = t * .03;
    for (let i = 0; i < count; i++) {
      const src = Math.min(n - 1, i < n ? i : count - 1 - i);  // symmetric: bass at top and bottom
      const v = smooth[src];
      const a = rot + (i / count) * Math.PI * 2 - Math.PI / 2;
      const r1 = r0 + Math.max(2 * dpr, v * len);
      const ca = Math.cos(a), sa = Math.sin(a);
      x2.strokeStyle = css(P, i % 3 === 0 ? 'a2' : 'a1', .55 + v * .45);
      x2.beginPath(); x2.moveTo(cx + ca * r0, cy + sa * r0); x2.lineTo(cx + ca * r1, cy + sa * r1); x2.stroke();
    }
  }

  // ---------- scene selector ----------
  const sceneCard = $('scenes');
  const sceneBtns = [...sceneCard.querySelectorAll('button[data-scene]')];
  sceneBtns.forEach(b => b.addEventListener('click', () => { SW.pickScene(b.dataset.scene); b.blur(); }));
  function syncSceneButtons() {
    sceneBtns.forEach(b => {
      const on = String(b.dataset.scene === cfg.scene);
      if (b.getAttribute('aria-checked') !== on) b.setAttribute('aria-checked', on);
    });
    // in Auto, show which scene is currently up
    const cur = SW.scenes && SW.scenes[SW.currentSceneName];
    setText($('sceneNow'), cfg.scene === 'auto' && cur ? '▸ ' + cur.label : '');
  }

  // ---------- visibility ----------
  let lastStatus = '';
  function applyVisibility() {
    el.hud.hidden = !cfg.hud;
    el.hud.classList.toggle('drift', !!cfg.drift);
    el.clock.style.display = cfg.clock ? '' : 'none';
    el.np.style.display = cfg.nowPlaying ? '' : 'none';
    document.documentElement.style.setProperty('--viz-h', String(cfg.vizHeight));
    el.stats.hidden = !(cfg.stats && statsSeen);
    el.status.hidden = !(cfg.status || /error/.test(lastStatus));
    el.hud.classList.toggle('has-status', !el.status.hidden);
    sceneCard.hidden = !cfg.sceneButtons;
  }

  // ---------- size ----------
  // hudScale sets the size; if the right-hand column would then run into the taskbar / Dock, the scale is
  // reduced until it fits. Everything in the HUD is in rem, so its height scales linearly with --hud-scale.
  const rootStyle = document.documentElement.style;
  let fitQueued = false;
  function fitHud() {
    fitQueued = false;
    let s = Math.max(.5, Math.min(2.5, +cfg.hudScale || 1));
    rootStyle.setProperty('--hud-scale', String(s));
    if (cfg.hud) {
      const rail = $('rail');
      for (let i = 0; i < 4; i++) {
        const top = el.clock.getBoundingClientRect().top, bottom = rail.getBoundingClientRect().bottom;
        const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const taskbar = cfg.bottomInset >= 0 ? cfg.bottomInset : Math.min(72, innerHeight * .052);
        const limit = innerHeight - taskbar - rootPx;
        if (bottom <= limit + 1 || bottom - top < 50) break;
        s = Math.max(.5, s * (limit - top) / (bottom - top));
        rootStyle.setProperty('--hud-scale', s.toFixed(3));
      }
    }
    SW.hudScaleUsed = +s.toFixed(3);
  }
  function queueFit() { if (!fitQueued) { fitQueued = true; requestAnimationFrame(fitHud); } }
  addEventListener('resize', queueFit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueFit);
  SW.on('track', queueFit);

  // The Mac has no audio feed (yet): there the visualiser would only show its idle wave, so it stays hidden
  // unless audio arrives or ?visualizer=1 is in the URL.
  const vizWanted = () => cfg.hud && cfg.visualizer &&
    !(SW.np && SW.np.mode === 'mac' && !SW.urlKeys.has('visualizer') && SW.audioStatus() === 'NONE');
  SW.on('config', ({ key }) => {
    applyVisibility();
    if (/^(hudScale|hud|clock|nowPlaying|sceneButtons|stats|bottomInset)$/.test(key)) queueFit();
    if (key === 'seconds' || key === 'clock24') tickClock();
    if (key === 'scene') syncSceneButtons();
  });

  SW.on('source', () => setStatus());
  SW.on('status', s => { lastStatus = s || ''; setStatus(); applyVisibility(); });
  function setStatus() {
    const src = SW.np ? SW.np.mode : '';
    const parts = [`SRC ${String(src).toUpperCase()}`, `SCENE ${(SW.currentSceneName || '').toUpperCase()}`, `AUDIO ${SW.audioStatus()}`];
    if (SW.fpsCap) parts.push(`${SW.powerMode} ${SW.fpsCap}FPS`);
    if (/error/.test(lastStatus)) parts.push(lastStatus.toUpperCase());
    setText(el.statusLine, parts.join('  ·  '));
  }

  SW.hud = {
    init() { applyVisibility(); fitHud(); tickClock(); setInterval(() => { tickProgress(); if (cfg.status) setStatus(); }, 1000); },
    frame(t, P, energy, dt) {
      if (vizWanted()) drawViz(t, P, dt || 1 / 30);
      else { show(el.viz, false); show(ringCanvas, false); }
    },
    setScene(label) { setText(el.sceneLabel, label); setStatus(); syncSceneButtons(); },
    setStatus,
  };
})();
