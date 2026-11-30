/* SIGNAL//WALL — album-art palette engine.
   extract(img) -> { bg, bg2, a1, a2, a3, ink, swatches[], mono }  (all colours are [r,g,b] 0..255)
   Pipeline: downscale to 48px -> k-means (k=8) -> score clusters for "vibrancy" -> assign roles
   -> normalise lightness/saturation so accents glow on a dark wallpaper whatever the cover looks like.
   Colourfulness uses CHROMA ((max-min)/255), not HSL saturation: HSL saturation explodes near black/white,
   so JPEG noise in a black area would otherwise look "vivid". */
(function () {
  'use strict';

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        default: h = (r - g) / d + 4;
      }
      h *= 60;
    }
    return [h, s, l];
  }

  function hslToRgb([h, s, l]) {
    h = ((h % 360) + 360) % 360 / 360;
    if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const f = t => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(v * 255));
  }

  const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const toHex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const fromHex = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const chromaOf = c => (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / 255;
  const lift = (c, k) => c.map(v => v + (255 - v) * k);

  function sample(img, size = 48) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, size, size);
    const d = x.getImageData(0, 0, size, size).data; // throws if the image is cross-origin tainted
    const px = [];
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) px.push([d[i], d[i + 1], d[i + 2]]);
    return px;
  }

  function kmeans(px, k = 8, iters = 10) {
    // deterministic init: spread seeds across the luminance-sorted pixel list
    const sorted = px.slice().sort((a, b) => (a[0] * .3 + a[1] * .59 + a[2] * .11) - (b[0] * .3 + b[1] * .59 + b[2] * .11));
    let cents = Array.from({ length: k }, (_, i) => sorted[Math.floor((i + .5) / k * sorted.length)].slice());
    const assign = new Array(px.length).fill(0);
    for (let it = 0; it < iters; it++) {
      const sums = cents.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < px.length; i++) {
        const p = px[i];
        let best = 0, bd = Infinity;
        for (let j = 0; j < k; j++) {
          const c = cents[j];
          const dr = p[0] - c[0], dg = p[1] - c[1], db = p[2] - c[2];
          const dd = 2 * dr * dr + 4 * dg * dg + 3 * db * db; // cheap perceptual weighting
          if (dd < bd) { bd = dd; best = j; }
        }
        assign[i] = best;
        const s = sums[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
      }
      cents = sums.map((s, j) => s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cents[j]);
    }
    const counts = new Array(k).fill(0);
    assign.forEach(a => counts[a]++);
    return cents.map((rgb, i) => ({ rgb, count: counts[i] / px.length, hsl: rgbToHsl(rgb), chroma: chromaOf(rgb) }))
      .filter(c => c.count > 0.004);
  }

  // Make a colour usable as a glowing accent on a near-black background.
  function asAccent([h, s, l], minS = 0.55) {
    return hslToRgb([h, clamp(Math.max(s, minS), 0, 1), clamp(l, 0.55, 0.68)]);
  }

  // chroma-weighted circular mean hue; returns [hue, weight]
  function meanHue(clusters) {
    let x = 0, y = 0, wsum = 0;
    for (const c of clusters) {
      const w = c.count * c.chroma;
      x += Math.cos(c.hsl[0] * Math.PI / 180) * w; y += Math.sin(c.hsl[0] * Math.PI / 180) * w; wsum += w;
    }
    return [(Math.atan2(y, x) * 180 / Math.PI + 360) % 360, wsum];
  }

  const unmud = hue => (hue > 45 && hue < 85 ? 34 : hue); // very dark yellows read as olive; use warm brown

  function build(clusters, fallbackHue = 205) {
    const vib = c => Math.sqrt(c.count) * Math.pow(c.chroma, 1.1) * Math.max(0.15, 1 - Math.abs(c.hsl[2] - 0.5) * 1.2);
    const byVib = clusters.slice().sort((a, b) => vib(b) - vib(a));
    const byCount = clusters.slice().sort((a, b) => b.count - a.count);
    const maxChroma = Math.max(...clusters.map(c => c.chroma));
    const mono = maxChroma < 0.12;

    let a1, a2, a3, h1, h2, s1 = .5;
    if (mono) {
      // near-monochrome cover: keep the faint tint it has, or go neutral silver for true greys
      const [mh, weight] = meanHue(clusters);
      const grey = weight < 0.012;
      h1 = grey ? fallbackHue : mh;
      a1 = hslToRgb([h1, grey ? .1 : .3, grey ? .8 : .72]);
      h2 = (h1 + (grey ? 0 : 35)) % 360;
      a2 = hslToRgb([h2, grey ? .35 : .45, .62]);
      a3 = hslToRgb([(h1 + 180) % 360, .25, .62]);
      s1 = grey ? .1 : .3;
    } else {
      const top = byVib[0];
      h1 = top.hsl[0]; s1 = top.hsl[1];
      const pickDistinct = (fromHue, minDist, exclude = []) =>
        byVib.find(c => c.chroma > 0.15 && hueDist(c.hsl[0], fromHue) >= minDist && exclude.every(h => hueDist(c.hsl[0], h) >= minDist * .7));
      const c2 = pickDistinct(h1, 38);
      h2 = c2 ? c2.hsl[0] : (h1 + 48) % 360;
      const c3 = pickDistinct(h1, 30, [h2]);
      const h3 = c3 ? c3.hsl[0] : (h1 + 200) % 360;
      a1 = asAccent([h1, s1, top.hsl[2]], 0.6);
      a2 = asAccent([h2, c2 ? c2.hsl[1] : Math.max(.5, s1 * .9), c2 ? c2.hsl[2] : .58], 0.55);
      a3 = asAccent([h3, c3 ? c3.hsl[1] : .45, c3 ? c3.hsl[2] : .6], 0.45);
    }

    // background: hue of the most common *colourful* cluster (gradient covers otherwise give muddy hues)
    const domC = byCount.find(c => c.chroma > .12 && c.count > .06);
    const bgHue = unmud(domC ? domC.hsl[0] : h1);
    const bgSat = mono ? clamp(s1, .08, .3) : clamp((domC ? domC.hsl[1] : s1) * 0.75, 0.12, 0.6);
    const bg = hslToRgb([bgHue, bgSat, 0.055]);
    const diff = ((h2 - bgHue + 540) % 360) - 180;
    const lean = Math.abs(diff) > 90 ? 0 : clamp(diff, -30, 30);  // a midpoint of complementary hues lands on an unrelated hue
    const bg2 = hslToRgb([unmud((bgHue + lean + 360) % 360), clamp(bgSat * 1.1, 0.08, 0.6), 0.13]);
    const ink = hslToRgb([h1, mono ? .1 : 0.3, 0.94]);

    const swatches = byCount.slice(0, 6).map(c => c.rgb.map(Math.round));
    return { bg, bg2, a1, a2, a3, ink, swatches, mono, hue: h1 };
  }

  function extract(img) {
    const px = sample(img);
    if (px.length < 16) return null;
    return build(kmeans(px));
  }

  // Theme-default palettes (used before any track plays, or when source = off).
  const PRESETS = {
    rain:    { bg: [2, 8, 4],    bg2: [6, 26, 12],  a1: [60, 255, 120], a2: [180, 255, 90],  a3: [40, 200, 255], ink: [214, 255, 226] },
    arena:   { bg: [4, 8, 20],   bg2: [12, 26, 60], a1: [0, 170, 255],  a2: [255, 140, 20],  a3: [140, 90, 255], ink: [228, 240, 255] },
    vice:    { bg: [12, 4, 22],  bg2: [44, 10, 54], a1: [255, 60, 172], a2: [255, 170, 60],  a3: [40, 220, 255], ink: [255, 236, 248] },
    circuit: { bg: [4, 8, 16],   bg2: [10, 22, 40], a1: [0, 229, 255],  a2: [124, 92, 255],  a3: [255, 46, 136], ink: [226, 242, 255] },
  };
  for (const p of Object.values(PRESETS)) p.swatches = [p.a1, p.a2, p.a3, p.bg2, p.ink];

  function lerpColor(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  SW.color = { extract, build, rgbToHsl, hslToRgb, toHex, fromHex, lerpColor, asAccent, PRESETS, hueDist, lift };
})();
