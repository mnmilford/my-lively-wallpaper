/* SIGNAL//WALL — Mac settings page (settings.html), served by the Mac helper.
   Builds its controls from LivelyProperties.json, the same list Lively's Customise panel uses, with a few
   Mac changes (MAC below). Values are stored in Lively's format by the helper (POST /api/settings) and
   the wallpaper picks them up from there (js/mac.js). Only changed settings are stored; ↺ resets one. */
(function () {
  'use strict';

  const MAC = {
    hide: ['source'],   // Windows media session: on the Mac the helper always reads Spotify / Music
    relabel: {
      bottomInset: 'Bottom margin for the Dock, px (-1 = automatic)',
      sceneButtons: 'Show scene buttons on the wallpaper (click them with Plash’s Browsing Mode on)',
    },
    // Mac-only settings, inserted as their own section before PERFORMANCE
    extra: {
      lblMac: { type: 'label', value: 'MAC' },
      macAudio: { type: 'checkbox', text: 'Visualiser reacts to the Mac’s sound', value: true,
        help: 'The first time, macOS asks whether signalwall-helper may record system audio. The sound never leaves your Mac.' },
      batterySaver: { type: 'checkbox', text: 'Battery saver', value: true,
        help: 'Lower frame rate on battery, and 15 fps in Low Power Mode.' },
      batteryFps: { type: 'slider', text: 'Frame cap on battery (fps)', min: 10, max: 60, step: 5, value: 20 },
    },
    insertBefore: 'lblPerf',
  };

  const $ = id => document.getElementById(id);
  const form = $('form');
  let props = {}, saved = {};
  const rows = {};

  function toast(msg, err) {
    const t = $('toast');
    t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('on');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1400);
  }

  async function save(patch) {
    try {
      const r = await fetch('/api/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalWall': '1' }, body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      saved = j.values || {}; rev = j.rev;
      refresh();
      toast('SAVED');
    } catch (e) { toast('COULDN’T SAVE: IS THE HELPER RUNNING?', true); }
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  function build() {
    // merge the Mac section into Lively's list, keeping order
    const merged = {};
    for (const [k, p] of Object.entries(props)) {
      if (k === MAC.insertBefore) Object.assign(merged, MAC.extra);
      if (!MAC.hide.includes(k)) merged[k] = p;
    }
    form.textContent = '';
    let section = null;
    for (const [name, p] of Object.entries(merged)) {
      if (p.type === 'label') {
        section = document.createElement('section');
        const h = document.createElement('h2'); h.textContent = p.value; section.append(h);
        form.append(section);
        continue;
      }
      if (!section) { section = document.createElement('section'); form.append(section); }
      const row = makeRow(name, p);
      if (row) section.append(row);
    }
  }

  function makeRow(name, p) {
    const row = document.createElement('div'); row.className = 'row';
    const id = 'f_' + name;
    const lab = document.createElement('div');
    const label = document.createElement('label'); label.htmlFor = id; label.textContent = MAC.relabel[name] || p.text || name;
    lab.append(label);
    if (p.help) { const s = document.createElement('small'); s.textContent = p.help; lab.append(s); }
    const ctl = document.createElement('div'); ctl.className = 'ctl';
    const reset = document.createElement('button');
    reset.type = 'button'; reset.className = 'reset'; reset.title = 'Reset to default'; reset.textContent = '↺';
    reset.setAttribute('aria-label', 'Reset ' + label.textContent);

    let input, show;
    const cur = () => (name in saved ? saved[name] : p.value);
    switch (p.type) {
      case 'slider': {
        input = document.createElement('input'); input.type = 'range';
        input.min = p.min; input.max = p.max; input.step = p.step || 1;
        const val = document.createElement('span'); val.className = 'val';
        show = () => { input.value = cur(); val.textContent = cur(); };
        const send = debounce(() => save({ set: { [name]: +input.value } }), 200);
        input.addEventListener('input', () => { val.textContent = input.value; send(); });
        ctl.append(input, val);
        break;
      }
      case 'checkbox': {
        const sw = document.createElement('span'); sw.className = 'switch';
        input = document.createElement('input'); input.type = 'checkbox';
        sw.append(input, document.createElement('span'));
        show = () => { input.checked = !!cur(); };
        input.addEventListener('change', () => save({ set: { [name]: input.checked } }));
        ctl.append(sw);
        break;
      }
      case 'dropdown': {
        input = document.createElement('select');
        (p.items || []).forEach((t, i) => { const o = document.createElement('option'); o.value = i; o.textContent = t; input.append(o); });
        show = () => { input.value = cur(); };
        input.addEventListener('change', () => save({ set: { [name]: +input.value } }));
        ctl.append(input);
        break;
      }
      case 'color': {
        input = document.createElement('input'); input.type = 'color';
        show = () => { input.value = String(cur()).slice(0, 7).toLowerCase(); };
        input.addEventListener('change', () => save({ set: { [name]: input.value } }));
        ctl.append(input);
        break;
      }
      default: return null;   // textbox / button / folderDropdown aren't used by this wallpaper
    }
    input.id = id;
    reset.addEventListener('click', () => save({ set: { [name]: null } }).then(refresh));
    row.append(lab, ctl, reset);
    rows[name] = { row, show };
    return row;
  }

  function refresh() {
    for (const [name, r] of Object.entries(rows)) {
      // don't fight a slider the user is dragging
      if (document.activeElement && document.activeElement.id === 'f_' + name && document.activeElement.type === 'range') continue;
      r.show();
      r.row.classList.toggle('changed', name in saved);
    }
  }

  // ---------------- status chips ----------------
  let playingSilentSince = 0;
  async function status() {
    const chips = $('chips');
    try {
      const s = await (await fetch('/api/status', { cache: 'no-store' })).json();
      const np = s.nowPlaying || {}, a = s.audio || {};
      const chip = (k, v, cls) => `<span class="chip ${cls || ''}">${k} <b>${esc(v)}</b></span>`;
      let audio, cls;
      if (!a.supported) { audio = 'needs macOS 14.2'; cls = 'warn'; }
      else if (a.error) { audio = 'error'; cls = 'warn'; }
      else if (!a.running) { audio = 'off'; }
      else if (a.active) { audio = 'live'; cls = 'ok'; }
      else { audio = 'waiting for sound'; }
      chips.innerHTML = chip('Helper', 'v' + s.version) +
        chip(np.title && !np.isPlaying ? 'Paused' : 'Playing', np.title ? `${np.title} — ${np.artist || ''}` : 'nothing', np.isPlaying ? 'ok' : '') +
        chip('Audio', audio, cls);
      // music is playing, the tap runs, but no sound reaches it: almost always the permission
      const suspicious = a.running && !a.active && np.isPlaying;
      playingSilentSince = suspicious ? (playingSilentSince || Date.now()) : 0;
      const hint = $('audioHint');
      if (a.error) {
        hint.textContent = 'The visualiser couldn’t start listening (' + a.error + ').';
        hint.classList.add('on');
      } else if (playingSilentSince && Date.now() - playingSilentSince > 6000) {
        hint.textContent = 'Music is playing but the visualiser hears nothing. Open System Settings › Privacy & Security › Screen & System Audio Recording, and allow signalwall-helper under “System Audio Recording Only”.';
        hint.classList.add('on');
      } else hint.classList.remove('on');
    } catch (e) {
      chips.innerHTML = '<span class="chip warn">Helper <b>not running</b></span>';
    }
    setTimeout(status, 2000);
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // keep in step with changes made elsewhere (scene buttons on the wallpaper, another tab)
  let rev = null;
  async function sync() {
    try {
      const j = await (await fetch('/api/settings', { cache: 'no-store' })).json();
      if (j.rev !== rev) { rev = j.rev; saved = j.values || {}; refresh(); }
    } catch (e) { /* shown by the status chips */ }
    setTimeout(sync, 2000);
  }

  $('resetAll').addEventListener('click', () => {
    if (confirm('Reset every setting to its default?')) save({ reset: true }).then(refresh);
  });

  (async function init() {
    try {
      props = await (await fetch('LivelyProperties.json', { cache: 'no-store' })).json();
    } catch (e) {
      form.innerHTML = '<section><div class="offline">Couldn’t load the settings list. Is the SIGNAL//WALL helper running?</div></section>';
      return;
    }
    build();
    await sync();
    status();
  })();
})();
