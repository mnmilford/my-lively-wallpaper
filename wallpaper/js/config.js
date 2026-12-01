/* SIGNAL//WALL — shared namespace + config.
   Config sources, lowest to highest priority:
     1. DEFAULTS below
     2. URL query params   (e.g. index.html?scene=vice&fps=30&source=demo) — handy when previewing in a browser
     3. Lively properties  (livelyPropertyListener, see LivelyProperties.json) — Windows / Lively
   On macOS (Plash) the Mac helper serves the page and URL params are the only settings. */
(function () {
  'use strict';

  const SCENES = ['auto', 'rain', 'arena', 'vice', 'circuit'];

  const DEFAULTS = {
    scene: 'auto',        // auto | rain | arena | vice | circuit
    autoMinutes: 30,      // auto mode: N = rotate scene after N minutes, at the next track boundary; 0 = on every track change
    fps: 30,              // frame cap (wallpapers don't need 144fps)
    quality: 1,           // canvas resolution multiplier (0.5–1.5). Lower = cheaper on ultrawide
    batterySaver: true,   // Mac: cap the frame rate while on battery (and lower still in Low Power Mode)
    batteryFps: 20,       // Mac: frame cap on battery
    macAudio: true,       // Mac: drive the visualiser from the Mac's sound (helper's /api/audio)
    source: 'auto',       // auto | lively | mac | demo | off
    pollMs: 2000,         // mac: how often to ask the helper what's playing
    demoSeconds: 14,      // demo track length
    hud: true,
    hudScale: 1,          // HUD size multiplier (0.5–2.5); shrunk automatically if the right-hand column wouldn't fit
    clock: true,
    clock24: true,
    seconds: false,       // a ticking number in peripheral vision is the opposite of calm
    bottomInset: -1,      // px kept clear at the bottom (taskbar / Dock); -1 = automatic
    status: false,        // bottom-left SRC/SCENE line (always shown when there's an error)
    drift: true,          // slow HUD drift to avoid burn-in on OLED panels
    nowPlaying: true,
    visualizer: true,
    vizStyle: 'mirror',   // mirror | spectrum | wave | ring (halo behind the album art)
    vizSensitivity: 1.5,  // gain multiplier (0.25–5)
    vizAutoGain: true,    // normalise to the recent peak so quiet and loud tracks both fill the bars
    vizSmoothing: .5,     // 0 = snappy, 1 = very fluid
    vizBars: 64,          // 16–128
    vizHeight: 1,         // size multiplier for the bottom visualiser
    vizOpacity: .7,
    stats: true,
    sceneButtons: true,   // clickable scene selector card on the wallpaper itself
    intensity: 1,         // scene motion / glow multiplier
    accentOverride: '',   // '#rrggbb' forces the primary accent
    colorSpeed: 2.2,      // seconds for the palette cross-fade
  };

  const cfg = Object.assign({}, DEFAULTS);

  // --- URL params ---
  const qs = new URLSearchParams(location.search);
  const urlKeys = new Set();   // settings given explicitly in the URL (they beat platform defaults)
  for (const [k, raw] of qs) {
    if (!(k in DEFAULTS)) continue;
    urlKeys.add(k);
    const d = DEFAULTS[k];
    if (typeof d === 'boolean') cfg[k] = !/^(0|false|off|no)$/i.test(raw);
    else if (typeof d === 'number') { const n = parseFloat(raw); if (!Number.isNaN(n)) cfg[k] = n; }
    else cfg[k] = raw;
  }
  if (!SCENES.includes(cfg.scene)) cfg.scene = 'auto';

  // --- tiny event bus ---
  const handlers = {};
  function on(evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); }
  function emit(evt, payload) { (handlers[evt] || []).forEach(fn => { try { fn(payload); } catch (e) { console.error(evt, e); } }); }

  function set(k, v) {
    if (!(k in DEFAULTS)) return;
    if (cfg[k] === v) return;
    cfg[k] = v;
    emit('config', { key: k, value: v });
  }

  // base: defaults + URL params, what a setting returns to when it's reset on the Mac settings page
  window.SW = { cfg, base: Object.assign({}, cfg), DEFAULTS, SCENES, urlKeys, on, emit, set, isLively: false };
})();
