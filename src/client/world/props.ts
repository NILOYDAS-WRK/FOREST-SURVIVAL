/**
 * Procedural stylised meshes: pines, broadleaf trees, rocks, bushes, flowers and grass clumps.
 * Each builder returns one vertex-coloured mesh used as a thin-instance source.
 * These are placeholders for free Quaternius/Kenney models in a later phase.
 */
import { CreateIcoSphereVertexData, Vector3, VertexData, type Mesh, type Scene } from '@babylonjs/core';
import { createRng, valueNoise } from '../../shared/world';
import { GeoBuilder, mix, shade, type RGB } from './geo';

const BARK: RGB = [0.46, 0.33, 0.23];
const BARK_DARK: RGB = [0.3, 0.21, 0.14];

/** Adds a tapered cylinder (trunk or branch) from `a` to `b`. */
function cylinder(g: GeoBuilder, a: Vector3, b: Vector3, r0: number, r1: number, segs: number, c0: RGB, c1: RGB): void {
  const axis = b.subtract(a);
  const up = axis.normalizeToNew();
  const side = Math.abs(up.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const u = Vector3.Cross(up, side).normalize();
  const v = Vector3.Cross(up, u).normalize();
  const base = g.vertexCount;
  for (let ring = 0; ring < 2; ring++) {
    const center = ring === 0 ? a : b;
    const r = ring === 0 ? r0 : r1;
    for (let s = 0; s <= segs; s++) {
      const t = (s / segs) * Math.PI * 2;
      const n = u.scale(Math.cos(t)).add(v.scale(Math.sin(t)));
      g.vertex(center.add(n.scale(r)), n, ring === 0 ? c0 : c1);
    }
  }
  for (let s = 0; s < segs; s++) {
    const i0 = base + s;
    const i1 = base + s + 1;
    const j0 = base + segs + 1 + s;
    const j1 = base + segs + 2 + s;
    g.tri(i0, j0, i1);
    g.tri(i1, j0, j1);
  }
}

/** Nominal pine height for a variant; the near (cards) and far (solid) versions share it. */
export function pineHeight(variant: number): number {
  return 17 + variant * 0.9;
}

const NEEDLE_DARK: RGB = [0.08, 0.19, 0.15];
const NEEDLE_MID: RGB = [0.13, 0.3, 0.21];

/**
 * Builds the near-distance pine: a thin dark trunk, a dark inner core, and many drooping
 * alpha-textured branch cards in tiers from bottom to top (uses `createPineBranchTexture`).
 * @param scene Target scene.
 * @param variant 0..3 shape variant.
 */
export function buildPineCards(scene: Scene, variant: number): Mesh {
  const rng = createRng(1000 + variant * 17);
  const g = new GeoBuilder();
  const H = pineHeight(variant);
  const R = 2.5 + rng() * 0.5;
  const crownBase = H * (0.2 + rng() * 0.05);
  cylinder(g, new Vector3(0, -0.4, 0), new Vector3(0, H * 0.9, 0), 0.3, 0.05, 7, BARK_DARK, BARK);
  // Dark core so gaps between branches read as deep foliage, not sky.
  cylinder(g, new Vector3(0, crownBase + 0.6, 0), new Vector3(0, H - 0.8, 0), R * 0.24, 0.1, 8, NEEDLE_DARK, NEEDLE_MID);

  const tiers = 15 + (variant % 2) * 2;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1); // 0 bottom .. 1 top
    const y0 = crownBase + (H - 1.2 - crownBase) * t;
    const len = 0.55 + R * Math.pow(1 - t, 0.85) * (0.85 + rng() * 0.3);
    const branches = Math.max(4, Math.round(9 - t * 4));
    const twist = rng() * Math.PI * 2;
    for (let b = 0; b < branches; b++) {
      const a = twist + (b / branches) * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a));
      const side = new Vector3(-dir.z, 0, dir.x);
      const tilt = (b % 2 === 0 ? 1 : -1) * (0.35 + rng() * 0.25);
      const across = side.scale(Math.cos(tilt)).add(new Vector3(0, Math.sin(tilt), 0));
      const droop = (0.3 + rng() * 0.25) * len;
      const width = len * (0.62 + rng() * 0.12);
      const rows: number[][] = [];
      for (const k of [0, 0.5, 1]) {
        const c = new Vector3(0, y0, 0).add(dir.scale(len * k + 0.1)).add(new Vector3(0, -droop * k * k, 0));
        const n = dir.scale(0.55).add(new Vector3(0, 0.85, 0));
        const lit = 0.78 + 0.28 * k + 0.1 * t;
        const col: RGB = [lit, lit, lit];
        const half = across.scale(width / 2);
        // v is stretched a little past the painted silhouette so the card edges stay transparent.
        rows.push([g.vertex(c.subtract(half), n, col, k * 0.98 + 0.01, 0.06), g.vertex(c.add(half), n, col, k * 0.98 + 0.01, 0.94)]);
      }
      for (let r = 0; r < 2; r++) {
        const [a0, a1] = rows[r];
        const [b0, b1] = rows[r + 1];
        g.tri(a0, b0, a1);
        g.tri(a1, b0, b1);
      }
    }
  }
  // Pointed leader at the very top: a slim solid spike.
  const tip = g.vertex(new Vector3(0, H + 0.8, 0), new Vector3(0, 1, 0), [0.14, 0.28, 0.19]);
  const ring: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    ring.push(g.vertex(new Vector3(Math.cos(a) * 0.32, H - 1.6, Math.sin(a) * 0.32), new Vector3(Math.cos(a), 0.6, Math.sin(a)), NEEDLE_MID));
  }
  for (let k = 0; k < 6; k++) g.tri(tip, ring[k], ring[(k + 1) % 6]);
  return g.build(`pineCards${variant}`, scene);
}

/**
 * Builds the far-distance pine: the same tall, narrow silhouette as {@link buildPineCards} made of
 * solid drooping tiers (cheap, no alpha testing).
 * @param scene Target scene.
 * @param variant 0..3 shape variant.
 */
export function buildPine(scene: Scene, variant: number): Mesh {
  const rng = createRng(1000 + variant * 17);
  const g = new GeoBuilder();
  const H = pineHeight(variant);
  const R = 2.5 + rng() * 0.5;
  const crownBase = H * 0.21;
  cylinder(g, new Vector3(0, -0.4, 0), new Vector3(0, H * 0.9, 0), 0.3, 0.05, 6, BARK_DARK, BARK);
  const tiers = 9;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const baseY = crownBase + (H - crownBase) * t * 0.88;
    const height = (H - crownBase) * 0.2;
    const r = 0.5 + R * Math.pow(1 - t, 0.85);
    const segs = 12;
    const apex = g.vertex(new Vector3(0, baseY + height, 0), new Vector3(0, 1, 0), [0.11, 0.24, 0.17]);
    const under = g.vertex(new Vector3(0, baseY + height * 0.2, 0), new Vector3(0, -1, 0), NEEDLE_DARK);
    const ring: number[] = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2 + rng() * 0.2;
      const spike = s % 2 === 0 ? 1 : 0.75;
      const p = new Vector3(Math.cos(a) * r * spike, baseY - (s % 2 === 0 ? 0.35 : 0.15) * r, Math.sin(a) * r * spike);
      ring.push(g.vertex(p, new Vector3(Math.cos(a), 0.8, Math.sin(a)), mix(NEEDLE_MID, [0.16, 0.3, 0.2], t * 0.6)));
    }
    for (let s = 0; s < segs; s++) {
      const a = ring[s];
      const b = ring[(s + 1) % segs];
      g.tri(apex, a, b);
      g.tri(under, b, a);
    }
  }
  return g.build(`pine${variant}`, scene);
}

/**
 * Builds a stylised broadleaf tree: trunk, two branches and a fluffy canopy of lumpy blobs.
 * @param scene Target scene.
 * @param variant 0..3 shape variant.
 */
export function buildBroadleaf(scene: Scene, variant: number): Mesh {
  const rng = createRng(2000 + variant * 31);
  const g = new GeoBuilder();
  const H = 9 + rng() * 2.5;
  const top = new Vector3((rng() - 0.5) * 0.6, H * 0.62, (rng() - 0.5) * 0.6);
  cylinder(g, new Vector3(0, -0.4, 0), top, 0.42, 0.2, 9, BARK_DARK, BARK);
  for (let b = 0; b < 3; b++) {
    const a = rng() * Math.PI * 2;
    const from = new Vector3(0, H * (0.38 + rng() * 0.15), 0);
    const to = new Vector3(Math.cos(a) * 1.8, H * (0.62 + rng() * 0.1), Math.sin(a) * 1.8);
    cylinder(g, from, to, 0.16, 0.07, 6, BARK_DARK, BARK);
  }
  const center = new Vector3(0, H * 0.74, 0);
  const blobs = 7 + Math.floor(rng() * 3);
  const tint = 0.88 + rng() * 0.24;
  for (let i = 0; i < blobs; i++) {
    const a = rng() * Math.PI * 2;
    const ring = i === 0 ? 0 : 1.2 + rng() * 1.6;
    const cy = center.y + (i === 0 ? 1.2 : (rng() - 0.35) * 2.6);
    const c = new Vector3(Math.cos(a) * ring, cy, Math.sin(a) * ring);
    const r = i === 0 ? 2.8 : 1.6 + rng() * 1.3;
    const vd = CreateIcoSphereVertexData({ radius: 1, subdivisions: 2, flat: false });
    const seed = 300 + i * 7 + variant * 101;
    g.append(vd, (p) => {
      const bump = 1 + (valueNoise(p.x * 2.2 + p.y * 1.3 + seed, p.z * 2.2 - p.y * 0.9, seed) - 0.5) * 0.35;
      const wp = c.add(p.scale(r * bump));
      // Normals point away from the whole canopy for soft, fluffy shading.
      const n = wp.subtract(center).normalize().scale(0.65).add(p.scale(0.35));
      const lit = Math.min(1, Math.max(0, n.y * 0.5 + 0.5));
      const col = mix([0.1, 0.26, 0.05], [0.42, 0.66, 0.16], lit * 0.8 + (wp.y - center.y) / (H * 0.5));
      return { p: wp, n, c: shade(col, tint) };
    });
  }
  return g.build(`broadleaf${variant}`, scene);
}

/**
 * Builds a soft-grey, low-poly rock: a rough ball shaved by a few random planes. Normals are a blend
 * of flat and smooth, so facets read softly rather than as sharp crystal edges.
 * Variants 0 and 1 are rounded boulders; 2 and 3 are chunkier, flatter-topped slabs.
 * @param scene Target scene.
 * @param variant 0..3 shape variant.
 */
export function buildRock(scene: Scene, variant: number): Mesh {
  const rng = createRng(500 + variant * 13);
  const rounded = variant < 2;
  const vd = CreateIcoSphereVertexData({ radius: 1, subdivisions: 2, flat: true });
  // Chisel planes: a slightly tilted top, then a ring of side cuts. Rounded rocks get gentle cuts.
  const planes: Array<{ n: Vector3; d: number }> = [];
  planes.push({ n: new Vector3((rng() - 0.5) * 0.4, 1, (rng() - 0.5) * 0.4).normalize(), d: rounded ? 0.78 + rng() * 0.1 : 0.62 + rng() * 0.12 });
  const cuts = rounded ? 6 : 8 + (variant % 2);
  for (let i = 0; i < cuts; i++) {
    const a = (i / cuts) * Math.PI * 2 + rng() * 0.5;
    const up = (rng() - 0.35) * 1.0;
    planes.push({ n: new Vector3(Math.cos(a), up, Math.sin(a)).normalize(), d: rounded ? 0.74 + rng() * 0.14 : 0.5 + rng() * 0.22 });
  }
  const stretch = rounded
    ? new Vector3(1.1 + variant * 0.2, 0.78, 0.95)
    : new Vector3(1.2 + (variant % 2) * 0.25, 0.85, 0.95);
  const pos = vd.positions as number[];
  for (let i = 0; i < pos.length; i += 3) {
    let p = new Vector3(pos[i], pos[i + 1], pos[i + 2]);
    // Shared corners get the same jitter because it depends only on position.
    const k = 1 + (valueNoise(p.x * 2.1 + variant * 7, p.z * 2.1 + p.y * 1.7, 31 + variant) - 0.5) * 0.3;
    p = p.scale(k);
    for (const pl of planes) {
      const over = Vector3.Dot(p, pl.n) - pl.d;
      if (over > 0) p = p.subtract(pl.n.scale(over));
    }
    pos[i] = p.x * stretch.x;
    pos[i + 1] = Math.max(-0.45, p.y * stretch.y);
    pos[i + 2] = p.z * stretch.z;
  }
  const flat: number[] = [];
  VertexData.ComputeNormals(pos, vd.indices, flat);
  // Smooth normals: average the flat normals of every vertex sharing a position.
  const key = (i: number) => `${pos[i].toFixed(4)},${pos[i + 1].toFixed(4)},${pos[i + 2].toFixed(4)}`;
  const sum = new Map<string, Vector3>();
  for (let i = 0; i < pos.length; i += 3) {
    const k = key(i);
    const acc = sum.get(k) ?? new Vector3();
    sum.set(k, acc.addInPlace(new Vector3(flat[i], flat[i + 1], flat[i + 2])));
  }
  const soft = rounded ? 0.75 : 0.5;
  const normals: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const sm = sum.get(key(i))!.normalizeToNew();
    const n = new Vector3(flat[i], flat[i + 1], flat[i + 2]).scale(1 - soft).addInPlace(sm.scale(soft)).normalize();
    normals.push(n.x, n.y, n.z);
  }
  vd.normals = normals;
  const g = new GeoBuilder();
  const faceTint = createRng(900 + variant);
  let tint = 1;
  let n = 0;
  g.append(vd, (p, nor) => {
    // Every 3 vertices form one face, which gets one small brightness jitter.
    if (n++ % 3 === 0) tint = 0.95 + faceTint() * 0.1;
    const top = Math.max(0, nor.y);
    const under = Math.max(0, -nor.y);
    const c = mix(mix([0.5, 0.51, 0.52], [0.72, 0.73, 0.72], top * top), [0.4, 0.41, 0.43], under);
    return { p, n: nor, c: shade(c, tint) };
  });
  return g.build(`rock${variant}`, scene);
}

/**
 * Builds a low, rounded bush from a few leafy blobs.
 * @param scene Target scene.
 * @param variant 0..3 shape variant.
 */
export function buildBush(scene: Scene, variant: number): Mesh {
  const rng = createRng(3000 + variant * 7);
  const g = new GeoBuilder();
  const center = new Vector3(0, 0.55, 0);
  for (let i = 0; i < 4; i++) {
    const a = rng() * Math.PI * 2;
    const c = new Vector3(Math.cos(a) * 0.45, 0.45 + rng() * 0.35, Math.sin(a) * 0.45);
    const r = 0.55 + rng() * 0.35;
    const vd = CreateIcoSphereVertexData({ radius: 1, subdivisions: 2, flat: false });
    const seed = 700 + i + variant * 11;
    g.append(vd, (p) => {
      const bump = 1 + (valueNoise(p.x * 3 + seed, p.z * 3 + p.y * 2, seed) - 0.5) * 0.4;
      const wp = c.add(p.scale(r * bump));
      const n = wp.subtract(center).normalize().scale(0.7).add(p.scale(0.3));
      const lit = Math.min(1, Math.max(0, n.y * 0.5 + 0.5));
      return { p: wp, n, c: mix([0.09, 0.24, 0.06], [0.36, 0.6, 0.15], lit) };
    });
  }
  return g.build(`bush${variant}`, scene);
}

/**
 * Builds a small five-petal flower on a short stem.
 * @param scene Target scene.
 * @param variant 0 = white daisy, 1 = yellow buttercup.
 */
export function buildFlower(scene: Scene, variant: number): Mesh {
  const g = new GeoBuilder();
  const petal: RGB = variant === 0 ? [0.95, 0.95, 0.9] : [1.0, 0.85, 0.2];
  const h = 0.3;
  const up = new Vector3(0, 1, 0);
  const stemA = g.vertex(new Vector3(-0.008, 0, 0), up, [0.2, 0.4, 0.1]);
  const stemB = g.vertex(new Vector3(0.008, 0, 0), up, [0.2, 0.4, 0.1]);
  const stemC = g.vertex(new Vector3(0, h, 0), up, [0.3, 0.55, 0.15]);
  g.tri(stemA, stemC, stemB);
  const center = g.vertex(new Vector3(0, h + 0.01, 0), up, [1.0, 0.75, 0.15]);
  const ring: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.06 : 0.025;
    ring.push(g.vertex(new Vector3(Math.cos(a) * r, h + (i % 2 === 0 ? -0.006 : 0.004), Math.sin(a) * r), up, petal));
  }
  for (let i = 0; i < 10; i++) g.tri(center, ring[(i + 1) % 10], ring[i]);
  return g.build(`flower${variant}`, scene);
}

/**
 * Builds a clump of fine, curved grass blades. Local height 0..`bladeHeight` drives the wind bend.
 * Each blade is three triangles: thin and cheap so many can be drawn.
 * @param scene Target scene.
 * @param blades Blades per clump.
 * @param bladeHeight Typical blade height in metres.
 */
export function buildGrassClump(scene: Scene, blades: number, bladeHeight: number): Mesh {
  const rng = createRng(4242);
  const g = new GeoBuilder();
  const levels = [0, 0.55, 1];
  const widths = [1, 0.6, 0];
  const colors: RGB[] = [
    [0.13, 0.28, 0.05],
    [0.42, 0.64, 0.13],
    [0.8, 0.94, 0.34],
  ];
  for (let b = 0; b < blades; b++) {
    const a = rng() * Math.PI * 2;
    const off = Math.sqrt(rng()) * 0.26;
    const root = new Vector3(Math.cos(a) * off, 0, Math.sin(a) * off);
    const h = bladeHeight * (0.6 + rng() * 0.7);
    const w = 0.011 + rng() * 0.01;
    const face = rng() * Math.PI;
    const across = new Vector3(Math.cos(face), 0, Math.sin(face));
    const leanDir = new Vector3(-across.z, 0, across.x).scale(rng() < 0.5 ? -1 : 1);
    const lean = (0.12 + rng() * 0.35) * h;
    const n = new Vector3(0, 1, 0).scale(0.9).add(leanDir.scale(-0.1));
    const tint = 0.9 + rng() * 0.2;
    const row: number[][] = [];
    for (let l = 0; l < levels.length; l++) {
      const t = levels[l];
      const center = root.add(leanDir.scale(lean * t * t)).add(new Vector3(0, h * t, 0));
      const c = shade(colors[l], tint);
      if (widths[l] === 0) {
        row.push([g.vertex(center, n, c)]);
      } else {
        const half = across.scale((w * widths[l]) / 2);
        row.push([g.vertex(center.subtract(half), n, c), g.vertex(center.add(half), n, c)]);
      }
    }
    const [a0, a1] = row[0];
    const [b0, b1] = row[1];
    g.tri(a0, b0, a1);
    g.tri(a1, b0, b1);
    g.tri(b0, row[2][0], b1);
  }
  return g.build('grassClump', scene);
}
