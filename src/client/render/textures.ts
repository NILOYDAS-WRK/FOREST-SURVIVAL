/**
 * Procedurally painted textures (ground detail, water ripples, clouds). Nothing is downloaded.
 */
import { DynamicTexture, RawTexture, Texture, type Scene } from '@babylonjs/core';
import { valueNoise } from '../../shared/world';

/**
 * Tileable grayscale detail noise for the ground, multiplied over terrain vertex colours.
 * @param scene Target scene.
 * @param size Texture size in pixels.
 */
export function createGroundDetail(scene: Scene, size = 256): DynamicTexture {
  const tex = new DynamicTexture('groundDetail', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  const period = 8;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sample on a torus so the texture tiles seamlessly.
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const n =
        valueNoise(Math.cos(u) * period + 50, Math.sin(v) * period + Math.sin(u) * 3, 7) * 0.5 +
        valueNoise(Math.cos(u) * period * 3 + 9, Math.sin(v) * period * 3 + Math.cos(v) * 5, 8) * 0.5;
      const k = Math.floor(185 + (n - 0.5) * 120);
      const i = (y * size + x) * 4;
      img.data[i] = k;
      img.data[i + 1] = k;
      img.data[i + 2] = k;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

/**
 * Tileable normal map of gentle ripples for the pond, built from integer-frequency sine waves.
 * @param scene Target scene.
 * @param size Texture size in pixels.
 */
export function createWaterNormals(scene: Scene, size = 256): DynamicTexture {
  const tex = new DynamicTexture('waterNormals', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  const waves = [
    [3, 1, 0.0, 1.0],
    [-2, 4, 1.3, 0.7],
    [5, -3, 2.1, 0.5],
    [-7, -5, 0.4, 0.35],
    [9, 7, 3.3, 0.25],
    [-12, 10, 1.7, 0.18],
  ];
  const height = (x: number, y: number) => {
    let h = 0;
    for (const [kx, ky, ph, amp] of waves) h += Math.sin(((kx * x + ky * y) / size) * Math.PI * 2 + ph) * amp;
    return h;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = height(x + 1, y) - height(x - 1, y);
      const dy = height(x, y + 1) - height(x, y - 1);
      const nx = -dx * 0.9;
      const ny = -dy * 0.9;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      img.data[i] = Math.floor(((nx / len) * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.floor(((ny / len) * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.floor(((1 / len) * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

/**
 * A soft but clearly shaped cumulus cloud: round puffs with a short edge falloff, a flat base,
 * a shaded blue-grey underside and bright tops.
 * @param scene Target scene.
 * @param seed Shape seed.
 */
export function createCloudTexture(scene: Scene, seed: number): DynamicTexture {
  const w = 1024;
  const h = 512;
  const tex = new DynamicTexture(`cloud${seed}`, { width: w, height: h }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const base = h * 0.8;
  const margin = 6;
  const fit = (x: number, y: number, r: number) => Math.min(r, x - margin, w - x - margin, y - margin);
  // A heap of strongly overlapping round puffs (a wide base row plus a few piled on top),
  // so the outline reads as one cauliflower cumulus rather than a chain of circles.
  const puffs: Array<[number, number, number]> = [];
  const span = w * (0.42 + rnd() * 0.36);
  const left = (w - span) / 2;
  const n = 5 + Math.floor(rnd() * 4);
  const spacing = span / (n - 1);
  const tall = 0.8 + rnd() * 0.45;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const bulge = Math.sin(t * Math.PI);
    const x = left + i * spacing + (rnd() - 0.5) * spacing * 0.4;
    let r = spacing * (0.75 + rnd() * 0.35) * (0.55 + 0.75 * bulge) * tall;
    const y = base - r * (0.35 + rnd() * 0.2);
    r = fit(x, y, r);
    peak = Math.max(peak, r);
    if (r > 10) puffs.push([x, y, r]);
  }
  const tops = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < tops; i++) {
    const x = left + span * (0.3 + rnd() * 0.4);
    let r = peak * (0.55 + rnd() * 0.3);
    const y = base - peak * (0.95 + rnd() * 0.35);
    r = fit(x, y, r);
    if (r > 10) puffs.push([x, y, r]);
  }
  // A puff: solid body with a thin soft rim of fixed width, so edges are defined at any size.
  const rim = 5;
  const puff = (x: number, y: number, r: number, rgb: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},1)`);
    g.addColorStop(Math.max(0, 1 - rim / r), `rgba(${rgb},1)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  // Shaded undersides first, then sunlit tops that cover the upper edge (no grey outline on top).
  for (const [x, y, r] of puffs) puff(x, y, r, '204,214,228');
  for (const [x, y, r] of puffs) puff(x - r * 0.05, y - r * 0.1, r * 0.93, '255,255,255');
  // Flat, slightly soft base.
  ctx.globalCompositeOperation = 'destination-out';
  const cut = ctx.createLinearGradient(0, base - 10, 0, base + 6);
  cut.addColorStop(0, 'rgba(0,0,0,0)');
  cut.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = cut;
  ctx.fillRect(0, base - 10, w, h - base + 10);
  ctx.globalCompositeOperation = 'source-over';
  tex.update();
  return tex;
}

/**
 * Light source for the sun shafts pass only: a bright core inside a wide soft glow, so beams
 * fan out from any canopy gap near the sun, not just from the tiny visible disc.
 * @param scene Target scene.
 */
export function createShaftSourceTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture('shaftSource', { width: size, height: size }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,250,235,1)');
  g.addColorStop(0.08, 'rgba(255,250,235,1)');
  g.addColorStop(0.25, 'rgba(255,245,225,0.3)');
  g.addColorStop(0.6, 'rgba(255,245,225,0.06)');
  g.addColorStop(1, 'rgba(255,245,225,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  return tex;
}

/**
 * A small, crisp sun disc with a tight halo, drawn on a billboard.
 * @param scene Target scene.
 */
export function createSunTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture('sunDisc', { width: size, height: size }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  const c = size / 2;
  const halo = ctx.createRadialGradient(c, c, size * 0.1, c, c, c);
  halo.addColorStop(0, 'rgba(255,246,220,0.5)');
  halo.addColorStop(0.35, 'rgba(255,240,205,0.12)');
  halo.addColorStop(1, 'rgba(255,240,205,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(255,252,240,1)';
  ctx.beginPath();
  ctx.arc(c, c, size * 0.12, 0, Math.PI * 2);
  ctx.fill();
  tex.update();
  return tex;
}

/**
 * A painted pine branch with needles on a transparent background, for alpha-tested foliage cards.
 * The branch runs along u (0 = trunk end, 1 = tip). The top and bottom rows are a solid white
 * strip, so trunk and core geometry can sample an opaque texel and take their colour from vertex colours.
 * @param scene Target scene.
 */
export function createPineBranchTexture(scene: Scene): Texture {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, 6);
  ctx.fillRect(0, H - 6, W, 6);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cy = H / 2;
  const needleColor = (t: number, light: number) => {
    // Dark teal-green at the inner end, lighter sunlit green toward the tip.
    const r = Math.round(20 + 50 * t * light);
    const g = Math.round(46 + 62 * t * light + 10 * rnd());
    const b = Math.round(36 + 30 * t * light);
    return `rgb(${r},${g},${b})`;
  };
  const needle = (x: number, y: number, ang: number, len: number, tip: number) => {
    const dark = rnd();
    const r = Math.round(24 + 26 * dark + 56 * tip);
    const g = Math.round(58 + 44 * dark + 60 * tip);
    const b = Math.round(46 + 26 * dark + 26 * tip);
    ctx.strokeStyle = `rgb(${r},${g},${b})`;
    ctx.lineWidth = 1 + rnd() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  };
  // A sprig: a stem fringed with needles on both sides, lighter toward its own tip.
  const sprig = (x0: number, y0: number, ang: number, length: number, needleLen: number) => {
    const steps = Math.ceil(length / 1.4);
    for (let i = 0; i < steps; i++) {
      const k = i / steps;
      const x = x0 + Math.cos(ang) * length * k;
      const y = y0 + Math.sin(ang) * length * k;
      const tip = Math.max(0, (k - 0.55) / 0.45) * (0.6 + rnd() * 0.4);
      const l = needleLen * (1 - k * 0.45) * (0.7 + rnd() * 0.6);
      needle(x, y, ang - 0.9 - rnd() * 0.5, l, tip);
      needle(x, y, ang + 0.9 + rnd() * 0.5, l, tip);
    }
  };
  // Side sprigs fan out from the main stem, longest near the trunk, irregular so cards don't look like leaves.
  for (let x = 14; x < W - 60; x += 18 + rnd() * 16) {
    const t = x / W;
    const reach = H * (0.42 - t * 0.28) * (0.7 + rnd() * 0.45);
    for (const side of [-1, 1]) {
      if (rnd() < 0.15) continue;
      const ang = side * (0.55 + rnd() * 0.45);
      sprig(x, cy, ang, reach / Math.sin(Math.abs(ang)) * 0.9, 9 + 6 * (1 - t));
    }
  }
  sprig(4, cy, 0, W - 12, 12);
  // Transparent pixels must carry needle colour, not black: smaller mip levels average them in,
  // and black there turns cards seen edge-on or from below into dark silhouettes.
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) {
      d[i] = 34;
      d[i + 1] = 76;
      d[i + 2] = 58;
    }
  }
  const tex = RawTexture.CreateRGBATexture(new Uint8Array(d.buffer), W, H, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.name = 'pineBranch';
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

/**
 * Pale full moon with soft grey "seas" and a faint cool halo.
 * @param scene Target scene.
 */
export function createMoonTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture('moonDisc', { width: size, height: size }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  const c = size / 2;
  const r = size * 0.16;
  const halo = ctx.createRadialGradient(c, c, r * 0.9, c, c, c);
  halo.addColorStop(0, 'rgba(200,215,255,0.28)');
  halo.addColorStop(0.4, 'rgba(180,200,255,0.06)');
  halo.addColorStop(1, 'rgba(180,200,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.clip();
  const body = ctx.createRadialGradient(c - r * 0.3, c - r * 0.3, r * 0.1, c, c, r);
  body.addColorStop(0, '#f6f4ec');
  body.addColorStop(1, '#d9dbd8');
  ctx.fillStyle = body;
  ctx.fillRect(c - r, c - r, r * 2, r * 2);
  // Seas: a few soft darker blotches.
  const seas: Array<[number, number, number]> = [[-0.3, -0.2, 0.32], [0.2, -0.35, 0.22], [0.1, 0.2, 0.28], [-0.25, 0.35, 0.18], [0.4, 0.1, 0.15]];
  for (const [x, y, s] of seas) {
    const g = ctx.createRadialGradient(c + x * r, c + y * r, 0, c + x * r, c + y * r, s * r);
    g.addColorStop(0, 'rgba(150,155,160,0.45)');
    g.addColorStop(1, 'rgba(150,155,160,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  ctx.restore();
  tex.update();
  return tex;
}

/**
 * One raindrop streak: a thin vertical line, brightest in the middle.
 * @param scene Target scene.
 */
export function createRainTexture(scene: Scene): DynamicTexture {
  const w = 8;
  const h = 64;
  const tex = new DynamicTexture('rainStreak', { width: w, height: h }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(w / 2 - 1.5, 0, 3, h);
  tex.update();
  return tex;
}

/**
 * A rain splash: a few droplets thrown up in a small crown, over a faint flat ripple.
 * @param scene Target scene.
 */
export function createSplashTexture(scene: Scene): DynamicTexture {
  const size = 32;
  const tex = new DynamicTexture('rainSplash', { width: size, height: size }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  // Faint ripple at the bottom.
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.ellipse(16, 28, 9, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  // Droplets in a crown.
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (const [x, y, r] of [[8, 22, 1.4], [12, 15, 1.6], [16, 12, 1.8], [20, 15, 1.6], [24, 22, 1.4]]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  tex.update();
  return tex;
}

/**
 * A star: a soft round dot, opaque in the middle and clear at the edge.
 * @param scene Target scene.
 */
export function createStarTexture(scene: Scene): DynamicTexture {
  const size = 32;
  const tex = new DynamicTexture('star', { width: size, height: size }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.update();
  return tex;
}
