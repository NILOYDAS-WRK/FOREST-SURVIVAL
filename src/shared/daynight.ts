/**
 * Day/night cycle and weather (design doc §6), as pure functions of the room clock so the server
 * (which owns the clock, doc §2) and every browser agree without sending more than one number:
 * seconds since the game started. Weather comes from the room seed and that clock.
 *
 * The cycle is measured in minutes from the start of dawn: dawn 1, day 12, dusk 1, night 6
 * (see `tuning/environment.json`). The sun rises halfway through dawn and sets halfway through
 * dusk; the moon sits opposite the sun, so it is up all night.
 */
import tuning from './tuning/environment.json';
import { hash2, smoothstep } from './world/rng';

/** Environment tuning values, see `tuning/environment.json`. */
export interface EnvironmentTuning {
  day: {
    dawnMin: number;
    dayMin: number;
    duskMin: number;
    nightMin: number;
    /** Cycle minute a new game starts at (early morning). */
    startMinute: number;
    sunMaxElevationDeg: number;
    /** Compass angle of the sun (in the x/z plane) at `morningProgress` through its arc. */
    sunMorningAzimuthDeg: number;
    morningProgress: number;
    /** How often the server sends the clock. */
    syncSeconds: number;
  };
  weather: {
    /** Seconds each weather spell lasts. */
    segmentSec: number;
    /** Seconds to blend into the next spell. */
    transitionSec: number;
    chances: Record<WeatherKind, number>;
    kinds: Record<WeatherKind, WeatherState>;
    dawnFogChance: number;
    nightFogChance: number;
    phaseFogStrength: number;
  };
}

/** Default environment tuning. */
export const ENVIRONMENT_TUNING: EnvironmentTuning = tuning as EnvironmentTuning;

/** Part of the day. */
export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

/** A direction as plain numbers (shared code has no engine types). */
export interface Dir3 {
  x: number;
  y: number;
  z: number;
}

/** Where the sun and moon are and how bright it is. */
export interface SkyState {
  /** Minutes since the start of the current dawn. */
  cycleMinute: number;
  /** 1 on the first day. */
  dayNumber: number;
  phase: DayPhase;
  sunElevationDeg: number;
  /** Unit vector pointing at the sun. */
  sunDir: Dir3;
  /** Unit vector pointing at the moon (opposite the sun). */
  moonDir: Dir3;
  /** 1 in full daylight, 0 when the sun is well below the horizon. */
  daylight: number;
  /** 1 in full night, 0 in daylight and early twilight. */
  night: number;
}

/** Weather kinds the forest cycles through. */
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog';

/** Weather strengths, each 0..1. */
export interface WeatherState {
  rain: number;
  fog: number;
  cloud: number;
  wind: number;
}

const DEG = Math.PI / 180;

/** Length of one full day in minutes. */
function cycleMinutes(t: EnvironmentTuning): number {
  const d = t.day;
  return d.dawnMin + d.dayMin + d.duskMin + d.nightMin;
}

/** Minutes since the start of the first dawn. */
function totalMinutes(elapsedSec: number, t: EnvironmentTuning): number {
  return t.day.startMinute + elapsedSec / 60;
}

/**
 * Sun, moon and light level at a moment of the game.
 * @param elapsedSec Seconds since the leader pressed Start (the room clock).
 * @param t Tuning.
 */
export function skyAt(elapsedSec: number, t: EnvironmentTuning = ENVIRONMENT_TUNING): SkyState {
  const d = t.day;
  const length = cycleMinutes(t);
  const total = totalMinutes(elapsedSec, t);
  const m = ((total % length) + length) % length;
  const phase: DayPhase =
    m < d.dawnMin ? 'dawn' : m < d.dawnMin + d.dayMin ? 'day' : m < d.dawnMin + d.dayMin + d.duskMin ? 'dusk' : 'night';

  // Sun arc: progress 0 at sunrise (mid-dawn), 1 at sunset (mid-dusk); keeps going below at night.
  const rise = d.dawnMin / 2;
  const arc = d.dawnMin / 2 + d.dayMin + d.duskMin / 2;
  const mm = m < rise ? m + length : m; // the end of night continues the previous arc
  const p = (mm - rise) / arc;
  const elevation = d.sunMaxElevationDeg * Math.sin(Math.PI * p);
  const azimuth = (d.sunMorningAzimuthDeg + (p - d.morningProgress) * 180) * DEG;
  const el = elevation * DEG;
  const sunDir = { x: Math.cos(el) * Math.cos(azimuth), y: Math.sin(el), z: Math.cos(el) * Math.sin(azimuth) };

  return {
    cycleMinute: m,
    dayNumber: Math.floor(total / length) + 1,
    phase,
    sunElevationDeg: elevation,
    sunDir,
    moonDir: { x: -sunDir.x, y: -sunDir.y, z: -sunDir.z },
    daylight: smoothstep(-6, 8, elevation),
    night: 1 - smoothstep(-10, -1, elevation),
  };
}

/**
 * Short label for the HUD, e.g. "Day 2 · Night".
 * @param s Sky state.
 * @param t Tuning.
 */
export function timeLabel(s: SkyState, t: EnvironmentTuning = ENVIRONMENT_TUNING): string {
  const d = t.day;
  let part: string;
  if (s.phase === 'dawn') part = 'Dawn';
  else if (s.phase === 'dusk') part = 'Dusk';
  else if (s.phase === 'night') part = 'Night';
  else {
    const into = (s.cycleMinute - d.dawnMin) / d.dayMin;
    part = into < 0.35 ? 'Morning' : into < 0.65 ? 'Midday' : 'Afternoon';
  }
  return `Day ${s.dayNumber} · ${part}`;
}

/** Weather kind of one spell. The first spell of a game is always clear. */
function kindOf(seed: number, segment: number, t: EnvironmentTuning): WeatherKind {
  if (segment <= 0) return 'clear';
  const r = hash2(segment, 911, seed);
  let acc = 0;
  const kinds = Object.keys(t.weather.chances) as WeatherKind[];
  for (const k of kinds) {
    acc += t.weather.chances[k];
    if (r < acc) return k;
  }
  return 'clear';
}

/** Extra fog at some dawns and some nights (chosen per day from the seed), 0..1. */
function phaseFog(seed: number, elapsedSec: number, t: EnvironmentTuning): number {
  const length = cycleMinutes(t);
  const total = totalMinutes(elapsedSec, t);
  // Dawn fog: around each day boundary, from late night into the early morning.
  const k = Math.round(total / length);
  const fromDawn = total - k * length;
  const dawn = hash2(k, 31, seed) < t.weather.dawnFogChance ? smoothstep(-1, -0.2, fromDawn) * (1 - smoothstep(1.5, 3, fromDawn)) : 0;
  // Night fog: in the middle of some nights.
  const dayIndex = Math.floor(total / length);
  const m = total - dayIndex * length;
  const nightStart = t.day.dawnMin + t.day.dayMin + t.day.duskMin;
  const night =
    hash2(dayIndex, 57, seed) < t.weather.nightFogChance ? smoothstep(nightStart + 0.5, nightStart + 1.5, m) * (1 - smoothstep(length - 1.5, length - 0.8, m)) : 0;
  return Math.max(dawn, night) * t.weather.phaseFogStrength;
}

/**
 * Weather at a moment of the game: spells of a few minutes that blend smoothly into each other.
 * @param seed Room seed (everyone in a room gets the same weather).
 * @param elapsedSec Seconds since Start.
 * @param t Tuning.
 */
export function weatherAt(seed: number, elapsedSec: number, t: EnvironmentTuning = ENVIRONMENT_TUNING): WeatherState {
  const w = t.weather;
  const segment = Math.floor(elapsedSec / w.segmentSec);
  const into = elapsedSec - segment * w.segmentSec;
  const now = w.kinds[kindOf(seed, segment, t)];
  const before = w.kinds[kindOf(seed, segment - 1, t)];
  const k = smoothstep(0, w.transitionSec, into);
  const mix = (a: number, b: number) => a + (b - a) * k;
  const fog = Math.max(mix(before.fog, now.fog), phaseFog(seed, elapsedSec, t));
  return { rain: mix(before.rain, now.rain), fog, cloud: mix(before.cloud, now.cloud), wind: mix(before.wind, now.wind) };
}

/**
 * Keeps a browser's copy of the room clock running between the server's updates (sent every
 * couple of seconds). Small differences are eased out so the sun never jumps; big ones (after a
 * reconnect) snap.
 */
export class ClockSync {
  private base = 0;
  private baseMs = 0;
  private correction = 0;
  private correctionMs = 0;
  private started = false;

  /** Seconds over which a small difference is eased out. */
  constructor(private readonly easeSec = 3, private readonly snapSec = 5) {}

  /**
   * The server's clock arrived.
   * @param serverSec Seconds since Start, as the server sent them.
   * @param nowMs Local time in ms (e.g. performance.now()).
   */
  set(serverSec: number, nowMs: number): void {
    if (!this.started) {
      this.started = true;
      this.base = serverSec;
      this.baseMs = nowMs;
      this.correction = 0;
      return;
    }
    const ours = this.get(nowMs);
    const diff = serverSec - ours;
    this.base = ours;
    this.baseMs = nowMs;
    if (Math.abs(diff) > this.snapSec) {
      this.base = serverSec;
      this.correction = 0;
    } else {
      this.correction = diff;
      this.correctionMs = nowMs;
    }
  }

  /**
   * Seconds since Start, now.
   * @param nowMs Local time in ms.
   */
  get(nowMs: number): number {
    const k = this.correction ? Math.min(1, (nowMs - this.correctionMs) / (this.easeSec * 1000)) : 0;
    return this.base + (nowMs - this.baseMs) / 1000 + this.correction * k;
  }
}
