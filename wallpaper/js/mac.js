/* SIGNAL//WALL — extras when the page is served by the Mac helper (mac/helper, used with Plash).
   Everything here starts only once nowplaying.js has switched to the 'mac' source.
   - settings: polls /api/settings (written by settings.html) and applies changes through the same
     SW.applyProperty path Lively's Customise panel uses. Saved settings win over URL parameters.
   - gear button: asks the helper to open settings.html in the default browser.
   - audio: an EventSource on /api/audio feeds the visualiser exactly like Lively's --audio
     (livelyAudioListener with 128 levels). Off with the macAudio setting.
   - system stats: polls /api/system and feeds the system card, plus the battery row.
   - battery saver: on battery the frame rate is capped at batteryFps (20), and at 15 in Low Power Mode. */
(function () {
  'use strict';
  const cfg = SW.cfg;
  const SCENE_ITEMS = ['auto', 'rain', 'arena', 'vice', 'circuit'];   // same order as LivelyProperties.json
  let started = false, sysTimer = 0, setTimer = 0;
  SW.fpsCap = 0;        // read by the render loop in main.js; 0 = no extra cap
  SW.powerMode = '';

  const isMac = () => SW.np && SW.np.mode === 'mac';
  const post = (path, body) => fetch(path, {
    method: 'POST', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-SignalWall': '1' },   // the helper requires this header
    body: body ? JSON.stringify(body) : undefined,
  });

  // ---------------- settings ----------------
  let settingsRev = null;
  const applied = {};   // name -> value last applied from the helper

  async function pollSettings() {
    clearTimeout(setTimer);
    if (!isMac()) return;
    try {
      const j = await (await fetch('/api/settings', { cache: 'no-store' })).json();
      if (j.rev !== settingsRev) {
        settingsRev = j.rev;
        const vals = j.values || {};
        for (const [k, v] of Object.entries(vals)) {
          if (applied[k] !== v) { applied[k] = v; SW.applyProperty(k, v); }
        }
        for (const k of Object.keys(applied)) if (!(k in vals)) { delete applied[k]; revert(k); }
      }
    } catch (e) { /* helper restarting: try again on the next tick */ }
    setTimer = setTimeout(pollSettings, document.hidden ? 8000 : 1500);
  }
  // a reset setting goes back to its default (or its URL parameter)
  function revert(k) {
    if (k === 'useAccent' || k === 'accent') { SW.set('accentOverride', SW.base.accentOverride); return; }
    if (k in SW.base) SW.set(k, SW.base[k]);
  }

  // ---------------- gear ----------------
  const gear = document.getElementById('gear');
  gear.addEventListener('click', () => {
    post('/api/open-settings').catch(() => SW.emit('status', 'helper error: settings unavailable'));
  });

  // ---------------- audio ----------------
  let es = null;
  function syncAudio() {
    const want = isMac() && cfg.macAudio && cfg.hud && cfg.visualizer;
    if (want && !es) {
      es = new EventSource('/api/audio');
      es.onmessage = e => {
        const arr = e.data.split(',').map(Number);
        if (arr.length >= 16) window.livelyAudioListener(arr);
      };
    } else if (!want && es) { es.close(); es = null; }
  }

  // ---------------- system stats + battery saver ----------------
  async function pollSystem() {
    clearTimeout(sysTimer);
    if (!isMac()) { setCap(0, ''); return; }
    try {
      const j = await (await fetch('/api/system', { cache: 'no-store' })).json();
      window.livelySystemInformation(JSON.stringify({
        NameCpu: j.cpuName, CurrentCpu: j.cpu, CurrentGpu3D: j.gpu,
        TotalRam: j.ramTotalMB, CurrentRamAvail: j.ramAvailMB != null ? j.ramAvailMB : j.ramTotalMB,
        CurrentNetDown: j.netDown, CurrentNetUp: j.netUp,
        BatteryPercent: j.battery ? j.battery.percent : null, BatteryCharging: !!(j.battery && j.battery.charging),
      }));
      if (!cfg.batterySaver) setCap(0, '');
      else if (j.lowPower) setCap(Math.min(cfg.batteryFps, 15), 'LOW POWER');
      else if (j.onAC === false) setCap(cfg.batteryFps, 'BATTERY');
      else setCap(0, '');
    } catch (e) { /* helper restarting: try again on the next tick */ }
    sysTimer = setTimeout(pollSystem, document.hidden ? 12000 : 3000);
  }
  function setCap(fps, why) {
    if (fps === SW.fpsCap && why === SW.powerMode) return;
    SW.fpsCap = fps; SW.powerMode = why;
    SW.emit('power', why);
  }

  // ---------------- start ----------------
  SW.on('source', m => {
    gear.hidden = m !== 'mac';
    syncAudio();
    if (m !== 'mac' || started) return;
    started = true;
    // scene buttons on the wallpaper also save the pick, so the settings page stays in step
    const pick = SW.pickScene;
    SW.pickScene = name => {
      pick(name);
      const i = SCENE_ITEMS.indexOf(name);
      if (i >= 0) { applied.scene = i; post('/api/settings', { set: { scene: i } }).catch(() => {}); }
    };
    pollSettings();
    pollSystem();
  });
  SW.on('config', ({ key }) => {
    if (key === 'macAudio' || key === 'visualizer' || key === 'hud') syncAudio();
    if ((key === 'batterySaver' || key === 'batteryFps') && started) pollSystem();
  });
})();
