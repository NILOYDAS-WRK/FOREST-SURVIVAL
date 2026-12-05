/**
 * Deterministic forest terrain: rolling hills, a flat camp clearing, a pond basin, and a rim of
 * higher hills at the edge of the map. Shared by server and client.
 */
import { fbm, smoothstep } from './rng';

/** Shape of `src/shared/tuning/forest.json`. Every gameplay/visual number lives there, not in code. */
export interface ForestTuning {
  seed: number;
  terrain: {
    size: number;
    subdivisions: number;
    hillHeight: number;
    hillScale: number;
    detailHeight: number;
    detailScale: number;
    rimStart: number;
    rimSlope: number;
  };
  clearing: { x: number; z: number; radius: number; edgeNoise: number; baseHeight: number };
  pond: { x: number; z: number; radius: number; depth: number; waterDrop: number };
  trees: {
    /** Jittered grid spacing in metres; at most one tree per cell. */
    cellSize: number;
    /** Chance a cell gets a tree in dense forest. */
    denseChance: number;
    /** Chance a cell gets a tree in normal forest (comfortable gaps, sky visible). */
    normalChance: number;
    /** Chance a cell gets a lone tree in a meadow. */
    meadowChance: number;
    /** Largest random lean from upright, in degrees. */
    maxTiltDeg: number;
    /** Fraction of trees that are broadleaf (the rest are pines). */
    broadleafShare: number;
    minScale: number;
    maxScale: number;
  };
  /**
   * Forest zones from one low-frequency noise field: lowest values are open meadow, highest are
   * dense forest, the rest normal forest. Shares are fractions of the map; thresholds are
   * calibrated from the noise so the shares hold for any seed.
   */
  zones: {
    scale: number;
    meadowShare: number;
    denseShare: number;
    /** Half-width of the blend between zones, in noise units. */
    blend: number;
    /** Pond-radius multiple that is always kept open around the pond. */
    pondOpen: number;
  };
  /** Small bare dirt patches in the grass. */
  dirt: { scale: number; threshold: number; nearRocks: number };
  rocks: {
    cellSize: number;
    density: number;
    /** Clusters of one big boulder with smaller rocks around it, mostly in meadows. */
    clusters: { cellSize: number; chance: number; bigMin: number; bigMax: number; satellitesMin: number; satellitesMax: number };
    /** Grid spacing in metres for the boulders piled on each outcrop. */
    outcropCellSize: number;
    /** Rocky mounds with clustered boulders on their slopes. */
    outcrops: Array<{ x: number; z: number; radius: number; height: number }>;
  };
  bushes: { cellSize: number; density: number };
  /** A river from the map edge down into the pond. */
  river: {
    /** Control points from source to mouth; the course is a smooth curve through them. */
    points: Array<[number, number]>;
    /** Half the channel width at the waterline, in metres. */
    halfWidth: number;
    /** Depth of the channel centre below the water surface. */
    depth: number;
    /** Width of the sloping bank on each side. */
    bank: number;
    /** How far below the ground the water surface sits at the source. */
    levelDrop: number;
    /** Extra open meadow kept beyond the banks. */
    openMargin: number;
    /** Flow speed of the surface ripples, in metres per second (client). */
    flowSpeed: number;
  };
  flowers: { cellSize: number; density: number; radius: number };
  grass: {
    chunkSize: number;
    clumpsPerSqm: number;
    viewRadius: number;
    fullDensityRadius: number;
    bladesPerClump: number;
    bladeHeight: number;
    forestDensity: number;
  };
  wind: {
    strength: number;
    frequency: number;
    gustScale: number;
    gustSpeed: number;
    directionX: number;
    directionZ: number;
  };
  player: {
    eyeHeight: number;
    walkSpeed: number;
    sprintSpeed: number;
    jumpVelocity: number;
    gravity: number;
    radius: number;
    spawnX: number;
    spawnZ: number;
    spawnYawDeg: number;
  };
}

/** One sample of the river centreline. */
export interface RiverPoint {
  x: number;
  z: number;
  /** Distance along the river from its source, in metres. */
  s: number;
  /** Water surface height. */
  level: number;
}

/** Result of {@link Terrain.riverAt}. */
export interface RiverSample {
  distance: number;
  level: number;
  s: number;
  /** Unit downstream direction. */
  dirX: number;
  dirZ: number;
}

/** Height and region queries for one generated forest. */
export class Terrain {
  /** World-space Y of the pond surface. */
  readonly waterLevel: number;
  /** River centreline from source to mouth, sampled every ~2 m, with its water surface height. */
  readonly riverPath: RiverPoint[] = [];
  private riverGrid = new Map<string, number[]>();
  private static readonly RIVER_CELL = 16;

  /** @param tuning Forest tuning values (usually `forest.json`). */
  constructor(readonly tuning: ForestTuning) {
    this.waterLevel = tuning.clearing.baseHeight - tuning.pond.waterDrop;
    this.buildRiver();
  }

  /** Samples the river curve, sets a water level that only ever falls downstream, and indexes it. */
  private buildRiver(): void {
    const r = this.tuning.river;
    const pts = r.points;
    const step = 2;
    let s = 0;
    let level = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const cr = (a: number, b: number, c: number, d: number) =>
          0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
        const x = cr(p0[0], p1[0], p2[0], p3[0]);
        const z = cr(p0[1], p1[1], p2[1], p3[1]);
        const prev = this.riverPath[this.riverPath.length - 1];
        if (prev) s += Math.hypot(x - prev.x, z - prev.z);
        level = Math.max(this.waterLevel, Math.min(level, this.landHeight(x, z) - r.levelDrop));
        this.riverPath.push({ x, z, s, level });
      }
    }
    const last = pts[pts.length - 1];
    const prev = this.riverPath[this.riverPath.length - 1];
    this.riverPath.push({ x: last[0], z: last[1], s: s + Math.hypot(last[0] - prev.x, last[1] - prev.z), level: this.waterLevel });
    // Index each segment in every grid cell its zone of influence touches.
    const reach = r.halfWidth + r.bank + r.openMargin + 2;
    const C = Terrain.RIVER_CELL;
    for (let i = 0; i < this.riverPath.length - 1; i++) {
      const a = this.riverPath[i];
      const b = this.riverPath[i + 1];
      for (let cx = Math.floor((Math.min(a.x, b.x) - reach) / C); cx <= Math.floor((Math.max(a.x, b.x) + reach) / C); cx++) {
        for (let cz = Math.floor((Math.min(a.z, b.z) - reach) / C); cz <= Math.floor((Math.max(a.z, b.z) + reach) / C); cz++) {
          const key = `${cx}:${cz}`;
          let list = this.riverGrid.get(key);
          if (!list) this.riverGrid.set(key, (list = []));
          list.push(i);
        }
      }
    }
  }

  /**
   * Nearest point on the river: distance from the centreline, water surface height there, distance
   * along the river, and the downstream direction. Distance is Infinity far from the river.
   * @param x World x.
   * @param z World z.
   */
  riverAt(x: number, z: number): RiverSample {
    const C = Terrain.RIVER_CELL;
    const segs = this.riverGrid.get(`${Math.floor(x / C)}:${Math.floor(z / C)}`);
    const best: RiverSample = { distance: Infinity, level: this.waterLevel, s: 0, dirX: 0, dirZ: 1 };
    if (!segs) return best;
    for (const i of segs) {
      const a = this.riverPath[i];
      const b = this.riverPath[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
      const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
      if (d < best.distance) {
        const len = Math.sqrt(len2);
        best.distance = d;
        best.level = a.level + (b.level - a.level) * t;
        best.s = a.s + (b.s - a.s) * t;
        best.dirX = dx / len;
        best.dirZ = dz / len;
      }
    }
    return best;
  }

  /**
   * Height of the open water surface that applies here: the river near its channel, else the pond level.
   * @param x World x.
   * @param z World z.
   */
  waterSurfaceAt(x: number, z: number): number {
    const r = this.riverAt(x, z);
    return r.distance < this.tuning.river.halfWidth + this.tuning.river.bank ? Math.max(this.waterLevel, r.level) : this.waterLevel;
  }

  /**
   * Water depth in metres (0 on dry land).
   * @param x World x.
   * @param z World z.
   */
  waterDepth(x: number, z: number): number {
    return Math.max(0, this.waterSurfaceAt(x, z) - this.heightAt(x, z));
  }

  /**
   * Height of the terrain as rendered: the triangle grid (`terrain.subdivisions` cells, each split
   * along its b–c diagonal) interpolated flat across each triangle. Use this, not {@link heightAt},
   * wherever something must line up with the visible ground, such as the waterline foam.
   * @param x World x.
   * @param z World z.
   */
  gridHeightAt(x: number, z: number): number {
    const T = this.tuning.terrain;
    const step = T.size / T.subdivisions;
    const half = T.size / 2;
    const gx = (x + half) / step;
    const gz = (z + half) / step;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const u = gx - i;
    const v = gz - j;
    const x0 = -half + i * step;
    const z0 = -half + j * step;
    const hb = this.heightAt(x0 + step, z0);
    const hc = this.heightAt(x0, z0 + step);
    if (u + v <= 1) {
      const ha = this.heightAt(x0, z0);
      return ha + (hb - ha) * u + (hc - ha) * v;
    }
    const hd = this.heightAt(x0 + step, z0 + step);
    return hd + (hc - hd) * (1 - u) + (hb - hd) * (1 - v);
  }

  /**
   * 0 outside the camp clearing, 1 in its middle, with a noisy, natural edge.
   * @param x World x.
   * @param z World z.
   */
  clearingFactor(x: number, z: number): number {
    const c = this.tuning.clearing;
    const d = Math.hypot(x - c.x, z - c.z);
    const wobble = (fbm(x * 0.05, z * 0.05, this.tuning.seed + 77, 3) - 0.5) * 2 * c.edgeNoise;
    return 1 - smoothstep(c.radius * 0.65, c.radius + wobble, d);
  }

  /**
   * Distance from the pond centre divided by the pond radius (1 = the shoreline).
   * @param x World x.
   * @param z World z.
   */
  pondDistance(x: number, z: number): number {
    const p = this.tuning.pond;
    const angle = Math.atan2(z - p.z, x - p.x);
    // Slightly irregular shoreline so the pond is not a perfect circle.
    const shape = 1 + 0.12 * Math.sin(angle * 3 + 1.3) + 0.07 * Math.sin(angle * 5 - 0.4);
    return Math.hypot(x - p.x, z - p.z) / (p.radius * shape);
  }

  /**
   * Terrain height at a world position.
   * @param x World x.
   * @param z World z.
   */
  heightAt(x: number, z: number): number {
    let h = this.landHeight(x, z);

    // Carve the pond basin with a soft shore.
    const pd = this.pondDistance(x, z);
    if (pd < 2.2) {
      const p = this.tuning.pond;
      const basin = pd < 1 ? this.waterLevel - p.depth * (1 - pd * pd) : this.waterLevel + (pd - 1) * 1.6;
      const w = 1 - smoothstep(1.0, 2.2, pd);
      h = h + (basin - h) * w;
    }

    // Carve the river channel and its sloping banks (after the pond, so it cuts through the shore).
    const rv = this.tuning.river;
    const r = this.riverAt(x, z);
    if (r.distance < rv.halfWidth) {
      const k = r.distance / rv.halfWidth;
      h = Math.min(h, r.level - rv.depth * (1 - k * k));
    } else if (r.distance < rv.halfWidth + rv.bank) {
      const target = r.level + (r.distance - rv.halfWidth) * 0.25;
      const blend = smoothstep(rv.halfWidth, rv.halfWidth + rv.bank, r.distance);
      h = Math.min(h, target + (h - target) * blend);
    }
    return h;
  }

  /** Ground height before the pond and river are carved. */
  private landHeight(x: number, z: number): number {
    const t = this.tuning.terrain;
    const seed = this.tuning.seed;
    let h =
      fbm(x * t.hillScale, z * t.hillScale, seed, 4) * t.hillHeight +
      (fbm(x * t.detailScale, z * t.detailScale, seed + 31, 2) - 0.5) * t.detailHeight;

    // Higher hills toward the map edge give a wooded horizon.
    const r = Math.hypot(x, z);
    h += Math.max(0, r - t.rimStart) * t.rimSlope * (0.6 + 0.8 * fbm(x * 0.02, z * 0.02, seed + 5, 2));

    // Flatten the camp clearing toward a gentle base height.
    const cf = this.clearingFactor(x, z);
    const flat = this.tuning.clearing.baseHeight + (fbm(x * 0.04, z * 0.04, seed + 9, 2) - 0.5) * 0.8;
    h = h + (flat - h) * cf * 0.9;

    // Rocky mounds that the boulder outcrops sit on.
    for (const o of this.tuning.rocks.outcrops) {
      const od = Math.hypot(x - o.x, z - o.z) / o.radius;
      if (od < 1.6) h += o.height * (1 - smoothstep(0, 1.5, od));
    }
    return h;
  }

  /**
   * 1 at the centre of a rocky outcrop, falling to 0 at its edge.
   * @param x World x.
   * @param z World z.
   */
  outcropFactor(x: number, z: number): number {
    let f = 0;
    for (const o of this.tuning.rocks.outcrops) {
      f = Math.max(f, 1 - smoothstep(0, 1, Math.hypot(x - o.x, z - o.z) / o.radius));
    }
    return f;
  }

  private zoneThresholds?: { meadow: number; dense: number };

  /** Raw zone noise in [0, 1]: low = meadow, high = dense forest. */
  private zoneNoise(x: number, z: number): number {
    const k = this.tuning.zones.scale;
    return fbm(x * k, z * k, this.tuning.seed + 91, 3);
  }

  /** Noise values that split the map into the configured zone shares (computed once). */
  private thresholds(): { meadow: number; dense: number } {
    if (this.zoneThresholds) return this.zoneThresholds;
    const half = this.tuning.terrain.size / 2;
    const values: number[] = [];
    for (let x = -half; x < half; x += 5) {
      for (let z = -half; z < half; z += 5) values.push(this.zoneNoise(x, z));
    }
    values.sort((a, b) => a - b);
    const q = (f: number) => values[Math.min(values.length - 1, Math.floor(f * values.length))];
    const zn = this.tuning.zones;
    this.zoneThresholds = { meadow: q(zn.meadowShare), dense: q(1 - zn.denseShare) };
    return this.zoneThresholds;
  }

  /**
   * 0 in forest, 1 in an open meadow. The camp clearing and the pond surroundings are always meadow.
   * @param x World x.
   * @param z World z.
   */
  meadowFactor(x: number, z: number): number {
    const zn = this.tuning.zones;
    const t = this.thresholds();
    const natural = 1 - smoothstep(t.meadow - zn.blend, t.meadow + zn.blend, this.zoneNoise(x, z));
    const pond = 1 - smoothstep(zn.pondOpen, zn.pondOpen + 0.6, this.pondDistance(x, z));
    const rv = this.tuning.river;
    const inner = rv.halfWidth + rv.bank * 0.5;
    const river = 1 - smoothstep(inner, inner + rv.bank + rv.openMargin, this.riverAt(x, z).distance);
    return Math.max(this.clearingFactor(x, z), pond, river, natural);
  }

  /**
   * 0 in normal forest or meadow, 1 deep inside a dense forest patch.
   * @param x World x.
   * @param z World z.
   */
  denseFactor(x: number, z: number): number {
    const zn = this.tuning.zones;
    const t = this.thresholds();
    return smoothstep(t.dense - zn.blend, t.dense + zn.blend, this.zoneNoise(x, z)) * (1 - this.meadowFactor(x, z));
  }

  /**
   * Which zone a position is mostly in.
   * @param x World x.
   * @param z World z.
   */
  zoneAt(x: number, z: number): 'dense' | 'normal' | 'meadow' {
    if (this.meadowFactor(x, z) >= 0.5) return 'meadow';
    return this.denseFactor(x, z) >= 0.5 ? 'dense' : 'normal';
  }

  /**
   * Chance in [0, 1] that a tree cell here holds a tree; blends smoothly across zone edges.
   * @param x World x.
   * @param z World z.
   */
  treeChance(x: number, z: number): number {
    const tr = this.tuning.trees;
    const m = this.meadowFactor(x, z);
    const d = this.denseFactor(x, z);
    const forest = tr.normalChance + (tr.denseChance - tr.normalChance) * d;
    return forest * (1 - m) + tr.meadowChance * m;
  }

  /**
   * 0 on grass, 1 on a bare dirt patch. Patches are small and more common next to rocks.
   * @param x World x.
   * @param z World z.
   */
  dirtFactor(x: number, z: number): number {
    const d = this.tuning.dirt;
    const n = fbm(x * d.scale, z * d.scale, this.tuning.seed + 57, 3);
    const o = this.outcropFactor(x, z);
    const ring = o > 0.05 && o < 0.7 ? d.nearRocks : 0;
    return smoothstep(d.threshold - ring, d.threshold - ring + 0.04, n);
  }

  /**
   * True when the position is under the pond or river surface.
   * @param x World x.
   * @param z World z.
   */
  isWater(x: number, z: number): boolean {
    return this.heightAt(x, z) < this.waterSurfaceAt(x, z);
  }

  /**
   * Approximate slope (rise over run) at a position, used to keep grass and trees off cliffs.
   * @param x World x.
   * @param z World z.
   */
  slopeAt(x: number, z: number): number {
    const e = 0.75;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  /**
   * Relative grass coverage in [0, 1]: full in the clearing, thinner under trees, none in water.
   * @param x World x.
   * @param z World z.
   */
  grassDensity(x: number, z: number): number {
    const h = this.heightAt(x, z);
    const surface = this.waterSurfaceAt(x, z);
    if (h < surface + 0.12) return 0;
    const g = this.tuning.grass;
    const cf = this.clearingFactor(x, z);
    const patch = smoothstep(0.25, 0.6, fbm(x * 0.07, z * 0.07, this.tuning.seed + 13, 3));
    const open = Math.max(cf, this.meadowFactor(x, z));
    // Dense forest floor is mossier, with less grass.
    const dense = this.denseFactor(x, z);
    const cover = open + (1 - open) * g.forestDensity * (0.5 + 0.5 * patch) * (1 - 0.45 * dense);
    const shore = smoothstep(surface + 0.12, surface + 0.5, h);
    return cover * shore * (1 - this.dirtFactor(x, z)) * (1 - smoothstep(1.1, 1.6, this.slopeAt(x, z)));
  }
}
