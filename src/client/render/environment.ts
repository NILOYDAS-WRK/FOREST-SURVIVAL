/**
 * Morning atmosphere: physically based sky, painted clouds, warm sun with soft cascaded shadows,
 * sky/ground ambient light, distance haze and filmic post-processing.
 * (The full day/night cycle and weather arrive in Phase 4.)
 */
import {
  CascadedShadowGenerator,
  Color3,
  Color4,
  CreatePlane,
  DefaultRenderingPipeline,
  DirectionalLight,
  HemisphericLight,
  ImageProcessingConfiguration,
  Mesh,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VolumetricLightScatteringPostProcess,
  type AbstractMesh,
  CreateSphere,
  VertexBuffer,
  type Camera,
} from '@babylonjs/core';
import { createRng } from '../../shared/world';
import { createCloudTexture, createShaftSourceTexture, createSunTexture } from './textures';

/** Cloud layer: how many, how big (metres) and where in the sky. */
const CLOUDS = { brightness: 0.97, count: 22, minWidth: 120, maxWidth: 400, minDist: 450, maxDist: 800, minHeight: 240, maxHeight: 460 };

/**
 * Sun shafts: half-resolution radial blur of an occlusion pass. `fadeStart`/`fadeFull` are the
 * dot product between the view direction and the sun direction where shafts begin / peak.
 */
const GOD_RAYS = { ratio: 0.5, samples: 64, exposure: 0.12, decay: 0.975, weight: 0.5, density: 0.97, fadeStart: 0.35, fadeFull: 0.8, sourceScale: 4.5 };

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
  /** Keeps the sun with the camera, drifts the clouds and fades the sun shafts. */
  update(dt: number, camera: Vector3): void;
}

/**
 * A vertex-coloured gradient sky sphere that follows the camera.
 * @param scene Target scene.
 * @param toSun Unit vector pointing at the sun.
 */
function buildSkyDome(scene: Scene, toSun: Vector3): Mesh {
  const sky = CreateSphere('sky', { diameter: 1800, segments: 40, sideOrientation: Mesh.BACKSIDE }, scene);
  const pos = sky.getVerticesData(VertexBuffer.PositionKind)!;
  const colors: number[] = [];
  const horizon = [0.95, 0.97, 0.98];
  const zenith = [0.42, 0.64, 0.9];
  const warm = [1.0, 0.94, 0.8];
  const dir = new Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    dir.set(pos[i], pos[i + 1], pos[i + 2]).normalize();
    const e = Math.max(0, dir.y);
    // A broad pale band near the horizon (soft haze), deepening to blue overhead.
    const t = Math.pow(Math.min(1, e / 0.85), 0.9);
    const d = Math.max(0, Vector3.Dot(dir, toSun));
    // Only a faint warm tint near the sun; the disc itself is a separate crisp billboard.
    const glow = Math.pow(d, 40) * 0.12;
    for (let c = 0; c < 3; c++) colors.push(horizon[c] + (zenith[c] - horizon[c]) * t + warm[c] * glow);
    colors.push(1);
  }
  sky.setVerticesData(VertexBuffer.ColorKind, colors);
  const mat = new StandardMaterial('skyMat', scene);
  // Unlit: emissive white times the vertex colour gives the gradient as painted.
  mat.disableLighting = true;
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.emissiveColor = new Color3(1, 1, 1);
  mat.specularColor = new Color3(0, 0, 0);
  mat.fogEnabled = false;
  mat.backFaceCulling = false;
  sky.material = mat;
  sky.infiniteDistance = true;
  return sky;
}

/**
 * Builds the sky, sun, ambient light, fog and post-processing.
 * @param scene Target scene.
 * @param camera Main camera (for post-processing).
 */
export function buildEnvironment(scene: Scene, camera: Camera): Environment {
  // About 34 degrees up: low enough that shafts slant through the trunks and crowns.
  const sunDir = new Vector3(-0.55, -0.55, -0.62).normalize();

  scene.clearColor = new Color4(0.62, 0.78, 0.92, 1);
  scene.ambientColor = new Color3(1, 1, 1);

  const hemi = new HemisphericLight('skyLight', new Vector3(0.1, 1, 0.2), scene);
  // Sky fill: blue-grey, so areas the sun can't reach read as cool shade.
  hemi.diffuse = new Color3(0.56, 0.67, 0.86);
  hemi.groundColor = new Color3(0.24, 0.3, 0.17);
  hemi.specular = new Color3(0, 0, 0);
  // Strong enough that dense forest stays readable (moody, not black).
  hemi.intensity = 0.72;

  const sun = new DirectionalLight('sun', sunDir, scene);
  sun.diffuse = new Color3(1.0, 0.9, 0.7);
  sun.specular = new Color3(0.35, 0.32, 0.25);
  sun.intensity = 2.1;
  sun.position = sunDir.scale(-200);

  const shadows = new CascadedShadowGenerator(2048, sun);
  shadows.numCascades = 2;
  shadows.shadowMaxZ = 90;
  shadows.lambda = 0.8;
  shadows.stabilizeCascades = true;
  shadows.filteringQuality = CascadedShadowGenerator.QUALITY_MEDIUM;
  shadows.usePercentageCloserFiltering = true;
  // Shadowed ground keeps a little sun, as if light bounces through the canopy.
  shadows.darkness = 0.22;
  shadows.bias = 0.004;
  shadows.normalBias = 0.02;
  shadows.autoCalcDepthBounds = false;

  // Stylised sky dome: pale near the horizon, soft blue overhead, warm glow around the sun.
  const sky = buildSkyDome(scene, sunDir.scale(-1));
  sky.isPickable = false;
  sky.applyFog = false;

  // A small crisp sun disc, kept at a fixed distance from the camera.
  const toSun = sunDir.scale(-1);
  const sunDisc = CreatePlane('sunDisc', { size: 70 }, scene);
  const sunMat = new StandardMaterial('sunDiscMat', scene);
  const sunTex = createSunTexture(scene);
  sunMat.diffuseTexture = sunTex;
  sunMat.opacityTexture = sunTex;
  // Slightly over-bright so the disc reads hotter than the sky and clouds.
  sunMat.emissiveColor = new Color3(1.3, 1.26, 1.18);
  sunMat.disableLighting = true;
  sunMat.fogEnabled = false;
  sunMat.backFaceCulling = false;
  sunDisc.material = sunMat;
  sunDisc.billboardMode = Mesh.BILLBOARDMODE_ALL;
  sunDisc.isPickable = false;

  // Separate puffy cumulus, high up and at varied sizes, drifting slowly around the camera.
  const rng = createRng(77);
  const clouds: Mesh[] = [];
  for (let i = 0; i < CLOUDS.count; i++) {
    const tex = createCloudTexture(scene, i + 1);
    // Clamp: wrapping made the far edge bleed in as a thin line.
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new StandardMaterial(`cloudMat${i}`, scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    // Below the bloom threshold: bright white after exposure, but crisp (no bloom halo).
    mat.emissiveColor = new Color3(CLOUDS.brightness, CLOUDS.brightness, CLOUDS.brightness);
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
    const a = ((i + rng() * 0.7) / CLOUDS.count) * Math.PI * 2;
    const dist = CLOUDS.minDist + rng() * (CLOUDS.maxDist - CLOUDS.minDist);
    const height = CLOUDS.minHeight + rng() * (CLOUDS.maxHeight - CLOUDS.minHeight);
    plane.metadata = { angle: a, dist, height };
    clouds.push(plane);
  }

  // Blue-green haze that swallows the far forest.
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.0058;
  scene.fogColor = new Color3(0.74, 0.83, 0.88);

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

  // Sun shafts (created on demand, once the forest exists to block the light).
  let rays: VolumetricLightScatteringPostProcess | null = null;
  let raysAttached = false;
  const forward = new Vector3();

  return {
    sky,
    sun,
    shadows,
    pipeline,
    enableGodRays(occluders: AbstractMesh[]) {
      const g = GOD_RAYS;
      rays = new VolumetricLightScatteringPostProcess('sunShafts', g.ratio, camera, sunDisc, g.samples, Texture.BILINEAR_SAMPLINGMODE, scene.getEngine(), false, scene);
      rays.exposure = 0;
      rays.decay = g.decay;
      rays.weight = g.weight;
      rays.density = g.density;
      rays.includedMeshes = [sunDisc, ...occluders];
      // The visible disc is small; a bigger light source in the occlusion pass gives broader shafts.
      // In that pass only, the disc is swapped for a wide soft glow texture and scaled up.
      const pass = rays.getPass();
      const glow = createShaftSourceTexture(scene);
      pass.onBeforeRenderObservable.add(() => {
        sunMat.diffuseTexture = glow;
        sunMat.opacityTexture = glow;
        sunDisc.scaling.setAll(g.sourceScale);
        sunDisc.computeWorldMatrix(true);
      });
      pass.onAfterRenderObservable.add(() => {
        sunMat.diffuseTexture = sunTex;
        sunMat.opacityTexture = sunTex;
        sunDisc.scaling.setAll(1);
        sunDisc.computeWorldMatrix(true);
      });
      raysAttached = true;
    },
    update(dt: number, cam: Vector3) {
      sunDisc.position.copyFrom(cam).addInPlace(toSun.scale(820));
      if (rays) {
        // Full strength looking at the sun, nothing when it is off to the side or behind.
        camera.getDirectionToRef(Vector3.Forward(), forward);
        const facing = Vector3.Dot(forward, toSun);
        const k = Math.min(1, Math.max(0, (facing - GOD_RAYS.fadeStart) / (GOD_RAYS.fadeFull - GOD_RAYS.fadeStart)));
        rays.exposure = GOD_RAYS.exposure * k * k * (3 - 2 * k);
        // Skip the extra occlusion pass entirely when the shafts would be invisible.
        if (k === 0 && raysAttached) {
          camera.detachPostProcess(rays);
          raysAttached = false;
        } else if (k > 0 && !raysAttached) {
          camera.attachPostProcess(rays);
          raysAttached = true;
        }
      }
      for (const c of clouds) {
        const md = c.metadata as { angle: number; dist: number; height: number };
        md.angle += dt * 0.004;
        c.position.set(cam.x + Math.cos(md.angle) * md.dist, md.height, cam.z + Math.sin(md.angle) * md.dist);
      }
    },
  };
}
