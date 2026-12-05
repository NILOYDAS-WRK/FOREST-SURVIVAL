/**
 * Seeded randomness and noise used by world generation.
 * Pure functions only, so the server and every client build the same forest from the same seed.
 */

/** A deterministic pseudo-random generator returning floats in [0, 1). */
export type Rng = () => number;

/**
 * Creates a Mulberry32 generator. The same seed always yields the same sequence.
 * @param seed Any 32-bit integer.
 */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hashes integer grid coordinates and a seed to a float in [0, 1).
 * @param x Grid x.
 * @param z Grid z.
 * @param seed World seed.
 */
export function hash2(x: number, z: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Smooth 2D value noise in [0, 1].
 * @param x Sample x (noise cells are 1 unit wide).
 * @param z Sample z.
 * @param seed World seed.
 */
export function valueNoise(x: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const tx = smooth(x - xi);
  const tz = smooth(z - zi);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

/**
 * Fractal (multi-octave) value noise in roughly [0, 1].
 * @param x Sample x.
 * @param z Sample z.
 * @param seed World seed.
 * @param octaves Number of layers (default 4).
 */
export function fbm(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq, seed + i * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/**
 * Hermite smoothstep between two edges, clamped to [0, 1].
 * @param edge0 Value mapped to 0.
 * @param edge1 Value mapped to 1.
 * @param x Input.
 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
