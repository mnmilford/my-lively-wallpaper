/* SIGNAL//WALL — bootstrap: canvas, render loop, palette easing, scene switching, Lively hooks. */
(function () {
  'use strict';
  const cfg = SW.cfg;
  const C = SW.color;
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d', { alpha: false });
  const fade = document.getElementById('fade');
  const artGlow = document.querySelector('.art-glow');
  const root = document.documentElement.style;
  const FADE_MS = 1300; // keep in sync with #fade transition in style.css

  // ---------- palette state ----------
  const KEYS = ['bg', 'bg2', 'a1', 'a2', 'a3', 'ink'];
  const clone = p => Object.fromEntries(KEYS.map(k => [k, p[k].slice()]));
  let trackPalette = null;               // palette from the current album, or null
  const P = clone(C.PRESETS.circuit);    // live (eased) palette that scenes read
  let target = clone(P);
  let cssDirty = true, lastCss = 0;
  SW.paletteVersion = 0;

  function computeTarget() {
    const base = trackPalette || C.PRESETS[sceneName] || C.PRESETS.circuit;
    const t = clone(base);
    const o = C.fromHex(cfg.accentOverride);
    if (o) t.a1 = o;
    target = t;
  }

  function easePalette(dt) {
    const k = 1 - Math.exp(-dt / Math.max(.05, cfg.colorSpeed / 4));
    let moving = false;
    for (const key of KEYS) {
      const a = P[key], b = target[key];
      for (let i = 0; i < 3; i++) {
        const d = b[i] - a[i];
        if (Math.abs(d) > .25) { a[i] += d * k; moving = true; } else a[i] = b[i];
      }
    }
    if (moving) cssDirty = true;
  }

  const trip = c => c.map(Math.round).join(' ');
  function writeCss(now) {
    if (!cssDirty || now - lastCss < 66) return; // ~15Hz is plenty for HUD colours
    lastCss = now; cssDirty = false;
    SW.paletteVersion++;                          // lets scenes refresh their cached layers
    root.setProperty('--bg', trip(P.bg));
    root.setProperty('--bg2', trip(P.bg2));
    root.setProperty('--a1', trip(P.a1));
    root.setProperty('--a2', trip(P.a2));
    root.setProperty('--a3', trip(P.a3));
    root.setProperty('--ink', trip(P.ink));
    root.setProperty('--a1t', trip(C.lift(P.a1, .3))); // text-safe accent (brighter)
  }

  // ---------- canvas sizing ----------
  const S = { ctx, canvas, w: 0, h: 0, scale: 1, t: 0, dt: 0, P, energy: 0, mood: .35, intensity: 1, fx: .43 };
  function resize() {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1) * Math.max(.4, Math.min(1.5, cfg.quality));
    const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    if (W === S.w && H === S.h) return;
    canvas.width = S.w = W; canvas.height = S.h = H; S.scale = dpr;
    const aspect = innerWidth / innerHeight;
    S.fx = aspect > 2 ? .43 : aspect > 1.7 ? .4 : .36; // keep the focal point clear of the right-hand HUD column
    if (scene) scene.resize(S);
  }
  function applyInsets() {
    if (cfg.bottomInset >= 0) root.setProperty('--taskbar', cfg.bottomInset + 'px'); else root.removeProperty('--taskbar');
  }

  // ---------- scenes ----------
  let sceneName = null, scene = null, switching = false, pendingScene = null, autoTimer = 0, autoIdx = 0, autoDue = false;
  SW.currentSceneName = '';

  function pickInitialScene() {
    if (cfg.scene !== 'auto') return cfg.scene;
    return SW.sceneOrder[Math.floor(Math.random() * SW.sceneOrder.length)];
  }

  function setScene(name, instant) {
    if (!SW.scenes[name] || name === sceneName) return;
    if (switching) { pendingScene = name; return; }      // apply once the current fade finishes
    const apply = () => {
      if (scene) SW.sceneUtil.release(scene);            // free the old scene's offscreen canvases
      sceneName = name; SW.currentSceneName = name; scene = SW.scenes[name];
      autoIdx = SW.sceneOrder.indexOf(name);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      ctx.fillStyle = `rgb(${P.bg.join(',')})`; ctx.fillRect(0, 0, S.w, S.h);
      scene.init(S);
      computeTarget();
      SW.hud.setScene(scene.label);
    };
    if (instant || !scene) { apply(); return; }
    switching = true;
    fade.classList.add('on');
    setTimeout(() => {
      apply(); fade.classList.remove('on');
      setTimeout(() => {
        switching = false;
        if (pendingScene && pendingScene !== sceneName) { const n = pendingScene; pendingScene = null; setScene(n); } else pendingScene = null;
      }, FADE_MS);
    }, FADE_MS);
  }

  // Auto mode: autoMinutes = 0 -> new scene on every track change.
  // autoMinutes = N -> after N minutes, switch at the next track boundary (or right away if nothing plays).
  function nextAutoScene() {
    if (cfg.scene !== 'auto') return;
    autoDue = false;
    setScene(SW.sceneOrder[(autoIdx + 1) % SW.sceneOrder.length]);
  }
  function armAutoTimer() {
    clearInterval(autoTimer); autoDue = false;
    if (cfg.scene === 'auto' && cfg.autoMinutes > 0) autoTimer = setInterval(() => {
      autoDue = true;
      const tr = SW.np.track;
      if (!tr || !tr.isPlaying) nextAutoScene();
    }, cfg.autoMinutes * 60000);
  }

  let lastTrackSeen = false;
  SW.on('track', ({ track, palette, trackChanged }) => {
    trackPalette = track ? (palette || trackPalette) : null;
    computeTarget();
    if (track && trackChanged && cfg.scene === 'auto' && lastTrackSeen && (cfg.autoMinutes === 0 || autoDue)) nextAutoScene();
    if (track) lastTrackSeen = true;
  });

  SW.on('config', ({ key }) => {
    if (key === 'scene') { if (cfg.scene !== 'auto') setScene(cfg.scene); armAutoTimer(); }
    if (key === 'autoMinutes') armAutoTimer();
    if (key === 'quality') { S.w = 0; resize(); }
    if (key === 'accentOverride') computeTarget();
    if (key === 'bottomInset') applyInsets();
  });

  // ---------- audio ----------
  // energy: fast (beat-rate) — used ONLY by the visualiser.
  // mood:   slow envelope (~2.5s) — scenes use this, capped to about ±15% of motion.
  let rawEnergy = 0, gain = 1, audioAt = 0;
  window.livelyAudioListener = function (arr) {
    audioAt = performance.now();
    SW.audioIn(arr);
    let s = 0; const n = Math.min(12, arr.length);
    for (let i = 0; i < n; i++) s += arr[i] || 0;
    const v = s / n;
    gain = Math.max(v, gain * .995, .05);   // slow auto-gain
    rawEnergy = Math.min(1, v / gain);
  };
  let glowE = -1;
  function updateEnergy(dt) {
    let e;
    if (performance.now() - audioAt < 1500) e = rawEnergy;
    else { const tr = SW.np.track; e = tr && tr.isPlaying ? .4 : .2; }
    S.energy += (e - S.energy) * (1 - Math.exp(-dt * 10));
    S.mood += (e - S.mood) * (1 - Math.exp(-dt / 2.5));
    // album-art glow breathes with the mood; touch only that element, only on real change
    if (artGlow && Math.abs(S.mood - glowE) > .02) { glowE = S.mood; artGlow.style.setProperty('--mood', glowE.toFixed(2)); }
  }

  // ---------- scene choice memory ----------
  // The on-wallpaper buttons can't write into Lively's saved settings, so the last pick is kept in
  // localStorage. On startup Lively replays its saved "scene" setting; for a few seconds after boot that
  // replay is ignored if there's a remembered pick. After that, a change in Customise wins (and is remembered).
  const STORE_KEY = 'signalwall.scene';
  const bootAt = performance.now();
  const remembered = () => { try { const v = localStorage.getItem(STORE_KEY); return SW.SCENES.includes(v) ? v : null; } catch (e) { return null; } };
  const remember = v => { try { localStorage.setItem(STORE_KEY, v); } catch (e) { /* storage unavailable: fine */ } };
  SW.pickScene = name => { if (!SW.SCENES.includes(name)) return; remember(name); SW.set('scene', name); };
  // an explicit ?scene= in the URL beats the remembered pick
  if (!new URLSearchParams(location.search).has('scene') && remembered()) cfg.scene = remembered();

  // ---------- Lively hooks ----------
  const SCENE_ITEMS = ['auto', 'rain', 'arena', 'vice', 'circuit'];
  const SOURCE_ITEMS = ['auto', 'lively', 'demo', 'off'];
  const VIZ_ITEMS = ['mirror', 'spectrum', 'wave', 'ring'];
  let accentOn = false, accentVal = '#00e5ff';
  // Settings arrive in Lively's format (dropdown index, slider number, checkbox bool, colour string), from
  // Lively's Customise panel or, on the Mac, from the helper's settings page (js/mac.js).
  window.livelyPropertyListener = function (name, val) { SW.isLively = true; SW.applyProperty(name, val); };
  SW.applyProperty = function (name, val) {
    switch (name) {
      case 'scene': {
        const v = SCENE_ITEMS[val] || 'auto';
        if (performance.now() - bootAt < 4000 && remembered()) break; // startup replay: keep the on-wallpaper pick
        remember(v); SW.set('scene', v);
        break;
      }
      case 'source': SW.set('source', SOURCE_ITEMS[val] || 'auto'); break;
      case 'vizStyle': SW.set('vizStyle', VIZ_ITEMS[val] || 'mirror'); break;
      case 'quality': case 'hudScale': case 'intensity': case 'vizSensitivity': case 'vizSmoothing': case 'vizHeight': case 'vizOpacity': SW.set(name, val / 100); break;
      case 'vizBars': SW.set(name, +val); break;
      case 'fps': case 'autoMinutes': case 'colorSpeed': case 'bottomInset': case 'batteryFps': SW.set(name, +val); break;
      case 'useAccent': accentOn = !!val; SW.set('accentOverride', accentOn ? accentVal : ''); break;
      case 'accent': accentVal = val; if (accentOn) SW.set('accentOverride', val); break;
      default: if (name in SW.DEFAULTS && typeof SW.DEFAULTS[name] === 'boolean') SW.set(name, !!val);
    }
  };
  let paused = false, running = false;
  window.livelyWallpaperPlaybackChanged = function (data) {
    try { paused = !!JSON.parse(data).IsPaused; } catch (e) { paused = false; }
    if (!paused && !running) { running = true; last = performance.now(); requestAnimationFrame(loop); }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) last = performance.now(); });

  // ---------- loop ----------
  let last = performance.now(), acc = 0, fpsT = 0, frames = 0;
  function loop(now) {
    if (paused) { running = false; return; }
    requestAnimationFrame(loop);
    // SW.fpsCap: the Mac battery saver (js/mac.js); 0 = no extra cap
    const frameMs = 1000 / Math.max(5, Math.min(144, cfg.fps, SW.fpsCap || 144));
    acc += now - last; last = now;
    if (acc < frameMs - 1) return;
    const dt = Math.min(.1, acc / 1000); acc = acc % frameMs;
    // throttles use performance.now(): the rAF timestamp can run on a different clock (e.g. headless/virtual time)
    frame(dt, performance.now());
  }
  function frame(dt, now) {
    S.dt = dt; S.t += dt; S.intensity = cfg.intensity;
    easePalette(dt);
    updateEnergy(dt);
    writeCss(now);
    if (scene) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.shadowBlur = 0;
      scene.draw(S);
    }
    SW.hud.frame(S.t, P, S.energy, dt);
    frames++; fpsT += dt;
    if (fpsT > 2) { SW.fpsMeasured = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
  }

  // ---------- boot ----------
  function boot() {
    applyInsets();
    resize();
    addEventListener('resize', resize);
    SW.hud.init();
    setScene(pickInitialScene(), true);
    Object.assign(P, clone(target));
    cssDirty = true; lastCss = -1e9; writeCss(performance.now());
    armAutoTimer();
    SW.np.start();
    running = true;
    requestAnimationFrame(t => { last = t; loop(t); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  // console helpers. SW.debug.step(90) renders 90 frames synchronously (useful when the tab is hidden and rAF is paused)
  SW.debug = { scene: n => setScene(n, true), next: () => setScene(SW.sceneOrder[(autoIdx + 1) % SW.sceneOrder.length]), P, S,
    // virtual clock: advances dt per frame but never runs ahead of real time permanently
    step: (n = 1, dt = 1 / 30) => {
      for (let i = 0; i < n; i++) { simNow = Math.max(simNow + dt * 1000, performance.now()); frame(dt, simNow); }
      lastCss = Math.min(lastCss, performance.now()); return S.t;
    } };
  let simNow = 0;
})();
