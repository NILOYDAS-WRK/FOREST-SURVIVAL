/**
 * Deterministic placement of trees, rocks, bushes and flowers. Server and clients compute the same
 * list, so later phases can refer to "tree #812" without sending positions over the network.
 */
import { createRng, fbm, hash2, smoothstep } from './rng';
import type { Terrain } from './terrain';

/** Kinds of props the scatter step places. */
export type PropKind = 'pine' | 'broadleaf' | 'rock' | 'bush' | 'flower';

/** One placed prop. `variant` picks between several mesh shapes of the same kind. */
export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  /** Uniform scale multiplier. */
  scale: number;
  /** Rotation about Y in radians. */
  yaw: number;
  /** Mesh variant index, 0..3. */
  variant: number;
  /** Small lean from upright, in radians, about the X and Z axes (trees only). */
  tiltX?: number;
  tiltZ?: number;
}

/** Every prop in the forest, grouped by kind. */
export interface ForestLayout {
  trees: Prop[];
  rocks: Prop[];
  bushes: Prop[];
  flowers: Prop[];
}

/**
 * Visits one jittered point per grid cell over the whole map.
 * @param terrain Terrain to sample.
 * @param cell Cell size in metres.
 * @param salt Per-layer seed offset so layers don't line up.
 * @param visit Called with the point and three stable random numbers.
 */
function forEachCell(
  terrain: Terrain,
  cell: number,
  salt: number,
  visit: (x: number, z: number, r1: number, r2: number, r3: number) => void,
): void {
  const half = terrain.tuning.terrain.size / 2 - 4;
  const n = Math.floor((half * 2) / cell);
  const seed = terrain.tuning.seed + salt;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const jx = hash2(i, j, seed);
      const jz = hash2(i, j, seed + 1);
      const x = -half + (i + 0.1 + jx * 0.8) * cell;
      const z = -half + (j + 0.1 + jz * 0.8) * cell;
      visit(x, z, hash2(i, j, seed + 2), hash2(i, j, seed + 3), hash2(i, j, seed + 4));
    }
  }
}

/**
 * Builds the full prop layout for a terrain.
 * @param terrain The generated terrain.
 */
export function scatterForest(terrain: Terrain): ForestLayout {
  const T = terrain.tuning;
  const layout: ForestLayout = { trees: [], rocks: [], bushes: [], flowers: [] };
  const wl = terrain.waterLevel;

  // Trees: dense patches, normal forest with walkable gaps, and a few lone trees in meadows.
  // Never in the camp clearing, the pond, or the core of a rock outcrop.
  forEachCell(terrain, T.trees.cellSize, 101, (x, z, r1, r2, r3) => {
    const cf = terrain.clearingFactor(x, z);
    const pd = terrain.pondDistance(x, z);
    if (cf > 0.02 || pd < 1.35) return;
    if (terrain.outcropFactor(x, z) > 0.35) return;
    if (r1 > terrain.treeChance(x, z)) return;
    if (terrain.riverAt(x, z).distance < T.river.halfWidth + 2.5) return;
    const y = terrain.heightAt(x, z);
    if (y < terrain.waterSurfaceAt(x, z) + 0.3 || terrain.slopeAt(x, z) > 1.1) return;
    const kind = hash2(Math.floor(x * 7), Math.floor(z * 7), T.seed + 8) < T.trees.broadleafShare ? 'broadleaf' : 'pine';
    // Height varies a lot (young and old trees); squared so tall trees are rarer.
    const scale = T.trees.minScale + (T.trees.maxScale - T.trees.minScale) * r3 * r3;
    // Mostly upright: a small random lean in a random direction.
    const lean = ((T.trees.maxTiltDeg * Math.PI) / 180) * Math.sqrt(hash2(Math.floor(x * 13), Math.floor(z * 13), T.seed + 21));
    const leanDir = hash2(Math.floor(x * 11), Math.floor(z * 17), T.seed + 22) * Math.PI * 2;
    layout.trees.push({
      kind, x, y, z, scale, yaw: r2 * Math.PI * 2, variant: Math.floor(r3 * 7919) % 4,
      tiltX: Math.cos(leanDir) * lean, tiltZ: Math.sin(leanDir) * lean,
    });
  });

  // Rock outcrops: boulders piled on the slopes of each rocky mound.
  T.rocks.outcrops.forEach((o, k) => {
    forEachCell(terrain, T.rocks.outcropCellSize, 210 + k, (x, z, r1, r2, r3) => {
      const od = Math.hypot(x - o.x, z - o.z) / o.radius;
      if (od > 1.35 || r1 > 0.95 - od * 0.45) return;
      if (terrain.pondDistance(x, z) < 1.1 || terrain.riverAt(x, z).distance < T.river.halfWidth + 1.5) return;
      const big = (1.2 + r3 * 2.2) * (1.2 - od * 0.45);
      // Seat the rock on the lowest ground under its footprint, so on a steep slope the downhill
      // side touches the grass and the uphill side is buried in the hill, like stacked slabs.
      const f = big * 0.9;
      const h0 = terrain.heightAt(x, z);
      const low = Math.min(h0, terrain.heightAt(x + f, z), terrain.heightAt(x - f, z), terrain.heightAt(x, z + f), terrain.heightAt(x, z - f));
      const y = (h0 + low) * 0.5;
      layout.rocks.push({ kind: 'rock', x, y: y - big * 0.12, z, scale: big, yaw: r2 * Math.PI * 2, variant: Math.floor(r2 * 4999) % 4 });
    });
  });
  // Seat a rock on the lowest ground under it, so it never floats on a slope.
  const seat = (x: number, z: number, size: number) => {
    const f = size * 0.8;
    const h0 = terrain.heightAt(x, z);
    const low = Math.min(h0, terrain.heightAt(x + f, z), terrain.heightAt(x - f, z), terrain.heightAt(x, z + f), terrain.heightAt(x, z - f));
    return (h0 + low) * 0.5 - size * 0.15;
  };
  const rockOk = (x: number, z: number) =>
    terrain.outcropFactor(x, z) === 0 &&
    terrain.pondDistance(x, z) > 1.2 &&
    terrain.clearingFactor(x, z) < 0.5 &&
    terrain.riverAt(x, z).distance > T.river.halfWidth + 1.5;

  // Rock clusters in meadows and forest edges: one big rounded boulder, medium rocks and pebbles around it.
  const C = T.rocks.clusters;
  forEachCell(terrain, C.cellSize, 204, (x, z, r1, r2, r3) => {
    const open = terrain.meadowFactor(x, z);
    if (r1 > C.chance * (0.35 + 0.65 * open) || !rockOk(x, z)) return;
    const rng = createRng(Math.floor(r2 * 1e9));
    const big = C.bigMin + (C.bigMax - C.bigMin) * r3;
    layout.rocks.push({ kind: 'rock', x, y: seat(x, z, big), z, scale: big, yaw: rng() * Math.PI * 2, variant: Math.floor(rng() * 4) });
    const satellites = C.satellitesMin + Math.floor(rng() * (C.satellitesMax - C.satellitesMin + 1));
    for (let i = 0; i < satellites; i++) {
      const a = rng() * Math.PI * 2;
      const small = i % 2 === 1;
      const s = small ? 0.25 + rng() * 0.3 : 0.6 + rng() * 0.9;
      const d = big * (0.55 + rng() * 0.5) + s * 0.6;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (!rockOk(px, pz)) continue;
      layout.rocks.push({ kind: 'rock', x: px, y: seat(px, pz, s), z: pz, scale: s, yaw: rng() * Math.PI * 2, variant: Math.floor(rng() * 4) });
    }
  });
  // Single boulders scattered through meadows and groves.
  forEachCell(terrain, T.rocks.cellSize, 202, (x, z, r1, r2, r3) => {
    if (r1 > T.rocks.density || !rockOk(x, z)) return;
    const big = 0.7 + r3 * 1.0;
    layout.rocks.push({ kind: 'rock', x, y: seat(x, z, big), z, scale: big, yaw: r2 * Math.PI * 2, variant: Math.floor(r2 * 4999) % 4 });
  });
  // Small stones dotted through the open grass.
  forEachCell(terrain, 6, 203, (x, z, r1, r2, r3) => {
    if (terrain.meadowFactor(x, z) < 0.5 || r1 > 0.08 || terrain.pondDistance(x, z) < 1.1) return;
    if (terrain.riverAt(x, z).distance < T.river.halfWidth + 1.5) return;
    const y = terrain.heightAt(x, z);
    const s = 0.3 + r3 * 0.5;
    layout.rocks.push({ kind: 'rock', x, y: y - s * 0.3, z, scale: s, yaw: r2 * 6.28, variant: Math.floor(r3 * 997) % 4 });
  });

  // Bushes: along the forest edge and the pond shore.
  forEachCell(terrain, T.bushes.cellSize, 303, (x, z, r1, r2, r3) => {
    const cf = terrain.clearingFactor(x, z);
    const pd = terrain.pondDistance(x, z);
    const edgeBand = cf > 0.05 && cf < 0.6 ? 1 : 0.35;
    const shoreBand = pd > 1.15 && pd < 1.8 ? 1.2 : 0;
    if (pd < 1.1 || r1 > T.bushes.density * Math.max(edgeBand, shoreBand)) return;
    const y = terrain.heightAt(x, z);
    if (y < terrain.waterSurfaceAt(x, z) + 0.2 || terrain.riverAt(x, z).distance < T.river.halfWidth + 1.5) return;
    layout.bushes.push({ kind: 'bush', x, y, z, scale: 0.7 + r3 * 0.8, yaw: r2 * 6.28, variant: Math.floor(r2 * 313) % 4 });
  });

  // Flowers: small white and yellow flowers through the open grass.
  forEachCell(terrain, T.flowers.cellSize, 404, (x, z, r1, r2, r3) => {
    if (Math.hypot(x - T.clearing.x, z - T.clearing.z) > T.flowers.radius) return;
    const patch = fbm(x * 0.09, z * 0.09, T.seed + 44, 2);
    if (r1 > T.flowers.density * smoothstep(0.45, 0.7, patch) * 2) return;
    if (terrain.grassDensity(x, z) < 0.5) return;
    const y = terrain.heightAt(x, z);
    layout.flowers.push({ kind: 'flower', x, y, z, scale: 0.8 + r3 * 0.5, yaw: r2 * 6.28, variant: r3 < 0.6 ? 0 : 1 });
  });

  return layout;
}
