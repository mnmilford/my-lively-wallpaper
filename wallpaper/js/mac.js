/* SIGNAL//WALL — extras when the page is served by the Mac helper (mac/helper, used with Plash):
   - system stats: polls /api/system and feeds the same HUD card Lively's --system-information fills,
     plus battery level (the BAT / CHG row)
   - battery saver: on battery the frame rate is capped at batteryFps (20), and at 15 in Low Power Mode.
     Turn off with ?batterySaver=0. */
(function () {
  'use strict';
  const cfg = SW.cfg;
  let timer = 0, running = false;
  SW.fpsCap = 0;        // read by the render loop in main.js; 0 = no extra cap
  SW.powerMode = '';

  async function poll() {
    clearTimeout(timer);
    if (!SW.np || SW.np.mode !== 'mac') { running = false; setCap(0, ''); return; }
    try {
      const r = await fetch('/api/system', { cache: 'no-store' });
      const j = await r.json();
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
    timer = setTimeout(poll, document.hidden ? 12000 : 3000);
  }

  function setCap(fps, why) {
    if (fps === SW.fpsCap && why === SW.powerMode) return;
    SW.fpsCap = fps; SW.powerMode = why;
    SW.emit('power', why);
  }

  SW.on('source', m => { if (m === 'mac' && !running) { running = true; poll(); } });
  SW.on('config', ({ key }) => { if ((key === 'batterySaver' || key === 'batteryFps') && running) poll(); });
})();
