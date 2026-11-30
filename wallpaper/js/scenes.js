/* SIGNAL//WALL — canvas scenes.
   Each scene: { label, init(S), resize(S), draw(S) }.  S is the shared frame state built in main.js:
     ctx, canvas, w, h (canvas pixels), scale (canvas px per CSS px), t, dt (seconds),
     P (live palette: bg,bg2,a1,a2,a3,ink as [r,g,b]), mood (0..1, SLOW audio envelope), intensity, fx (focal x, 0..1)
   Design rule: this is a wallpaper. Motion is slow and continuous, nothing flashes, nothing jumps,
   music only nudges speeds/glows by about ±15% (via S.mood, never the beat-rate energy).
   Themes are original "inspired-by" motifs — no logos, characters or game art:
     rain    -> digital glyph rain (hacker / sci-fi)
     arena   -> neon car-soccer stadium in slow motion; a soft goal glow on every new track
     vice    -> synthwave coastal sunset: sliced sun, palms, skyline, neon grid
     circuit -> PCB traces with data pulses around a central chip (general tech) */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
  const col = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const lift = (c, k) => mix(c, [255, 255, 255], k);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // music nudges motion by at most ±15%
  const moodMul = S => clamp(1 + (S.mood - .35) * .4, .85, 1.15) * S.intensity;

  // ---------- tintable SVG sprites ----------
  // One fixed-size canvas per named "slot"; re-tinted at most 4x/s while a palette fade runs.
  // Drawn scaled, so a car moving in depth never allocates a new canvas.
  class Sprite {
    constructor(src, baseW) {
      this.img = new Image(); this.ready = false; this.slots = new Map(); this.baseW = baseW;
      this.img.onload = () => { this.ready = true; };
      this.img.src = src;
    }
    // w/h optional: give a slot an exact pixel size when it's always drawn at that size (no per-frame scaling)
    tinted(slot, c, t, w, h) {
      if (!this.ready) return null;
      const W = Math.round(w || this.baseW);
      const H = Math.round(h || W * (this.img.naturalHeight || 1) / (this.img.naturalWidth || 1));
      let s = this.slots.get(slot);
      if (!s || s.cv.width !== W || s.cv.height !== H) {
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        s = { cv, c: null, at: -9 }; this.slots.set(slot, s);
      }
      const q = [c[0] | 0, c[1] | 0, c[2] | 0];
      const changed = !s.c || q.some((v, i) => Math.abs(v - s.c[i]) > 2);
      if (changed && (!s.c || t - s.at > .25)) {
        // 'source-in' keeps the alpha, so re-tinting is just a fill — the SVG is rasterised only once per slot
        const x = s.cv.getContext('2d');
        if (!s.c) { x.drawImage(this.img, 0, 0, s.cv.width, s.cv.height); }
        x.globalCompositeOperation = 'source-in';
        x.fillStyle = `rgb(${q})`; x.fillRect(0, 0, s.cv.width, s.cv.height);
        x.globalCompositeOperation = 'source-over';
        s.c = q; s.at = t;
      }
      return s.cv;
    }
  }
  const SPR = {
    palm: new Sprite('assets/palm.svg', 900),
    car: new Sprite('assets/car.svg', 720),
    skyline: new Sprite('assets/skyline.svg', 2400),
  };

  // ---------- cached static layer with cross-fade ----------
  // Expensive, mostly-static art (gradients, big paths, glows) renders to an offscreen canvas and only
  // re-renders when the palette changes (max ~3x/sec). Successive renders cross-fade, so a colour
  // change reads as one smooth transition instead of visible steps.
  const FADE = .3;
  function mkCanvas(S) { const c = document.createElement('canvas'); c.width = S.w; c.height = S.h; return c; }
  function cachedLayer(owner, S, render) {
    let L = owner._L;
    if (!L || L.a.width !== S.w || L.a.height !== S.h) L = owner._L = { a: mkCanvas(S), b: null, v: -1, at: -9, fadeAt: -9 };
    if (L.v !== SW.paletteVersion && (L.v === -1 || S.t - L.at > FADE)) {
      const first = L.v === -1;
      if (!first) { if (!L.b) L.b = mkCanvas(S); const tmp = L.b; L.b = L.a; L.a = tmp; }
      const x = L.a.getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
      x.clearRect(0, 0, S.w, S.h);
      const complete = render(x) !== false;          // false = a sprite wasn't loaded yet; try again next frame
      L.v = complete ? SW.paletteVersion : -1; L.at = S.t; L.fadeAt = first ? -9 : S.t;
    }
    const k = Math.min(1, (S.t - L.fadeAt) / FADE);
    if (k < 1 && L.b) { S.ctx.drawImage(L.b, 0, 0); S.ctx.globalAlpha = k; }
    S.ctx.drawImage(L.a, 0, 0);
    S.ctx.globalAlpha = 1;
  }
  const invalidate = owner => { if (owner._L) owner._L.v = -1; };
  // free the big offscreen canvases when a scene is switched away (called from main.js)
  function release(owner) { owner._L = null; owner.traceMask = null; }

  // ---------- particles ----------
  function stepParticles(list, ctx, dt, gravity = 0) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) { list[i] = list[list.length - 1]; list.pop(); continue; }
      p.vy += gravity * dt;
      p.vx *= Math.pow(p.drag || 0.9, dt * 10); p.vy *= Math.pow(p.drag || 0.9, dt * 10);
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = p.life / p.max;
      ctx.fillStyle = col(p.c, Math.min(1, k * 2) * (p.a || 1) * Math.min(1, (p.max - p.life) * 2));
      const s = p.size * (0.4 + k * 0.6);
      ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // =====================================================================
  // RAIN — slow digital glyph rain. Uses trail-fade (canvas is never cleared).
  // =====================================================================
  const rain = {
    label: 'GLYPH RAIN',
    init(S) { this.reset(S); },
    resize(S) { this.reset(S); },
    reset(S) {
      const { ctx, w, h } = S;
      this.fs = Math.max(10, Math.round(h / 54));
      this.n = Math.ceil(w / this.fs);
      this.rows = Math.ceil(h / this.fs);
      this.cols = Array.from({ length: this.n }, () => this.drop(true));
      ctx.fillStyle = col(S.P.bg); ctx.fillRect(0, 0, w, h);
    },
    drop(initial) {
      const r = Math.random();
      return { y: initial ? rand(-this.rows, this.rows) : rand(-this.rows * .6, 0), cell: null,
        speed: rand(3, 9.5), tint: r < .1 ? 1 : r < .15 ? 2 : 0, bright: rand(.4, .9), end: rand(1, 1.6) };
    },
    glyph() {
      const r = Math.random();
      if (r < .7) return String.fromCharCode(0x30A1 + (Math.random() * 86 | 0));
      if (r < .9) return '0123456789ABCDEF'[Math.random() * 16 | 0];
      const SYM = '+-*=<>|:.◇○△⌂';
      return SYM[Math.random() * SYM.length | 0];
    },
    draw(S) {
      const { ctx, w, h, dt, P } = S;
      const fs = this.fs;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = col(P.bg, 1 - Math.pow(0.93, dt * 30));
      ctx.fillRect(0, 0, w, h);
      ctx.font = `600 ${fs}px "JetBrains Mono", "MS Gothic", monospace`;
      ctx.textBaseline = 'top';
      const mul = moodMul(S);
      const acc = [P.a1, P.a2, P.a3];
      const headC = col(mix(P.ink, P.a1, .4), .7), bgC = col(P.bg);
      const trailC = acc.map(c => [.4, .55, .7, .9].map(a => col(c, a)));
      for (let i = 0; i < this.n; i++) {
        const d = this.cols[i];
        d.y += d.speed * dt * mul;
        const target = Math.floor(d.y);
        if (d.cell === null) d.cell = target - 1;
        let steps = 0;
        const x = i * fs;
        while (d.cell < target && steps++ < 5) {
          if (d.cell >= 0 && d.cell < this.rows) { // previous head becomes trail
            ctx.fillStyle = bgC; ctx.fillRect(x, d.cell * fs, fs, fs);
            ctx.fillStyle = trailC[d.tint][Math.min(3, d.bright * 4 | 0)]; ctx.fillText(this.glyph(), x, d.cell * fs);
          }
          d.cell++;
          if (d.cell >= 0 && d.cell < this.rows) { ctx.fillStyle = headC; ctx.fillText(this.glyph(), x, d.cell * fs); }
        }
        d.cell = Math.max(d.cell, target);
        if (d.cell > this.rows * d.end) this.cols[i] = this.drop(false);
      }
    },
  };

  // =====================================================================
  // ARENA — neon car-soccer stadium, in slow motion
  // =====================================================================
  const arena = {
    label: 'ARENA',
    // At most two cars gliding with soft ribbon trails, a floating ball, dust drifting in the light beams.
    // A new track gives a gentle goal glow + rising embers + one floor ripple, never a flash.
    init(S) {
      this.parts = []; this.cars = []; this.spawn = 2.5; this.glow = 0; this.ripple = -1;
      if (!this.hooked) { this.hooked = true; SW.on('track', e => { if (e.trackChanged && SW.currentSceneName === 'arena') this.pendingGoal = true; }); }
      this.resize(S);
      this.motes = Array.from({ length: 40 }, () => ({ x: Math.random(), y: Math.random(), v: rand(.004, .012), ph: rand(0, TAU) }));
    },
    resize(S) {
      const { w, h } = S;
      this.cx = S.fx * w; this.y0 = h * .5; this.H = h - this.y0; this.W = w * .46; this.f = 1.6;
      this.zEnd = 6;
      this.wallBase = this.proj(0, this.zEnd)[1];
      const r = h / 30, hw = Math.sqrt(3) * r;
      const p = new Path2D();
      for (let row = 0, y = this.wallBase; y > h * .02; row++, y -= r * 1.5) {
        for (let x = (row % 2) * hw / 2 - hw; x < w + hw; x += hw) {
          for (let k = 0; k < 6; k++) {
            const a = TAU / 6 * k + Math.PI / 6;
            const px = x + Math.cos(a) * r * .92, py = y + Math.sin(a) * r * .92;
            k ? p.lineTo(px, py) : p.moveTo(px, py);
          }
          p.closePath();
        }
      }
      this.hex = p;
      invalidate(this);
    },
    proj(x, z) { const s = this.f / (z + this.f); return [this.cx + x * this.W * s, this.y0 + this.H * s, s]; },
    floorLine(ctx, x1, z1, x2, z2, n = 12) {
      for (let i = 0; i <= n; i++) {
        const t = i / n, p = this.proj(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t);
        i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
      }
    },
    spawnCar() {
      // the second car always crosses the other way, in a different depth band; teams alternate
      const dir = this.cars.length ? -this.cars[0].dir : (Math.random() < .5 ? 1 : -1);
      const z0 = this.cars.length ? (this.cars[0].z0 > 3 ? rand(1.6, 2.6) : rand(3.4, 4.6)) : rand(1.6, 4.6);
      this.lastTeam = this.lastTeam ? 0 : 1;
      this.cars.push({ dir, team: this.lastTeam, z0, dz: rand(-.6, .6), aerial: Math.random() < .3,
        p: 0, dur: rand(10, 15), lift: rand(.35, .7), trail: [] });
    },
    goal(S) {
      const { P } = S;
      const [gl] = this.proj(-.55, this.zEnd), [gr, gy] = this.proj(.55, this.zEnd);
      const cs = [P.a1, P.a2, P.a3];
      for (let i = 0; i < 46; i++) {
        this.parts.push({ x: rand(gl, gr), y: gy - rand(0, (gr - gl) * .42), vx: rand(-8, 8) * S.scale, vy: -rand(14, 40) * S.scale,
          life: rand(2.5, 4.5), max: 4.5, size: rand(1.5, 3.5) * S.scale, c: cs[i % 3], drag: .995, a: .7 });
      }
      this.glow = 1; this.ripple = 0;
    },
    staticLayer(ctx, S) {
      const { w, h, P, scale } = S;
      const wallBase = this.wallBase;
      let g = ctx.createLinearGradient(0, 0, 0, wallBase);
      g.addColorStop(0, col(P.bg)); g.addColorStop(1, col(P.bg2));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, wallBase + 1);
      g = ctx.createLinearGradient(0, h * .05, 0, wallBase);
      g.addColorStop(0, col(P.a1, 0)); g.addColorStop(1, col(P.a1, .4));
      ctx.lineWidth = 1.2 * scale; ctx.strokeStyle = g; ctx.stroke(this.hex);
      g = ctx.createLinearGradient(0, wallBase, 0, h);
      g.addColorStop(0, col(mix(P.bg2, P.a1, .12))); g.addColorStop(1, col(P.bg));
      ctx.fillStyle = g; ctx.fillRect(0, wallBase, w, h - wallBase);
      // light beam cones (static; dust motes give the life)
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const bx = w * (i < 2 ? .08 + i * .12 : .7 + (i - 2) * .14), sw = (i % 2 ? 1 : -1) * w * .03;
        const bg = ctx.createLinearGradient(bx, 0, bx + sw, wallBase);
        bg.addColorStop(0, col(i % 2 ? P.a3 : P.ink, .08)); bg.addColorStop(1, col(P.a3, 0));
        ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(bx - w * .006, 0); ctx.lineTo(bx + w * .006, 0);
        ctx.lineTo(bx + sw + w * .09, wallBase); ctx.lineTo(bx + sw - w * .09, wallBase); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      // field markings: glow faked with wide low-alpha strokes (shadowBlur over the whole field is very slow)
      const lines = new Path2D(), lp = { moveTo: (x, y) => lines.moveTo(x, y), lineTo: (x, y) => lines.lineTo(x, y) };
      this.floorLine(lp, -1, 0, -1, this.zEnd); this.floorLine(lp, 1, 0, 1, this.zEnd);
      this.floorLine(lp, -1, this.zEnd, 1, this.zEnd);
      this.floorLine(lp, -1, 1.25, 1, 1.25);
      for (let i = 0; i <= 48; i++) { const a = i / 48 * TAU, p = this.proj(Math.cos(a) * .42, 1.25 + Math.sin(a) * .42); i ? lines.lineTo(p[0], p[1]) : lines.moveTo(p[0], p[1]); }
      this.floorLine(lp, -.55, this.zEnd, -.55, this.zEnd - 1.1, 4); this.floorLine(lp, -.55, this.zEnd - 1.1, .55, this.zEnd - 1.1, 4); this.floorLine(lp, .55, this.zEnd - 1.1, .55, this.zEnd, 4);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = col(P.a1, .06); ctx.lineWidth = 14 * scale; ctx.stroke(lines);
      ctx.strokeStyle = col(P.a1, .12); ctx.lineWidth = 6 * scale; ctx.stroke(lines);
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = col(lift(P.a1, .2), .75); ctx.lineWidth = 2.2 * scale; ctx.stroke(lines);
      // goal net
      const [gl, gy] = this.proj(-.55, this.zEnd), [gr] = this.proj(.55, this.zEnd);
      const gh = (gr - gl) * .42;
      ctx.fillStyle = col(P.bg, .55); ctx.fillRect(gl, gy - gh, gr - gl, gh);
      ctx.save(); ctx.beginPath(); ctx.rect(gl, gy - gh, gr - gl, gh); ctx.clip();
      ctx.strokeStyle = col(P.a2, .25); ctx.lineWidth = scale; ctx.beginPath();
      const nr = gh / 7;
      for (let y = gy; y > gy - gh - nr; y -= nr * 1.5) for (let x = gl; x < gr + nr; x += nr * 1.73) { ctx.moveTo(x + nr, y); ctx.arc(x, y, nr, 0, TAU); }
      ctx.stroke(); ctx.restore();
    },
    draw(S) {
      const { ctx, w, h, dt, t, P, scale } = S;
      const { wallBase } = this;
      const mm = moodMul(S);
      cachedLayer(this, S, x => this.staticLayer(x, S));
      // dust motes drifting through the light
      ctx.fillStyle = col(P.ink, .16);
      for (const m of this.motes) {
        m.y -= m.v * dt; if (m.y < 0) { m.y = 1; m.x = Math.random(); }
        ctx.fillRect((m.x + Math.sin(t * .1 + m.ph) * .01) * w, m.y * wallBase, 1.6 * scale, 1.6 * scale);
      }
      // wall-base glow, barely breathing with the music; swells on a new track
      ctx.globalCompositeOperation = 'lighter';
      let g = ctx.createLinearGradient(0, wallBase - h * .12, 0, wallBase);
      g.addColorStop(0, col(P.a1, 0)); g.addColorStop(1, col(P.a1, .06 + S.mood * .05 + this.glow * .12));
      ctx.fillStyle = g; ctx.fillRect(0, wallBase - h * .12, w, h * .12);
      ctx.globalCompositeOperation = 'source-over';
      // floor grid, slow drift
      ctx.strokeStyle = col(P.a1, .06); ctx.lineWidth = scale; ctx.beginPath();
      for (let x = -2; x <= 2.001; x += .25) this.floorLine(ctx, x, 0, x, this.zEnd, 1);
      this.ph = ((this.ph || 0) + dt * .06 * mm) % .5;
      for (let z = this.zEnd - this.ph; z > 0; z -= .5) this.floorLine(ctx, -2.2, z, 2.2, z, 1);
      ctx.stroke();
      // goal ripple: one soft ring expanding across the floor
      if (this.ripple >= 0) {
        this.ripple += dt / 4;
        const rr = this.ripple * 4.5, a = .35 * (1 - this.ripple);
        ctx.strokeStyle = col(P.a2, Math.max(0, a)); ctx.lineWidth = 2 * scale; ctx.beginPath();
        for (let i = 0; i <= 64; i++) {
          const an = Math.PI + i / 64 * Math.PI, p = this.proj(Math.cos(an) * rr, this.zEnd + Math.sin(an) * rr);
          i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
        }
        ctx.stroke();
        if (this.ripple >= 1) this.ripple = -1;
      }
      // boost pads: slow, soft breathing
      ctx.globalCompositeOperation = 'lighter';
      [[-.8, .5], [.8, .5], [-.8, 3.6], [.8, 3.6], [0, 2.9], [-.45, 5.2], [.45, 5.2]].forEach(([x, z], i) => {
        const [px, py, s] = this.proj(x, z), rx = .07 * this.W * s, k = .5 + .5 * Math.sin(t * .7 + i * .9);
        const rg = ctx.createRadialGradient(px, py, 0, px, py, rx * 2);
        rg.addColorStop(0, col(P.a2, .22 + .2 * k)); rg.addColorStop(1, col(P.a2, 0));
        ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(px, py, rx * 2, rx * .7, 0, 0, TAU); ctx.fill();
      });
      ctx.globalCompositeOperation = 'source-over';
      // goal frame
      const [gl, gy] = this.proj(-.55, this.zEnd), [gr] = this.proj(.55, this.zEnd);
      const gh = (gr - gl) * .42;
      // glow from stacked wide strokes (a large animated shadowBlur is expensive)
      ctx.globalCompositeOperation = 'lighter';
      for (const [wdt, a] of [[22, .05], [12, .09], [6, .16]]) {
        ctx.strokeStyle = col(P.a2, a * (1 + this.glow * 1.5)); ctx.lineWidth = wdt * scale; ctx.strokeRect(gl, gy - gh, gr - gl, gh);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = col(lift(P.a2, .2 + .2 * this.glow)); ctx.lineWidth = 3 * scale;
      ctx.strokeRect(gl, gy - gh, gr - gl, gh);
      this.glow = Math.max(0, this.glow - dt / 3.5);

      // ball: floats and drifts slowly, like a held replay
      const bx = .3 * Math.sin(t * .06), bz = 3.2 + .9 * Math.sin(t * .045);
      const hover = .28 + .1 * Math.sin(t * .55) + S.mood * .03;
      const [px, py, s] = this.proj(bx, bz), br = .12 * this.W * s;
      const by = py - hover * this.H * s * 1.4 - br;
      ctx.fillStyle = col([0, 0, 0], .28); ctx.beginPath(); ctx.ellipse(px, py, br * (1.15 - hover * .4), br * .28, 0, 0, TAU); ctx.fill();
      this.ball(ctx, px, by, br, t * .25, P, scale);

      // cars: max two, slow eased glides with ribbon trails
      this.spawn -= dt * S.intensity;
      if (this.spawn <= 0 && this.cars.length < 2) { this.spawnCar(); this.spawn = rand(7, 13); }
      this.cars.sort((a, b) => b.z0 - a.z0);
      for (let i = this.cars.length - 1; i >= 0; i--) {
        const c = this.cars[i];
        c.p += dt / c.dur;
        if (c.p >= 1) { this.cars.splice(i, 1); continue; }
        const e = c.p * c.p * (3 - 2 * c.p) * .4 + c.p * .6;          // gentle ease, never stops
        const lx = (-2 + 4 * e) * c.dir;
        const z = c.z0 + c.dz * Math.sin(c.p * Math.PI);                // soft S-curve in depth
        const air = c.aerial ? Math.sin(c.p * Math.PI) ** 2 * c.lift : 0;
        const [cx, cy, cs] = this.proj(lx, z);
        const x = cx, y = cy - air * this.H * cs * 1.3;
        const ang = c.aerial ? -Math.sin(c.p * TAU) * .12 : 0;
        const cw = .3 * this.W * cs, chh = cw * 220 / 600;
        const tc = c.team ? P.a2 : P.a1;
        const fade = Math.min(1, c.p * 8, (1 - c.p) * 8);              // fade in/out at the edges
        const nx = -cw * .5, ny = -chh * .32, ca = Math.cos(ang), sa = Math.sin(ang);
        c.trail.push([x + c.dir * (nx * ca - ny * sa), y + nx * sa + ny * ca, t]);
        while (c.trail.length && t - c.trail[0][2] > 1.6) c.trail.shift();
        if (c.trail.length > 2) {
          ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
          for (let k = 1; k < c.trail.length; k++) {
            const q = k / c.trail.length, a = c.trail[k - 1], b = c.trail[k];
            ctx.strokeStyle = col(tc, .32 * q * q * fade); ctx.lineWidth = (2 + 10 * q) * cs * scale;
            ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
          }
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.save(); ctx.globalAlpha = fade; ctx.translate(x, y); ctx.rotate(ang * c.dir); ctx.scale(c.dir, 1);
        const glow = SPR.car.tinted('glow' + c.team, lift(tc, .1), t), body = SPR.car.tinted('body' + c.team, mix(P.bg, tc, .15), t);
        if (glow) { ctx.shadowColor = col(tc); ctx.shadowBlur = 14 * scale; ctx.drawImage(glow, -cw / 2, -chh, cw, chh); ctx.shadowBlur = 0; }
        if (body) ctx.drawImage(body, -cw * .485, -chh * .97, cw * .97, chh * .94);
        ctx.restore();
      }
      if (this.pendingGoal) { this.pendingGoal = false; this.goal(S); }
      stepParticles(this.parts, ctx, dt, 0);
      if (this.parts.length > 300) this.parts.splice(0, this.parts.length - 300);
    },
    ball(ctx, x, y, r, t, P, scale) {
      ctx.save();
      ctx.shadowColor = col(P.a1); ctx.shadowBlur = 24 * scale;
      const g = ctx.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r);
      g.addColorStop(0, col(lift(P.ink, .3))); g.addColorStop(.55, col(mix(P.ink, P.a1, .45))); g.addColorStop(1, col(mix(P.bg2, P.a1, .2)));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
      const rot = t * 1.6;
      const patches = [[0, 0], [0, 1.26], [0, 2.51], [0, 3.77], [0, 5.03], [.9, .63], [.9, 3.14], [-.9, 1.9], [-.9, 4.4]];
      for (const [lat, lon0] of patches) {
        const lon = lon0 + rot, d = Math.cos(lat) * Math.cos(lon);
        if (d <= .05) continue;
        const px = x + r * Math.cos(lat) * Math.sin(lon), py = y - r * Math.sin(lat) * .95;
        const pr = r * .3 * Math.sqrt(d);
        ctx.beginPath();
        for (let k = 0; k < 5; k++) { const a = k / 5 * TAU - Math.PI / 2; ctx.lineTo(px + Math.cos(a) * pr * (.4 + .6 * d), py + Math.sin(a) * pr); }
        ctx.closePath(); ctx.fillStyle = col(P.bg2, .75 * d); ctx.fill();
        ctx.strokeStyle = col(P.a1, .8 * d); ctx.lineWidth = 1.5 * scale; ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = col(lift(P.a1, .3), .9); ctx.lineWidth = 2 * scale; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    },
  };

  // =====================================================================
  // VICE — synthwave coastal sunset. Sky, sun, skyline and ground are one cached layer;
  // only the grid, the reflection shimmer, distant tail-lights and palm sway move.
  // =====================================================================
  const vice = {
    label: 'VICE SUNSET',
    init(S) { this.lights = []; this.resize(S); },
    resize(S) {
      const { w, h } = S;
      this.y0 = Math.round(h * .63);
      this.stars = Array.from({ length: 220 }, () => [Math.random() * w, Math.random() * this.y0 * .75, Math.random() * 1.6 + .3, Math.random()]);
      const skH = h * .15, skW = skH * 1600 / 300;
      this.sky = { h: skH, w: skW, offs: [-skW * .37, -skW * .62 + 3] };
      this.windows = Array.from({ length: Math.round(w / 9) }, () => [Math.random() * w, this.y0 - Math.random() * skH * .42, Math.random() < .2 ? 1 : 0, Math.random()]);
      this.R = h * .25;
      invalidate(this);
    },
    staticLayer(ctx, S) {
      const { w, h, P, scale } = S;
      const y0 = this.y0, cx = S.fx * w, R = this.R, sunY = y0 - R * .12;
      let g = ctx.createLinearGradient(0, 0, 0, y0);
      g.addColorStop(0, col(P.bg)); g.addColorStop(.55, col(P.bg2)); g.addColorStop(.9, col(mix(P.bg2, P.a1, .45))); g.addColorStop(1, col(mix(P.a1, P.a2, .3)));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, y0);
      for (const s of this.stars) { ctx.fillStyle = col(P.ink, .15 + .45 * s[3]); ctx.fillRect(s[0], s[1], s[2] * scale, s[2] * scale); }
      // halo
      ctx.globalCompositeOperation = 'lighter';
      const hg = ctx.createRadialGradient(cx, sunY, R * .6, cx, sunY, R * 2.6);
      hg.addColorStop(0, col(P.a1, .4)); hg.addColorStop(1, col(P.a1, 0));
      ctx.fillStyle = hg; ctx.fillRect(0, 0, w, y0);
      ctx.globalCompositeOperation = 'source-over';
      // sun with slices (rendered on a scratch canvas so the slices cut only the sun)
      const D = Math.ceil(R * 2.2), sc = document.createElement('canvas'); sc.width = sc.height = D;
      const sx = sc.getContext('2d');
      const sg = sx.createLinearGradient(0, D * .05, 0, D * .95);
      sg.addColorStop(0, col(lift(P.a2, .25))); sg.addColorStop(.55, col(P.a2)); sg.addColorStop(1, col(P.a1));
      sx.fillStyle = sg; sx.beginPath(); sx.arc(D / 2, D / 2, R, 0, TAU); sx.fill();
      sx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 9; i++) { const k = (i + .5) / 9; sx.fillRect(0, D / 2 + R * (k * 1.1 - .12), D, Math.max(1, R * .075 * k * k)); }
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, y0); ctx.clip();
      ctx.drawImage(sc, cx - D / 2, sunY - D / 2);
      for (let i = 0; i < 3; i++) { ctx.fillStyle = col(P.bg2, .18); ctx.fillRect(0, y0 - R * (.55 + i * .32), w, R * .05); }
      ctx.restore();
      // skyline: far (hazy) + near (dark)
      const sk = this.sky;
      const far = SPR.skyline.tinted('far', mix(P.bg2, P.a1, .25), S.t), near = SPR.skyline.tinted('near', mix(P.bg, P.bg2, .35), S.t);
      if (far) for (let x = sk.offs[1]; x < w; x += sk.w) ctx.drawImage(far, x, y0 - sk.h * .7, sk.w, sk.h * .7);
      if (near) for (let x = sk.offs[0]; x < w; x += sk.w) ctx.drawImage(near, x, y0 - sk.h, sk.w, sk.h);
      for (const wd of this.windows) { ctx.fillStyle = col(wd[2] ? P.a3 : lift(P.a2, .3), .2 + .4 * wd[3]); ctx.fillRect(wd[0], wd[1], 2 * scale, 2.5 * scale); }
      // ground
      g = ctx.createLinearGradient(0, y0, 0, h);
      g.addColorStop(0, col(mix(P.bg2, P.a1, .12))); g.addColorStop(1, col(P.bg));
      ctx.fillStyle = g; ctx.fillRect(0, y0, w, h - y0);
      return !!(far && near);
    },
    draw(S) {
      const { ctx, w, h, dt, t, P, scale } = S;
      const y0 = this.y0, cx = S.fx * w, R = this.R;
      cachedLayer(this, S, x => this.staticLayer(x, S));
      // sun reflection shimmer (slow)
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 14; i++) {
        const yy = y0 + (h - y0) * (i / 14) ** 1.6 * .7 + 2, ww = R * (1.1 - i / 18) * (.8 + .2 * Math.sin(t * .6 + i * 1.3));
        ctx.fillStyle = col(P.a1, .14 * (1 - i / 14)); ctx.fillRect(cx - ww / 2, yy, ww, Math.max(1, 2 * scale + i * .4 * scale));
      }
      // neon grid, gentle forward drift
      this.ph = ((this.ph || 0) + dt * .12 * moodMul(S)) % 1;
      ctx.lineWidth = 1.5 * scale;
      const gg = ctx.createLinearGradient(0, y0, 0, h);
      gg.addColorStop(0, col(P.a3, 0)); gg.addColorStop(.25, col(P.a3, .4)); gg.addColorStop(1, col(P.a3, .75));
      ctx.strokeStyle = gg; ctx.beginPath();
      for (let i = -30; i <= 30; i++) { ctx.moveTo(cx + i * w * .004, y0); ctx.lineTo(cx + i * w * .09, h); }
      for (let k = 0; k < 22; k++) { const z = k + 1 - this.ph; const yy = y0 + (h - y0) / (z * .55 + .45); if (yy > h) continue; ctx.moveTo(0, yy); ctx.lineTo(w, yy); }
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      // distant tail-lights along the horizon: rare and dim
      if (Math.random() < dt * .4) {
        const dir = Math.random() < .5 ? 1 : -1;
        this.lights.push({ x: dir > 0 ? -20 : w + 20, v: dir * rand(.03, .06) * w, c: dir > 0 ? P.a2 : P.ink });
      }
      for (let i = this.lights.length - 1; i >= 0; i--) {
        const L = this.lights[i];
        L.x += L.v * dt;
        if (L.x < -40 || L.x > w + 40) { this.lights.splice(i, 1); continue; }
        ctx.fillStyle = col(L.c, .45); ctx.fillRect(L.x, y0 + 2 * scale, 12 * scale, 1.5 * scale);
      }
      // palms (near-black, with a rim of accent light), swaying slowly
      // each palm has its own exact-size sprite slots, so drawing never rescales a big bitmap
      const rimC = mix(P.a1, P.a2, .4);
      const palms = [[.035, 1.0, -1], [.14, .62, 1], [.235, .4, -1], [.985, .92, 1], [.86, .45, -1]];
      palms.forEach(([px, sz, flip], i) => {
        const ph2 = Math.round(h * sz), pw = Math.round(ph2 * 520 / 900);
        const rim = SPR.palm.tinted('rim' + i, rimC, t, pw, ph2), dark = SPR.palm.tinted('dark' + i, [6, 4, 10], t, pw, ph2);
        if (!dark) return;
        const sway = Math.sin(t * .35 + px * 9) * .012 * S.intensity;
        ctx.save(); ctx.translate(px * w, h + ph2 * .02); ctx.rotate(sway); ctx.scale(flip, 1);
        if (rim) { ctx.globalAlpha = .5; ctx.drawImage(rim, -pw * .5 + 3 * scale, -ph2 - 3 * scale); ctx.globalAlpha = 1; }
        ctx.drawImage(dark, -pw * .5, -ph2);
        ctx.restore();
      });
    },
  };

  // =====================================================================
  // CIRCUIT — PCB traces, slow data pulses, central chip
  // =====================================================================
  const circuit = {
    label: 'CIRCUIT',
    init(S) { this.resize(S); },
    resize(S) {
      const { w, h } = S;
      const g = this.g = Math.max(10, Math.round(h / 34));
      const cols = Math.ceil(w / g), rows = Math.ceil(h / g);
      const cx = Math.round(S.fx * w / g), cy = Math.round(h * .47 / g), chip = Math.round(h * .1 / g);
      this.chip = { x: cx * g, y: cy * g, r: chip * g };
      const used = new Set();
      const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
      this.traces = [];
      const inChip = (x, y) => Math.abs(x - cx) <= chip && Math.abs(y - cy) <= chip;
      const tries = Math.round(cols * rows / 9);
      for (let n = 0; n < tries; n++) {
        let x, y, d;
        if (n < 48) { // pins radiating from the chip
          const side = n % 4, off = (n >> 2) % 12 - 6;
          d = [[1, 0], [0, 1], [-1, 0], [0, -1]][side];
          x = cx + (d[0] ? d[0] * (chip + 1) : off); y = cy + (d[1] ? d[1] * (chip + 1) : off);
          d = dirs.findIndex(v => v[0] === d[0] && v[1] === d[1]);
        } else { x = Math.random() * cols | 0; y = Math.random() * rows | 0; d = (Math.random() * 4 | 0) * 2; }
        if (used.has(x + ',' + y) || inChip(x, y)) continue;
        const pts = [[x, y]]; used.add(x + ',' + y);
        const len = n < 48 ? 14 + Math.random() * 30 | 0 : 4 + Math.random() * 18 | 0;
        for (let s = 0; s < len; s++) {
          if (Math.random() < .18) d = (d + (Math.random() < .5 ? 1 : 7)) % 8;
          const nx = x + dirs[d][0], ny = y + dirs[d][1];
          if (nx < 0 || ny < 0 || nx > cols || ny > rows || used.has(nx + ',' + ny) || inChip(nx, ny)) break;
          x = nx; y = ny; used.add(x + ',' + y);
          const last = pts[pts.length - 1], prev = pts[pts.length - 2];
          if (prev && (last[0] - prev[0]) === dirs[d][0] && (last[1] - prev[1]) === dirs[d][1]) { last[0] = x; last[1] = y; }
          else pts.push([x, y]);
        }
        if (pts.length < 2) continue;
        const P2 = pts.map(([a, b]) => [a * g, b * g]);
        let L = 0; const segs = [];
        for (let i = 1; i < P2.length; i++) { const l = Math.hypot(P2[i][0] - P2[i - 1][0], P2[i][1] - P2[i - 1][1]); segs.push(l); L += l; }
        this.traces.push({ p: P2, segs, L });
      }
      const path = new Path2D(), pads = new Path2D();
      for (const tr of this.traces) {
        tr.p.forEach(([a, b], i) => i ? path.lineTo(a, b) : path.moveTo(a, b));
        const e = tr.p[tr.p.length - 1]; pads.moveTo(e[0] + g * .22, e[1]); pads.arc(e[0], e[1], g * .22, 0, TAU);
      }
      this.path = path; this.pads = pads;
      // Stroke the thousands of trace segments ONCE into a white alpha mask; palette changes only re-tint it
      // (a 'source-in' fill keeps the alpha, so the same canvas can be re-tinted forever).
      const m = this.traceMask = document.createElement('canvas'); m.width = w; m.height = h;
      const mx = m.getContext('2d');
      mx.lineCap = 'round'; mx.lineJoin = 'round';
      mx.strokeStyle = 'rgba(255,255,255,.12)'; mx.lineWidth = g * .16; mx.stroke(path);
      mx.strokeStyle = 'rgba(255,255,255,.24)'; mx.lineWidth = Math.max(1, g * .05); mx.stroke(path);
      mx.fillStyle = 'rgba(255,255,255,.3)'; mx.fill(pads);
      this.pulses = Array.from({ length: Math.min(40, this.traces.length) }, () => this.newPulse(true));
      const pc = document.createElement('canvas'); pc.width = pc.height = g;
      const px = pc.getContext('2d'); px.fillStyle = 'rgba(255,255,255,.07)'; px.fillRect(0, 0, Math.max(1, g / 12), Math.max(1, g / 12));
      this.patternSrc = pc;
      invalidate(this);
    },
    newPulse(initial) {
      const tr = this.traces[Math.random() * this.traces.length | 0];
      return { tr, s: initial ? Math.random() * tr.L : -Math.random() * tr.L, v: rand(.3, .8), c: Math.random() * 3 | 0, rev: Math.random() < .5 };
    },
    at(tr, s) {
      if (s <= 0) return tr.p[0];
      for (let i = 0; i < tr.segs.length; i++) {
        if (s <= tr.segs[i]) { const a = tr.p[i], b = tr.p[i + 1], k = s / tr.segs[i]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; }
        s -= tr.segs[i];
      }
      return tr.p[tr.p.length - 1];
    },
    staticLayer(ctx, S) {
      const { w, h, P, scale } = S;
      const g = this.g, { x: cx, y: cy, r } = this.chip;
      const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * .7);
      bg.addColorStop(0, col(P.bg2)); bg.addColorStop(1, col(P.bg));
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = ctx.createPattern(this.patternSrc, 'repeat'); ctx.fillRect(0, 0, w, h);
      const mx = this.traceMask.getContext('2d');
      mx.globalCompositeOperation = 'source-in'; mx.fillStyle = col(P.a1); mx.fillRect(0, 0, w, h);
      mx.globalCompositeOperation = 'source-over';
      ctx.drawImage(this.traceMask, 0, 0);
      // chip body + glow (static: glow comes from a gradient, not per-frame shadowBlur)
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(cx, cy, r * .8, cx, cy, r * 2.4);
      glow.addColorStop(0, col(P.a1, .28)); glow.addColorStop(1, col(P.a1, 0));
      ctx.fillStyle = glow; ctx.fillRect(cx - r * 2.4, cy - r * 2.4, r * 4.8, r * 4.8);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = col(mix(P.bg, P.bg2, .6)); ctx.strokeStyle = col(P.a1, .85); ctx.lineWidth = 2.5 * scale;
      ctx.beginPath(); ctx.roundRect(cx - r, cy - r, r * 2, r * 2, r * .08); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = col(P.a1, .3); ctx.lineWidth = scale;
      ctx.strokeRect(cx - r * .72, cy - r * .72, r * 1.44, r * 1.44);
      ctx.fillStyle = col(P.ink, .85); ctx.font = `700 ${Math.round(r * .16)}px "Orbitron", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('SW-X1', cx, cy);
      ctx.font = `500 ${Math.round(r * .08)}px "JetBrains Mono", monospace`; ctx.fillStyle = col(P.a1, .7);
      ctx.fillText('LINK STABLE', cx, cy + r * .2);
      ctx.textAlign = 'start';
    },
    draw(S) {
      const { ctx, dt, t, P, scale } = S;
      const g = this.g;
      cachedLayer(this, S, x => this.staticLayer(x, S));
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // pulses, batched into one tail path and one head path per colour
      const acc = [P.a1, P.a2, P.a3];
      const tails = [new Path2D(), new Path2D(), new Path2D()], heads = [new Path2D(), new Path2D(), new Path2D()];
      const sp = g * 4 * moodMul(S), tail = g * 4;
      for (let i = 0; i < this.pulses.length; i++) {
        const q = this.pulses[i];
        q.s += q.v * sp * dt;
        if (q.s > q.tr.L + tail) { this.pulses[i] = this.newPulse(); continue; }
        const tp = tails[q.c];
        for (let k = 0; k <= 6; k++) {
          const along = q.s - tail * k / 6;
          if (along < 0) break;
          const [x, y] = this.at(q.tr, q.rev ? q.tr.L - Math.min(q.tr.L, along) : Math.min(q.tr.L, along));
          k ? tp.lineTo(x, y) : tp.moveTo(x, y);
        }
        if (q.s >= 0 && q.s <= q.tr.L) {
          const [x, y] = this.at(q.tr, q.rev ? q.tr.L - q.s : q.s);
          heads[q.c].moveTo(x + g * .15, y); heads[q.c].arc(x, y, g * .15, 0, TAU);
        }
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = g * .12;
      for (let c = 0; c < 3; c++) {
        ctx.strokeStyle = col(acc[c], .35); ctx.stroke(tails[c]);
        ctx.fillStyle = col(lift(acc[c], .3), .7); ctx.fill(heads[c]);
      }
      ctx.globalCompositeOperation = 'source-over';
      // die: slowly rotating rings
      const { x: cx, y: cy, r } = this.chip;
      ctx.save(); ctx.translate(cx, cy);
      for (let i = 0; i < 3; i++) {
        ctx.save(); ctx.rotate(t * (.04 + i * .025) * (i % 2 ? -1 : 1));
        ctx.strokeStyle = col(acc[i], .55); ctx.lineWidth = (3 - i) * scale;
        ctx.setLineDash([r * .2, r * .08 + i * r * .05]);
        ctx.beginPath(); ctx.arc(0, 0, r * (.55 - i * .1), 0, TAU); ctx.stroke();
        ctx.restore();
      }
      ctx.setLineDash([]);
      ctx.restore();
    },
  };

  SW.scenes = { rain, arena, vice, circuit };
  SW.sceneOrder = ['rain', 'arena', 'vice', 'circuit'];
  SW.sceneUtil = { release };
  SW.sprites = SPR;
})();
