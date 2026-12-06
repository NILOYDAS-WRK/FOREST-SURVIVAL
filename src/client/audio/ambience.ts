/**
 * Forest ambience (design doc §7), generated in code with the Web Audio API: no sound files.
 * Wind and rustling leaves follow the wind strength; rain hiss and patter follow the rain;
 * the river gets louder (and comes from its side) as you walk toward it; birds sing by day,
 * most in the morning; crickets, owls and a rare distant wolf howl fill the night.
 *
 * Birds and owls are simple synthesised calls for now; recorded ones replace them in the polish
 * phase (decision 2026-12-06). Browsers only allow sound after a click or key press, so
 * {@link Ambience.unlock} is called on the first one.
 */
import type { SkyState, WeatherState } from '../../shared/daynight';
import type { Terrain } from '../../shared/world';

/** Loudness of each layer at full strength (0..1 of the master volume). */
const MIX = {
  windLow: 0.22,
  leaves: 0.07,
  rainHiss: 0.3,
  rainPatter: 0.12,
  river: 0.34,
  pondScale: 0.35,
  riverHearing: 45,
  crickets: 0.035,
  birds: 0.05,
  owls: 0.06,
  wolf: 0.03,
};

const VOLUME_KEY = 'forest.volume';
const MUTED_KEY = 'forest.muted';

/** Where the listener is. */
export interface Listener {
  x: number;
  z: number;
  /** Facing, radians (0 = +z). */
  yaw: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** All ambient sound layers. */
export class Ambience {
  private ctx?: AudioContext;
  private master?: GainNode;
  private layers?: {
    windLow: { gain: GainNode; filter: BiquadFilterNode };
    leaves: GainNode;
    rainHiss: GainNode;
    rainPatter: GainNode;
    river: { gain: GainNode; pan: StereoPannerNode };
    crickets: GainNode;
    calls: GainNode;
  };
  private crickets: Array<{ gain: GainNode; next: number; interval: number; pulses: number }> = [];
  private gust = 0.5;
  private gustTarget = 0.5;
  private gustTimer = 0;
  private nextBird = 0;
  private nextOwl = 0;
  private nextWolf = 0;
  private volumeValue = Number(localStorage.getItem(VOLUME_KEY) ?? '0.8');
  private mutedValue = localStorage.getItem(MUTED_KEY) === '1';

  /** Master volume 0..1 (remembered between visits). */
  get volume(): number {
    return this.volumeValue;
  }

  set volume(v: number) {
    this.volumeValue = Math.min(1, Math.max(0, v));
    localStorage.setItem(VOLUME_KEY, String(this.volumeValue));
    this.applyMaster();
  }

  /** Whether sound is off (M key). */
  get muted(): boolean {
    return this.mutedValue;
  }

  set muted(m: boolean) {
    this.mutedValue = m;
    localStorage.setItem(MUTED_KEY, m ? '1' : '0');
    this.applyMaster();
  }

  /** Starts the audio engine. Must be called from a click or key press (browser rule). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(comp);
    this.applyMaster();

    const noise = this.noiseBuffer(ctx);
    const source = (filterChain: AudioNode[]) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      let node: AudioNode = src;
      for (const f of filterChain) {
        node.connect(f);
        node = f;
      }
      src.start(0, rand(0, noise.duration));
      return node;
    };
    const filter = (type: BiquadFilterType, freq: number, q = 0.7) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    };
    const gain = (to: AudioNode = this.master!) => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(to);
      return g;
    };

    const windFilter = filter('lowpass', 400);
    const windGain = gain();
    source([windFilter]).connect(windGain);
    const leaves = gain();
    source([filter('bandpass', 2800, 0.8)]).connect(leaves);
    const rainHiss = gain();
    source([filter('highpass', 1000), filter('lowpass', 8000)]).connect(rainHiss);
    const rainPatter = gain();
    source([filter('bandpass', 1600, 1.5)]).connect(rainPatter);
    const riverGain = gain();
    const pan = ctx.createStereoPanner();
    pan.connect(riverGain);
    source([filter('bandpass', 700, 0.5), filter('lowpass', 2500)]).connect(pan);
    const cricketBus = gain();
    const calls = gain();
    calls.gain.value = 1;
    this.layers = { windLow: { gain: windGain, filter: windFilter }, leaves, rainHiss, rainPatter, river: { gain: riverGain, pan }, crickets: cricketBus, calls };

    // A few crickets around the listener, each with its own pitch and rhythm.
    for (let i = 0; i < 5; i++) {
      const osc = ctx.createOscillator();
      osc.frequency.value = rand(4200, 5400);
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = ctx.createStereoPanner();
      p.pan.value = rand(-0.9, 0.9);
      osc.connect(g).connect(p).connect(cricketBus);
      osc.start();
      this.crickets.push({ gain: g, next: ctx.currentTime + rand(0, 1), interval: rand(0.55, 1.1), pulses: 2 + Math.floor(rand(0, 3)) });
    }
    const now = ctx.currentTime;
    this.nextBird = now + 1;
    this.nextOwl = now + rand(6, 14);
    this.nextWolf = now + rand(40, 80);
  }

  /**
   * Follows the time of day, the weather and where the player stands.
   * @param dt Seconds since the last frame.
   * @param sky Time of day.
   * @param weather Weather.
   * @param at Listener position and facing.
   * @param terrain For the distance to the river and pond.
   */
  update(dt: number, sky: SkyState, weather: WeatherState, at: Listener, terrain: Terrain): void {
    const ctx = this.ctx;
    const L = this.layers;
    if (!ctx || !L || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const smooth = (p: AudioParam, v: number) => p.setTargetAtTime(v, now, 0.4);

    // Gusts: a slow random walk the wind and the leaves both follow.
    this.gustTimer -= dt;
    if (this.gustTimer <= 0) {
      this.gustTimer = rand(2, 5);
      this.gustTarget = Math.random();
    }
    this.gust += (this.gustTarget - this.gust) * Math.min(1, dt * 0.6);
    const w = weather.wind;
    smooth(L.windLow.gain.gain, MIX.windLow * (0.25 + 0.75 * w) * (0.5 + 0.5 * this.gust));
    smooth(L.windLow.filter.frequency, 250 + 650 * this.gust * (0.4 + 0.6 * w));
    smooth(L.leaves.gain, MIX.leaves * w * (0.3 + 0.7 * this.gust));
    smooth(L.rainHiss.gain, MIX.rainHiss * weather.rain);
    smooth(L.rainPatter.gain, MIX.rainPatter * weather.rain * rand(0.7, 1));

    // River: louder nearer the water, from the side it is on. The pond is quieter (still water).
    // Distances in metres from the river's edge and the pond's shore (far = hearing range).
    const riverM = (x: number, z: number) => Math.min(MIX.riverHearing, Math.max(0, terrain.riverAt(x, z).distance - terrain.tuning.river.halfWidth));
    const pondM = (x: number, z: number) => Math.min(MIX.riverHearing, Math.max(0, (terrain.pondDistance(x, z) - 1) * terrain.tuning.pond.radius));
    const near = (d: number) => Math.pow(1 - d / MIX.riverHearing, 2);
    const level = Math.max(near(riverM(at.x, at.z)), near(pondM(at.x, at.z)) * MIX.pondScale);
    smooth(L.river.gain.gain, MIX.river * level);
    // Which way is the water? Toward smaller distance (to the right = positive pan).
    if (level > 0.001) {
      const dist = (x: number, z: number) => Math.min(riverM(x, z), pondM(x, z) / MIX.pondScale);
      const gx = dist(at.x + 1, at.z) - dist(at.x - 1, at.z);
      const gz = dist(at.x, at.z + 1) - dist(at.x, at.z - 1);
      const len = Math.hypot(gx, gz);
      if (len > 1e-6) {
        const side = (-gx / len) * Math.cos(at.yaw) + (gz / len) * Math.sin(at.yaw);
        smooth(L.river.pan.pan, Math.max(-0.8, Math.min(0.8, side * 0.8)));
      }
    }

    // Night chorus.
    const quiet = 1 - weather.rain * 0.8;
    smooth(L.crickets.gain, MIX.crickets * sky.night * quiet);
    for (const c of this.crickets) {
      while (c.next < now + 0.3) {
        for (let k = 0; k < c.pulses; k++) {
          const t0 = Math.max(now, c.next + k * 0.045);
          c.gain.gain.setValueAtTime(0, t0);
          c.gain.gain.linearRampToValueAtTime(1, t0 + 0.008);
          c.gain.gain.linearRampToValueAtTime(0, t0 + 0.03);
        }
        c.next += c.interval * rand(0.9, 1.15);
      }
    }

    // Birds by day, most at dawn and in the morning, almost none in rain.
    const intoDay = sky.cycleMinute;
    const morning = intoDay < 6 ? 1 : Math.max(0, 1 - (intoDay - 6) / 4);
    const birds = sky.daylight * quiet * (0.35 + 0.65 * morning);
    if (now >= this.nextBird) {
      if (birds > 0.05) this.birdPhrase(now + 0.05, MIX.birds * birds * rand(0.4, 1));
      this.nextBird = now + rand(0.5, 3) / Math.max(0.15, birds);
    }
    if (now >= this.nextOwl) {
      if (sky.night > 0.5) this.owl(now + 0.05, MIX.owls * sky.night * quiet * rand(0.5, 1));
      this.nextOwl = now + rand(9, 25);
    }
    if (now >= this.nextWolf) {
      if (sky.night > 0.7) this.howl(now + 0.05, MIX.wolf * quiet * rand(0.6, 1));
      this.nextWolf = now + rand(50, 110);
    }
  }

  private applyMaster(): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.mutedValue ? 0 : this.volumeValue, this.ctx.currentTime, 0.05);
  }

  /** Four seconds of white noise, looped by every noise layer at different offsets. */
  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** One-shot voice: oscillator → gain → pan → calls bus, stopped at `end`. */
  private voice(type: OscillatorType, start: number, end: number, pan: number, filterHz?: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    const g = ctx.createGain();
    g.gain.value = 0;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    let node: AudioNode = osc;
    if (filterHz) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterHz;
      node.connect(f);
      node = f;
    }
    node.connect(g).connect(p).connect(this.layers!.calls);
    osc.start(start);
    osc.stop(end + 0.05);
    return { osc, g };
  }

  /** A short songbird phrase: quick chirps and slides, sometimes a trill. */
  private birdPhrase(t: number, vol: number): void {
    const notes = 3 + Math.floor(rand(0, 6));
    const base = rand(2400, 5200);
    const trill = Math.random() < 0.3;
    let time = t;
    const plan: Array<[number, number, number, number]> = [];
    for (let i = 0; i < notes; i++) {
      const dur = trill ? rand(0.035, 0.05) : rand(0.06, 0.16);
      const f0 = base * rand(0.8, 1.25);
      const f1 = f0 * (trill ? rand(0.9, 1.1) : rand(0.6, 1.45));
      plan.push([time, dur, f0, f1]);
      time += dur + (trill ? 0.012 : rand(0.03, 0.12));
    }
    const { osc, g } = this.voice('sine', t, time, rand(-0.9, 0.9));
    for (const [t0, dur, f0, f1] of plan) {
      osc.frequency.setValueAtTime(f0, t0);
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + dur * 0.2);
      g.gain.linearRampToValueAtTime(0, t0 + dur);
    }
  }

  /** "Hoo … hoo-hoo" from somewhere in the dark. */
  private owl(t: number, vol: number): void {
    const f = rand(330, 390);
    const hoots: Array<[number, number]> = [[0, 0.42], [0.75, 0.22], [1.05, 0.4]];
    const { osc, g } = this.voice('sine', t, t + 1.6, rand(-0.8, 0.8), 900);
    for (const [at, dur] of hoots) {
      const t0 = t + at;
      osc.frequency.setValueAtTime(f * 1.04, t0);
      osc.frequency.linearRampToValueAtTime(f * 0.94, t0 + dur);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.06);
      g.gain.linearRampToValueAtTime(0, t0 + dur);
    }
  }

  /** A far-off wolf howl: a slow rising and falling wail. */
  private howl(t: number, vol: number): void {
    const { osc, g } = this.voice('sawtooth', t, t + 3.2, rand(-0.9, 0.9), 1100);
    const f = rand(300, 340);
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.linearRampToValueAtTime(f * 1.7, t + 0.7);
    osc.frequency.linearRampToValueAtTime(f * 1.6, t + 2.0);
    osc.frequency.linearRampToValueAtTime(f * 1.15, t + 3.1);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.6);
    g.gain.setValueAtTime(vol, t + 2.2);
    g.gain.linearRampToValueAtTime(0, t + 3.2);
  }
}
