import { describe, expect, it } from 'vitest';
import { ClockSync, ENVIRONMENT_TUNING as T, skyAt, timeLabel, weatherAt } from '../../../src/shared/daynight';

const MIN = 60;
const CYCLE = (T.day.dawnMin + T.day.dayMin + T.day.duskMin + T.day.nightMin) * MIN;
/** Seconds after Start at which the cycle first reaches `minute` (0 = start of dawn, day 1). */
const at = (minute: number) => (minute < T.day.startMinute ? minute + CYCLE / MIN : minute) * MIN - T.day.startMinute * MIN;

describe('day and night cycle', () => {
  it('a new game starts in the morning with the sun up', () => {
    const s = skyAt(0);
    expect(s.phase).toBe('day');
    expect(timeLabel(s)).toBe('Day 1 · Morning');
    expect(s.sunElevationDeg).toBeGreaterThan(10);
    expect(s.daylight).toBe(1);
  });

  it('runs dawn 1 min, day 12, dusk 1, night 6: 20 minutes in all', () => {
    expect(CYCLE).toBe(20 * MIN);
    expect(skyAt(at(0.5)).phase).toBe('dawn');
    expect(skyAt(at(7)).phase).toBe('day');
    expect(skyAt(at(13.5)).phase).toBe('dusk');
    expect(skyAt(at(17)).phase).toBe('night');
    expect(skyAt(at(19.9)).phase).toBe('night');
  });

  it('the sun is highest at midday, below the horizon all night, and the moon is up at night', () => {
    const noon = skyAt(at(7)).sunElevationDeg;
    expect(noon).toBeCloseTo(T.day.sunMaxElevationDeg, 0);
    for (const m of [14.2, 15, 17, 19, 19.8]) {
      const s = skyAt(at(m));
      expect(s.sunElevationDeg).toBeLessThan(0);
      expect(s.moonDir.y).toBeGreaterThan(0);
    }
  });

  it('is fully bright by day, dark at night and in between at dawn', () => {
    expect(skyAt(at(7)).daylight).toBe(1);
    expect(skyAt(at(17)).daylight).toBe(0);
    expect(skyAt(at(17)).night).toBe(1);
    const dawn = skyAt(at(0.6)).daylight;
    expect(dawn).toBeGreaterThan(0);
    expect(dawn).toBeLessThan(1);
  });

  it('counts days', () => {
    expect(skyAt(at(19.9)).dayNumber).toBe(1);
    expect(skyAt(at(20.1)).dayNumber).toBe(2);
    expect(timeLabel(skyAt(at(20.1 + 17)))).toBe('Day 2 · Night');
  });
});

describe('weather', () => {
  it('is the same for everyone in a room (same seed and time)', () => {
    for (const t of [0, 400, 1234, 5000]) expect(weatherAt(42, t)).toEqual(weatherAt(42, t));
  });

  it('starts clear so a new game begins in nice weather', () => {
    expect(weatherAt(42, 0).rain).toBe(0);
    expect(weatherAt(7, 30).rain).toBe(0);
  });

  it('changes smoothly, never jumping from dry to pouring', () => {
    let prev = weatherAt(9, 0);
    for (let t = 1; t < 4 * 3600; t += 1) {
      const w = weatherAt(9, t);
      for (const k of ['rain', 'fog', 'cloud', 'wind'] as const) {
        expect(w[k]).toBeGreaterThanOrEqual(0);
        expect(w[k]).toBeLessThanOrEqual(1);
        expect(Math.abs(w[k] - prev[k])).toBeLessThan(0.06);
      }
      prev = w;
    }
  });

  it('rains some of the time, roughly as often as tuned', () => {
    let raining = 0;
    const samples = 4000;
    for (let i = 0; i < samples; i++) if (weatherAt(3, i * 97).rain > 0.5) raining++;
    const share = raining / samples;
    expect(share).toBeGreaterThan(T.weather.chances.rain * 0.5);
    expect(share).toBeLessThan(T.weather.chances.rain * 1.6);
  });
});

describe('clock sync between server and browser', () => {
  it('keeps counting between server updates', () => {
    const c = new ClockSync();
    c.set(100, 0);
    expect(c.get(1500)).toBeCloseTo(101.5, 5);
  });

  it('eases out small differences instead of jumping', () => {
    const c = new ClockSync();
    c.set(100, 0);
    c.set(102.3, 2000); // server says 102.3, we think 102.0
    const now = c.get(2000);
    expect(now).toBeGreaterThan(101.99);
    expect(now).toBeLessThan(102.3);
    expect(c.get(6000)).toBeCloseTo(106.3, 1);
  });

  it('snaps to big differences (e.g. after reconnecting)', () => {
    const c = new ClockSync();
    c.set(100, 0);
    c.set(500, 1000);
    expect(c.get(1000)).toBeCloseTo(500, 5);
  });
});
