/**
 * Sky, light and atmosphere through the day/night cycle and the weather (design doc §6):
 * gradient sky dome, sun and moon discs, stars, sun/moon light with soft cascaded shadows,
 * sky/ground ambient light, distance haze, sun shafts and filmic post-processing.
 *
 * Everything is driven by {@link SkyState} and {@link WeatherState} from shared/daynight.ts, so
 * every player in a room sees the same sky. Colours come from a few key "moments" of sun height
 * (night, deep twilight, sunrise, golden hour, day) blended smoothly; weather then greys and
 * darkens them.
 */
import {
  CascadedShadowGenerator,
  Color3,
  Color4,
  Constants,
  CreatePlane,
  CreateSphere,
  DefaultRenderingPipeline,
  DirectionalLight,
  HemisphericLight,
  ImageProcessingConfiguration,
  Mesh,
  PointLight,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexBuffer,
  VertexData,
  VolumetricLightScatteringPostProcess,
  type AbstractMesh,
  type Camera,
} from '@babylonjs/core';
import type { SkyState, WeatherState } from '../../shared/daynight';
import { createRng } from '../../shared/world';
import { createCloudTexture, createMoonTexture, createShaftSourceTexture, createStarTexture, createSunTexture } from './textures';

/** Cloud layer: how many, how big (metres) and where in the sky. */
const CLOUDS = { count: 22, minWidth: 120, maxWidth: 400, minDist: 450, maxDist: 800, minHeight: 240, maxHeight: 460 };

/**
 * Sun shafts: half-resolution radial blur of an occlusion pass. `fadeStart`/`fadeFull` are the
 * dot product between the view direction and the sun direction where shafts begin / peak.
 */
const GOD_RAYS = { ratio: 0.5, samples: 64, exposure: 0.12, decay: 0.975, weight: 0.5, density: 0.97, fadeStart: 0.35, fadeFull: 0.8, sourceScale: 4.5 };

/** Night: how many stars, moonlight strength and the light carried around the player. */
const NIGHT = { stars: 1600, cloudAlpha: 0.55, ambient: 0.22, moonIntensity: 0.42, playerLight: 0.75, playerLightRange: 15, vignette: 2.6 };

/** Weather effects on the atmosphere. */
const WEATHER_LOOK = { fogPerFog: 4.5, fogPerRain: 1.4, rainDarken: 0.45, overcastGrey: 0.6 };

/** Base fog density (clear day). */
const FOG_DENSITY = 0.0058;

type RGB = [number, number, number];

/** The look of one moment of the day, keyed by sun height in degrees. */
interface Moment {
  elevation: number;
  zenith: RGB;
  horizon: RGB;
  /** Colour of the glow in the sky around the sun (sunrise/sunset band). */
  glow: RGB;
  glowStrength: number;
  fog: RGB;
  hemiSky: RGB;
  hemiGround: RGB;
  hemi: number;
  sunColor: RGB;
  sun: number;
  sunDisc: RGB;
  cloud: RGB;
  exposure: number;
}

/** Key moments, lowest sun first. The "day" moment is the original Phase 1 morning look. */
const MOMENTS: Moment[] = [
  {
    elevation: -14,
    zenith: [0.018, 0.03, 0.07], horizon: [0.06, 0.09, 0.16], glow: [0.05, 0.07, 0.14], glowStrength: 0,
    fog: [0.05, 0.07, 0.11], hemiSky: [0.36, 0.44, 0.7], hemiGround: [0.05, 0.07, 0.06], hemi: 0.2,
    sunColor: [0.6, 0.7, 1.0], sun: 0, sunDisc: [1.2, 0.5, 0.3], cloud: [0.2, 0.23, 0.3], exposure: 1.3,
  },
  {
    elevation: -4,
    zenith: [0.08, 0.11, 0.25], horizon: [0.32, 0.28, 0.38], glow: [0.95, 0.42, 0.25], glowStrength: 0.55,
    fog: [0.2, 0.2, 0.28], hemiSky: [0.42, 0.45, 0.68], hemiGround: [0.1, 0.11, 0.09], hemi: 0.3,
    sunColor: [1.0, 0.45, 0.25], sun: 0, sunDisc: [1.3, 0.55, 0.3], cloud: [0.42, 0.3, 0.36], exposure: 1.3,
  },
  {
    elevation: 2,
    zenith: [0.28, 0.4, 0.68], horizon: [0.96, 0.7, 0.52], glow: [1.0, 0.55, 0.3], glowStrength: 0.7,
    fog: [0.68, 0.58, 0.55], hemiSky: [0.55, 0.58, 0.75], hemiGround: [0.2, 0.2, 0.14], hemi: 0.5,
    sunColor: [1.0, 0.58, 0.32], sun: 1.0, sunDisc: [1.35, 0.85, 0.5], cloud: [1.0, 0.78, 0.66], exposure: 1.27,
  },
  {
    elevation: 12,
    zenith: [0.38, 0.58, 0.86], horizon: [0.97, 0.9, 0.8], glow: [1.0, 0.85, 0.6], glowStrength: 0.25,
    fog: [0.74, 0.78, 0.8], hemiSky: [0.56, 0.65, 0.84], hemiGround: [0.24, 0.29, 0.17], hemi: 0.66,
    sunColor: [1.0, 0.82, 0.6], sun: 1.8, sunDisc: [1.3, 1.18, 1.02], cloud: [1.0, 0.94, 0.88], exposure: 1.25,
  },
  {
    elevation: 30,
    zenith: [0.42, 0.64, 0.9], horizon: [0.95, 0.97, 0.98], glow: [1.0, 0.94, 0.8], glowStrength: 0.12,
    fog: [0.74, 0.83, 0.88], hemiSky: [0.56, 0.67, 0.86], hemiGround: [0.24, 0.3, 0.17], hemi: 0.72,
    sunColor: [1.0, 0.9, 0.7], sun: 2.1, sunDisc: [1.3, 1.26, 1.18], cloud: [0.97, 0.97, 0.97], exposure: 1.25,
  },
];

/** Blends the key moments for a sun height. */
function momentAt(elevation: number): Moment {
  const first = MOMENTS[0];
  const last = MOMENTS[MOMENTS.length - 1];
  if (elevation <= first.elevation) return first;
  if (elevation >= last.elevation) return last;
  let i = 0;
  while (MOMENTS[i + 1].elevation < elevation) i++;
  const a = MOMENTS[i];
  const b = MOMENTS[i + 1];
  const k = (elevation - a.elevation) / (b.elevation - a.elevation);
  const n = (x: number, y: number) => x + (y - x) * k;
  const c = (x: RGB, y: RGB): RGB => [n(x[0], y[0]), n(x[1], y[1]), n(x[2], y[2])];
  return {
    elevation,
    zenith: c(a.zenith, b.zenith), horizon: c(a.horizon, b.horizon), glow: c(a.glow, b.glow), glowStrength: n(a.glowStrength, b.glowStrength),
    fog: c(a.fog, b.fog), hemiSky: c(a.hemiSky, b.hemiSky), hemiGround: c(a.hemiGround, b.hemiGround), hemi: n(a.hemi, b.hemi),
    sunColor: c(a.sunColor, b.sunColor), sun: n(a.sun, b.sun), sunDisc: c(a.sunDisc, b.sunDisc), cloud: c(a.cloud, b.cloud), exposure: n(a.exposure, b.exposure),
  };
}

/** Moves a colour toward its own grey and darkens it (overcast and rain). */
function overcast(c: RGB, grey: number, dark: number): RGB {
  const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
  return [0, 1, 2].map((i) => (c[i] + (l - c[i]) * grey) * (1 - dark)) as RGB;
}

const col3 = (c: RGB) => new Color3(c[0], c[1], c[2]);

/** Lighting objects other systems need (shadow casters register with `shadows`). */
export interface Environment {
  sky: Mesh;
  sun: DirectionalLight;
  shadows: CascadedShadowGenerator;
  pipeline: DefaultRenderingPipeline;
  /**
   * Turns on sun shafts: light from the sun disc, blocked by the given meshes (trees, terrain,
   * rocks), so beams appear only where sunlight passes through gaps.
   */
  enableGodRays(occluders: AbstractMesh[]): void;
  /**
   * Moves the sun, moon and stars with the camera and applies the time of day and weather.
   * @param dt Seconds since the last frame.
   * @param camera Camera position.
   * @param sky Time of day.
   * @param weather Current weather.
   */
  update(dt: number, camera: Vector3, sky: SkyState, weather: WeatherState): void;
}

/** A sky sphere coloured per vertex; colours are rewritten when the time or weather changes. */
function buildSkyDome(scene: Scene): { mesh: Mesh; paint: (m: Moment, toSun: Vector3, grey: number, dark: number) => void } {
  const mesh = CreateSphere('sky', { diameter: 1800, segments: 40, sideOrientation: Mesh.BACKSIDE, updatable: true }, scene);
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const dirs: number[] = [];
  const d = new Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    d.set(pos[i], pos[i + 1], pos[i + 2]).normalize();
    dirs.push(d.x, d.y, d.z);
  }
  const colors = new Float32Array((pos.length / 3) * 4);
  const mat = new StandardMaterial('skyMat', scene);
  // Unlit: emissive white times the vertex colour gives the gradient as painted.
  mat.disableLighting = true;
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.emissiveColor = new Color3(1, 1, 1);
  mat.specularColor = new Color3(0, 0, 0);
  mat.fogEnabled = false;
  mat.backFaceCulling = false;
  mesh.material = mat;
  mesh.infiniteDistance = true;
  let first = true;
  const paint = (m: Moment, toSun: Vector3, grey: number, dark: number) => {
    const zen = overcast(m.zenith, grey, dark);
    // The horizon darkens less than the zenith so it meets the fog colour (no cut-out treeline).
    const hor = overcast(m.horizon, grey * 0.8, dark * 0.7);
    const glow = overcast(m.glow, grey, dark);
    const glowK = m.glowStrength * (1 - grey);
    for (let v = 0, j = 0; j < dirs.length; v += 4, j += 3) {
      const x = dirs[j], y = dirs[j + 1], z = dirs[j + 2];
      const e = Math.max(0, y);
      // A broad pale band near the horizon (haze), deepening overhead.
      const t = Math.pow(Math.min(1, e / 0.85), 0.9);
      // Sunrise/sunset glow: wide along the horizon toward the sun, tight around the disc.
      const toward = Math.max(0, x * toSun.x + y * toSun.y + z * toSun.z);
      const band = Math.pow(toward, 3) * Math.pow(1 - Math.min(1, e / 0.5), 2) * glowK + Math.pow(toward, 40) * 0.12;
      for (let c = 0; c < 3; c++) colors[v + c] = hor[c] + (zen[c] - hor[c]) * t + glow[c] * band;
      colors[v + 3] = 1;
    }
    if (first) {
      mesh.setVerticesData(VertexBuffer.ColorKind, colors, true, 4);
      first = false;
    } else mesh.updateVerticesData(VertexBuffer.ColorKind, colors);
  };
  return { mesh, paint };
}

/** Small star quads on the upper sky, faced inward, in one mesh. */
function buildStars(scene: Scene): { mesh: Mesh; mat: StandardMaterial } {
  const rng = createRng(4242);
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const r = 860;
  const dir = new Vector3();
  const up = new Vector3();
  const side = new Vector3();
  for (let i = 0; i < NIGHT.stars; i++) {
    // Uniform over the upper hemisphere, a few just under the horizon so they reach the treeline.
    const y = rng() * 1.04 - 0.04;
    const a = rng() * Math.PI * 2;
    const h = Math.sqrt(Math.max(0, 1 - y * y));
    dir.set(Math.cos(a) * h, y, Math.sin(a) * h);
    Vector3.CrossToRef(dir, Math.abs(dir.y) > 0.9 ? Vector3.Right() : Vector3.Up(), side);
    side.normalize();
    Vector3.CrossToRef(side, dir, up);
    const big = rng();
    const s = 1.1 + big * big * big * 2.2;
    const b = 0.35 + big * 0.65;
    const tint = rng();
    const base = positions.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(dir.x * r + (side.x * u + up.x * v) * s, dir.y * r + (side.y * u + up.y * v) * s, dir.z * r + (side.z * u + up.z * v) * s);
      uvs.push((u + 1) / 2, (v + 1) / 2);
      colors.push(b * (0.85 + tint * 0.15), b * 0.92, b * (1.05 - tint * 0.15), 1);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const mesh = new Mesh('stars', scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.colors = colors;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  const mat = new StandardMaterial('starsMat', scene);
  mat.disableLighting = true;
  // A soft round dot: the texture's alpha shapes each quad (added on top of the sky).
  mat.opacityTexture = createStarTexture(scene);
  mat.emissiveColor = new Color3(1, 1, 1);
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.specularColor = new Color3(0, 0, 0);
  mat.fogEnabled = false;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.alpha = 0;
  mesh.material = mat;
  mesh.infiniteDistance = true;
  mesh.isPickable = false;
  mesh.applyFog = false;
  return { mesh, mat };
}

/** A billboard disc (sun or moon) with its own unlit material. */
function buildDisc(scene: Scene, name: string, size: number, tex: Texture): { mesh: Mesh; mat: StandardMaterial } {
  const mesh = CreatePlane(name, { size }, scene);
  const mat = new StandardMaterial(`${name}Mat`, scene);
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.disableLighting = true;
  mat.fogEnabled = false;
  mat.backFaceCulling = false;
  mesh.material = mat;
  mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  mesh.isPickable = false;
  return { mesh, mat };
}

/**
 * Builds the sky, sun, moon, stars, lights, fog and post-processing.
 * @param scene Target scene.
 * @param camera Main camera (for post-processing).
 */
export function buildEnvironment(scene: Scene, camera: Camera): Environment {
  scene.clearColor = new Color4(0.62, 0.78, 0.92, 1);
  scene.ambientColor = new Color3(1, 1, 1);

  const hemi = new HemisphericLight('skyLight', new Vector3(0.1, 1, 0.2), scene);
  hemi.specular = new Color3(0, 0, 0);

  // One directional light: the sun by day, the moon by night (never both bright at once).
  const lightDir = new Vector3(-0.55, -0.55, -0.62).normalize();
  const sun = new DirectionalLight('sun', lightDir, scene);
  sun.specular = new Color3(0.35, 0.32, 0.25);
  sun.position = lightDir.scale(-200);

  // A soft light carried by the player: at night you can always see the ground around you.
  const carried = new PointLight('playerLight', new Vector3(), scene);
  carried.diffuse = new Color3(0.62, 0.68, 0.85);
  carried.specular = new Color3(0, 0, 0);
  carried.range = NIGHT.playerLightRange;
  carried.intensity = 0;

  const shadows = new CascadedShadowGenerator(2048, sun);
  shadows.numCascades = 2;
  shadows.shadowMaxZ = 90;
  shadows.lambda = 0.8;
  shadows.stabilizeCascades = true;
  shadows.filteringQuality = CascadedShadowGenerator.QUALITY_MEDIUM;
  shadows.usePercentageCloserFiltering = true;
  // Shadowed ground keeps a little light, as if it bounces through the canopy.
  shadows.darkness = 0.22;
  shadows.bias = 0.004;
  shadows.normalBias = 0.02;
  shadows.autoCalcDepthBounds = false;

  const dome = buildSkyDome(scene);
  const sky = dome.mesh;
  sky.isPickable = false;
  sky.applyFog = false;
  const stars = buildStars(scene);

  const sunTex = createSunTexture(scene);
  const sunDisc = buildDisc(scene, 'sunDisc', 70, sunTex);
  const moonDisc = buildDisc(scene, 'moonDisc', 90, createMoonTexture(scene));

  // Separate puffy cumulus, high up and at varied sizes, drifting slowly around the camera.
  const rng = createRng(77);
  const clouds: Array<{ mesh: Mesh; mat: StandardMaterial; angle: number; dist: number; height: number }> = [];
  for (let i = 0; i < CLOUDS.count; i++) {
    const tex = createCloudTexture(scene, i + 1);
    // Clamp: wrapping made the far edge bleed in as a thin line.
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new StandardMaterial(`cloudMat${i}`, scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    mat.disableDepthWrite = true;
    const r = rng();
    const w = CLOUDS.minWidth + r * r * (CLOUDS.maxWidth - CLOUDS.minWidth);
    const plane = CreatePlane(`cloud${i}`, { width: w, height: w / 2 }, scene);
    plane.material = mat;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    plane.applyFog = false;
    // Spread evenly around the sky with jitter, so they never stack into one wall.
    const angle = ((i + rng() * 0.7) / CLOUDS.count) * Math.PI * 2;
    clouds.push({
      mesh: plane,
      mat,
      angle,
      dist: CLOUDS.minDist + rng() * (CLOUDS.maxDist - CLOUDS.minDist),
      height: CLOUDS.minHeight + rng() * (CLOUDS.maxHeight - CLOUDS.minHeight),
    });
  }
  // Show clouds in a shuffled order as cover grows, so they appear all around the sky.
  const cloudOrder = clouds.map((_, i) => i).sort((a, b) => ((a * 7) % 11) - ((b * 7) % 11));

  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = FOG_DENSITY;

  const pipeline = new DefaultRenderingPipeline('post', true, scene, [camera]);
  pipeline.samples = 4;
  pipeline.fxaaEnabled = true;
  pipeline.bloomEnabled = true;
  // Babylon compares luminance x exposure: only hot spots (water glints) bloom; clouds and sky stay crisp.
  pipeline.bloomThreshold = 2.0;
  pipeline.bloomWeight = 0.28;
  pipeline.bloomKernel = 64;
  pipeline.bloomScale = 0.5;
  const ip = pipeline.imageProcessing;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 1.25;
  ip.contrast = 1.12;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 1.6;
  ip.vignetteColor = new Color4(0.05, 0.12, 0.08, 0);
  ip.colorCurvesEnabled = true;
  ip.colorCurves!.globalSaturation = 28;

  // Lit materials with a built-in glow (pines, rocks, water) must dim at night too.
  // Their daytime glow is recorded once, then scaled by the light level.
  const glowing: Array<{ mat: StandardMaterial; base: Color3; fresnel?: Color3 }> = [];
  let glowScanned = false;
  let glowScale = -1;

  // Sun shafts (created on demand, once the forest exists to block the light).
  let rays: VolumetricLightScatteringPostProcess | null = null;
  let raysAttached = false;
  const forward = new Vector3();
  const toSun = new Vector3();
  const toMoon = new Vector3();
  let paintTimer = 0;
  let lastPaint = { elevation: 999, grey: -1, dark: -1 };

  return {
    sky,
    sun,
    shadows,
    pipeline,
    enableGodRays(occluders: AbstractMesh[]) {
      const g = GOD_RAYS;
      rays = new VolumetricLightScatteringPostProcess('sunShafts', g.ratio, camera, sunDisc.mesh, g.samples, Texture.BILINEAR_SAMPLINGMODE, scene.getEngine(), false, scene);
      rays.exposure = 0;
      rays.decay = g.decay;
      rays.weight = g.weight;
      rays.density = g.density;
      rays.includedMeshes = [sunDisc.mesh, ...occluders];
      // The visible disc is small; a bigger light source in the occlusion pass gives broader shafts.
      // In that pass only, the disc is swapped for a wide soft glow texture and scaled up.
      const pass = rays.getPass();
      const glow = createShaftSourceTexture(scene);
      pass.onBeforeRenderObservable.add(() => {
        sunDisc.mat.diffuseTexture = glow;
        sunDisc.mat.opacityTexture = glow;
        sunDisc.mesh.scaling.setAll(g.sourceScale);
        sunDisc.mesh.computeWorldMatrix(true);
      });
      pass.onAfterRenderObservable.add(() => {
        sunDisc.mat.diffuseTexture = sunTex;
        sunDisc.mat.opacityTexture = sunTex;
        sunDisc.mesh.scaling.setAll(1);
        sunDisc.mesh.computeWorldMatrix(true);
      });
      raysAttached = true;
    },

    update(dt: number, cam: Vector3, s: SkyState, w: WeatherState) {
      toSun.set(s.sunDir.x, s.sunDir.y, s.sunDir.z);
      toMoon.set(s.moonDir.x, s.moonDir.y, s.moonDir.z);
      const m = momentAt(s.sunElevationDeg);
      // Overcast: grey and darker with cloud cover and rain.
      const grey = Math.min(1, w.cloud * WEATHER_LOOK.overcastGrey * 0.7 + w.rain * WEATHER_LOOK.overcastGrey);
      const dark = w.rain * WEATHER_LOOK.rainDarken + w.fog * 0.1;

      // Sky colours: repainted a few times a second, only when something visibly changed.
      paintTimer += dt;
      if (
        paintTimer > 0.25 &&
        (Math.abs(lastPaint.elevation - s.sunElevationDeg) > 0.15 || Math.abs(lastPaint.grey - grey) > 0.01 || Math.abs(lastPaint.dark - dark) > 0.01)
      ) {
        paintTimer = 0;
        lastPaint = { elevation: s.sunElevationDeg, grey, dark };
        dome.paint(m, toSun, grey, dark);
      }
      const fog = overcast(m.fog, grey * 0.8, dark * 0.7);
      scene.fogColor.set(fog[0], fog[1], fog[2]);
      scene.clearColor.set(fog[0], fog[1], fog[2], 1);
      scene.fogDensity = FOG_DENSITY * (1 + w.fog * WEATHER_LOOK.fogPerFog + w.rain * WEATHER_LOOK.fogPerRain + s.night * 0.35);

      // Ambient sky light.
      hemi.diffuse = col3(overcast(m.hemiSky, grey * 0.6, 0));
      hemi.groundColor = col3(m.hemiGround);
      hemi.intensity = m.hemi * (1 - dark * 0.35);

      // Sun by day, moon by night: the light follows whichever is up.
      const sunUp = s.sunElevationDeg > -1;
      const lightTo = sunUp ? toSun : toMoon;
      sun.direction.set(-lightTo.x, -lightTo.y, -lightTo.z);
      sun.position.copyFrom(sun.direction).scaleInPlace(-200);
      const clearSky = 1 - Math.min(1, w.rain * 0.8 + w.cloud * 0.35 + w.fog * 0.3);
      if (sunUp) {
        sun.diffuse = col3(m.sunColor);
        sun.intensity = m.sun * (0.25 + 0.75 * clearSky);
        sun.specular.set(0.35, 0.32, 0.25);
      } else {
        sun.diffuse.set(0.6, 0.7, 1.0);
        sun.intensity = NIGHT.moonIntensity * s.night * (0.35 + 0.65 * clearSky);
        sun.specular.set(0.08, 0.09, 0.12);
      }
      shadows.darkness = sunUp ? 0.22 + (1 - clearSky) * 0.4 : 0.55;

      carried.position.set(cam.x, cam.y + 0.6, cam.z);
      carried.intensity = NIGHT.playerLight * (1 - s.daylight);
      carried.setEnabled(carried.intensity > 0.01);

      // Sun and moon discs, kept at a fixed distance from the camera.
      sunDisc.mesh.position.copyFrom(cam).addInPlace(toSun.scale(820));
      const sunVisible = Math.min(1, Math.max(0, (s.sunElevationDeg + 2) / 3)) * clearSky;
      sunDisc.mesh.setEnabled(sunVisible > 0.01);
      sunDisc.mat.emissiveColor.set(m.sunDisc[0], m.sunDisc[1], m.sunDisc[2]);
      sunDisc.mat.alpha = sunVisible;
      moonDisc.mesh.position.copyFrom(cam).addInPlace(toMoon.scale(800));
      const moonVisible = Math.min(1, Math.max(0, (toMoon.y + 0.03) * 12)) * (1 - w.rain * 0.85) * (1 - s.daylight * 0.85);
      moonDisc.mesh.setEnabled(moonVisible > 0.01);
      moonDisc.mat.emissiveColor.set(1.05, 1.07, 1.12);
      moonDisc.mat.alpha = moonVisible;

      // Stars: out at night, hidden by cloud and rain.
      stars.mesh.position.copyFrom(cam);
      stars.mat.alpha = s.night * (1 - Math.min(1, w.cloud * 0.75 + w.rain + w.fog * 0.6));
      stars.mesh.setEnabled(stars.mat.alpha > 0.01);

      // Clouds: more of them when it is cloudy, tinted by the time of day, grey in rain.
      const cloudCol = overcast(m.cloud, grey * 0.8, dark * 0.9);
      const shown = (0.3 + w.cloud * 0.7) * CLOUDS.count;
      cloudOrder.forEach((ci, order) => {
        const c = clouds[ci];
        c.mat.emissiveColor.set(cloudCol[0], cloudCol[1], cloudCol[2]);
        const a = Math.min(1, Math.max(0, shown - order));
        // Thinner at night, so moonlit clouds never read as solid blobs.
        c.mat.alpha = a * (1 - s.night * (1 - NIGHT.cloudAlpha));
        c.mesh.setEnabled(a > 0.01);
        c.angle += dt * (0.003 + w.wind * 0.006);
        c.mesh.position.set(cam.x + Math.cos(c.angle) * c.dist, c.height, cam.z + Math.sin(c.angle) * c.dist);
      });

      // Exposure and a heavier vignette at night: dark and a little frightening.
      ip.exposure = m.exposure;
      ip.vignetteWeight = 1.6 + (NIGHT.vignette - 1.6) * s.night;

      // Built-in glow of lit materials follows the light level.
      if (!glowScanned) {
        glowScanned = true;
        for (const mat of scene.materials) {
          // Clouds set their own colour every frame; dimming them here made night clouds near-black.
          if (!(mat instanceof StandardMaterial) || mat.disableLighting || mat.name.startsWith('cloudMat')) continue;
          const e = mat.emissiveColor;
          const fres = mat.emissiveFresnelParameters?.leftColor;
          if (e.r + e.g + e.b > 0 || fres) glowing.push({ mat, base: e.clone(), fresnel: fres?.clone() });
        }
      }
      const level = (0.1 + 0.9 * s.daylight) * (1 - dark * 0.5);
      // Materials' ambient fill is multiplied by this, so it dims at night instead of lighting the grass.
      const amb = (NIGHT.ambient + (1 - NIGHT.ambient) * s.daylight) * (1 - dark * 0.4);
      scene.ambientColor.set(amb, amb, amb * (1 + 0.25 * s.night));
      if (Math.abs(level - glowScale) > 0.003) {
        glowScale = level;
        for (const g of glowing) {
          g.mat.emissiveColor.copyFrom(g.base).scaleInPlace(level);
          if (g.fresnel && g.mat.emissiveFresnelParameters) g.mat.emissiveFresnelParameters.leftColor = g.fresnel.scale(level);
        }
      }

      if (rays) {
        // Full strength looking at the sun on a clear day; nothing at night, in rain or facing away.
        camera.getDirectionToRef(Vector3.Forward(), forward);
        const facing = Vector3.Dot(forward, toSun);
        const k = Math.min(1, Math.max(0, (facing - GOD_RAYS.fadeStart) / (GOD_RAYS.fadeFull - GOD_RAYS.fadeStart)));
        const strength = k * k * (3 - 2 * k) * s.daylight * clearSky * Math.min(1, Math.max(0, s.sunElevationDeg / 4));
        rays.exposure = GOD_RAYS.exposure * strength;
        // Skip the extra occlusion pass entirely when the shafts would be invisible.
        if (strength <= 0.001 && raysAttached) {
          camera.detachPostProcess(rays);
          raysAttached = false;
        } else if (strength > 0.001 && !raysAttached) {
          camera.attachPostProcess(rays);
          raysAttached = true;
        }
      }
    },
  };
}
