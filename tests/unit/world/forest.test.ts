import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, generateForest, createRng, Terrain } from '../../../src/shared/world';

describe('world generation', () => {
  it('is deterministic: the same seed builds the same forest', () => {
    const a = generateForest(DEFAULT_TUNING);
    const b = generateForest(DEFAULT_TUNING);
    expect(a.layout.trees.length).toBe(b.layout.trees.length);
    expect(a.layout.trees.slice(0, 20)).toEqual(b.layout.trees.slice(0, 20));
    expect(a.terrain.heightAt(12.3, -45.6)).toBe(b.terrain.heightAt(12.3, -45.6));
  });

  it('a different seed builds a different forest', () => {
    const a = generateForest(DEFAULT_TUNING);
    const b = generateForest({ ...DEFAULT_TUNING, seed: DEFAULT_TUNING.seed + 1 });
    expect(a.layout.trees.slice(0, 5)).not.toEqual(b.layout.trees.slice(0, 5));
  });

  it('keeps the camp clearing free of trees', () => {
    const { layout } = generateForest(DEFAULT_TUNING);
    const c = DEFAULT_TUNING.clearing;
    const inside = layout.trees.filter((t) => Math.hypot(t.x - c.x, t.z - c.z) < c.radius * 0.6);
    expect(inside).toHaveLength(0);
  });

  it('never places trees or bushes in the pond', () => {
    const { terrain, layout } = generateForest(DEFAULT_TUNING);
    for (const p of [...layout.trees, ...layout.bushes]) {
      expect(terrain.isWater(p.x, p.z)).toBe(false);
    }
  });

  it('carves the pond centre below the water level and keeps the clearing above it', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const p = DEFAULT_TUNING.pond;
    const c = DEFAULT_TUNING.clearing;
    expect(t.heightAt(p.x, p.z)).toBeLessThan(t.waterLevel - 1);
    expect(t.heightAt(c.x, c.z)).toBeGreaterThan(t.waterLevel);
  });

  it('has no grass in the water and full grass in the clearing', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const p = DEFAULT_TUNING.pond;
    const c = DEFAULT_TUNING.clearing;
    expect(t.grassDensity(p.x, p.z)).toBe(0);
    expect(t.grassDensity(c.x, c.z)).toBeGreaterThan(0.8);
  });

  it('spawns the player on dry land', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const s = DEFAULT_TUNING.player;
    expect(t.isWater(s.spawnX, s.spawnZ)).toBe(false);
  });

  it('makes the forest almost entirely pines', () => {
    const { layout } = generateForest(DEFAULT_TUNING);
    const pines = layout.trees.filter((t) => t.kind === 'pine').length;
    expect(pines / layout.trees.length).toBeGreaterThan(0.9);
    expect(layout.trees.length).toBeLessThan(7000);
  });

  it('splits the map into dense forest, normal forest and open meadow in the target shares', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const half = DEFAULT_TUNING.terrain.size / 2;
    const count = { dense: 0, normal: 0, meadow: 0 };
    let samples = 0;
    for (let x = -half + 2; x < half; x += 6) {
      for (let z = -half + 2; z < half; z += 6) {
        samples++;
        count[t.zoneAt(x, z)]++;
      }
    }
    expect(count.dense / samples).toBeGreaterThanOrEqual(0.18);
    expect(count.dense / samples).toBeLessThanOrEqual(0.27);
    expect(count.normal / samples).toBeGreaterThanOrEqual(0.4);
    expect(count.normal / samples).toBeLessThanOrEqual(0.52);
    expect(count.meadow / samples).toBeGreaterThanOrEqual(0.25);
    expect(count.meadow / samples).toBeLessThanOrEqual(0.32);
  });

  it('packs dense patches far tighter than normal forest and leaves meadows nearly empty', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const { layout } = generateForest(DEFAULT_TUNING);
    const area = { dense: 0, normal: 0, meadow: 0 };
    const trees = { dense: 0, normal: 0, meadow: 0 };
    const half = DEFAULT_TUNING.terrain.size / 2;
    for (let x = -half + 2; x < half; x += 4) {
      for (let z = -half + 2; z < half; z += 4) area[t.zoneAt(x, z)] += 16;
    }
    for (const p of layout.trees) trees[t.zoneAt(p.x, p.z)]++;
    const per100 = (k: keyof typeof area) => (trees[k] / area[k]) * 100;
    expect(per100('dense')).toBeGreaterThan(per100('normal') * 3);
    expect(per100('meadow')).toBeLessThan(per100('normal') / 6);
    // A few lone trees, not none.
    expect(trees.meadow).toBeGreaterThan(0);
  });

  it('plants noticeably fewer trees than the old uniform forest (5119)', () => {
    const { layout } = generateForest(DEFAULT_TUNING);
    expect(layout.trees.length).toBeLessThan(4000);
  });

  it('keeps the spawn and the pond surroundings open meadow', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const s = DEFAULT_TUNING.player;
    const p = DEFAULT_TUNING.pond;
    expect(t.zoneAt(s.spawnX, s.spawnZ)).toBe('meadow');
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
      const r = p.radius * 1.6;
      expect(t.zoneAt(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r)).toBe('meadow');
    }
  });

  it('grows no grass on bare dirt patches', () => {
    const t = new Terrain(DEFAULT_TUNING);
    let found = 0;
    for (let x = -150; x < 150 && found < 20; x += 1.5) {
      for (let z = -150; z < 150 && found < 20; z += 1.5) {
        if (t.dirtFactor(x, z) === 1) {
          found++;
          expect(t.grassDensity(x, z)).toBe(0);
        }
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('piles boulders on every rocky outcrop', () => {
    const { layout } = generateForest(DEFAULT_TUNING);
    for (const o of DEFAULT_TUNING.rocks.outcrops) {
      const near = layout.rocks.filter((r) => Math.hypot(r.x - o.x, r.z - o.z) < o.radius && r.scale > 1);
      expect(near.length).toBeGreaterThan(5);
    }
  });

  it('groups big boulders with smaller rocks into clusters out in the meadows', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const { layout } = generateForest(DEFAULT_TUNING);
    const awayFromOutcrops = (x: number, z: number) => DEFAULT_TUNING.rocks.outcrops.every((o) => Math.hypot(x - o.x, z - o.z) > o.radius * 1.6);
    const inMeadows = layout.rocks.filter((r) => t.meadowFactor(r.x, r.z) > 0.6 && awayFromOutcrops(r.x, r.z));
    const big = inMeadows.filter((r) => r.scale >= 1.8);
    expect(big.length).toBeGreaterThan(15);
    // Most big meadow boulders have at least two smaller rocks within 4 m.
    const grouped = big.filter((b) => inMeadows.filter((r) => r !== b && r.scale < b.scale && Math.hypot(r.x - b.x, r.z - b.z) < 4).length >= 2);
    expect(grouped.length / big.length).toBeGreaterThan(0.7);
  });

  it('stands every tree within 3 degrees of upright, with slight variety', () => {
    const { layout } = generateForest(DEFAULT_TUNING);
    const deg = (r: number) => (r * 180) / Math.PI;
    let tilted = 0;
    for (const p of layout.trees) {
      const tilt = deg(Math.hypot(p.tiltX ?? 0, p.tiltZ ?? 0));
      expect(tilt).toBeLessThanOrEqual(3);
      if (tilt > 0.5) tilted++;
    }
    expect(tilted / layout.trees.length).toBeGreaterThan(0.3);
  });

  it('runs a river that is water along its whole course and flows downhill into the pond', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const path = t.riverPath;
    expect(path.length).toBeGreaterThan(20);
    for (let i = 1; i < path.length; i++) expect(path[i].level).toBeLessThanOrEqual(path[i - 1].level + 1e-9);
    expect(path[path.length - 1].level).toBeCloseTo(t.waterLevel, 1);
    for (const p of path.slice(2, -2)) {
      expect(t.isWater(p.x, p.z)).toBe(true);
      expect(t.waterDepth(p.x, p.z)).toBeGreaterThan(0.5);
    }
  });

  it('keeps trees and rocks out of the river and leaves its banks open', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const { layout } = generateForest(DEFAULT_TUNING);
    const w = DEFAULT_TUNING.river.halfWidth;
    for (const p of [...layout.trees, ...layout.rocks]) {
      expect(t.riverAt(p.x, p.z).distance).toBeGreaterThan(w + 1);
    }
    for (const p of t.riverPath.slice(2, -2)) expect(t.zoneAt(p.x + w + 3, p.z)).toBe('meadow');
  });

  it('gives the rendered terrain height: exact at grid points, flat-interpolated across each triangle', () => {
    const t = new Terrain(DEFAULT_TUNING);
    const step = DEFAULT_TUNING.terrain.size / DEFAULT_TUNING.terrain.subdivisions;
    const half = DEFAULT_TUNING.terrain.size / 2;
    const x0 = -half + 60 * step;
    const z0 = -half + 70 * step;
    const ha = t.heightAt(x0, z0);
    const hb = t.heightAt(x0 + step, z0);
    const hc = t.heightAt(x0, z0 + step);
    const hd = t.heightAt(x0 + step, z0 + step);
    expect(t.gridHeightAt(x0, z0)).toBeCloseTo(ha, 6);
    expect(t.gridHeightAt(x0 + step, z0 + step)).toBeCloseTo(hd, 6);
    // Lower-left triangle (a, b, c) and upper-right triangle (b, d, c), split along b–c.
    expect(t.gridHeightAt(x0 + step * 0.25, z0 + step * 0.25)).toBeCloseTo(ha + (hb - ha) * 0.25 + (hc - ha) * 0.25, 6);
    expect(t.gridHeightAt(x0 + step * 0.75, z0 + step * 0.75)).toBeCloseTo(hd + (hc - hd) * 0.25 + (hb - hd) * 0.25, 6);
  });

  it('rng stays within [0, 1)', () => {
    const r = createRng(42);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
