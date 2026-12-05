/**
 * Turns the shared forest data into Babylon meshes: terrain, trees, rocks, bushes, flowers,
 * streaming grass, and the pond.
 */
import {
  Color3,
  Material,
  Matrix,
  Mesh,
  Quaternion,
  StandardMaterial,
  Vector2,
  Vector3,
  VertexData,
  CreateDisc,
  type AbstractMesh,
  type Scene,
} from '@babylonjs/core';
import { createRng, fbm, smoothstep, type Forest, type Prop } from '../../shared/world';
import { WindPlugin, type WindSettings } from '../render/WindPlugin';
import { createGroundDetail, createPineBranchTexture } from '../render/textures';
import { buildWater } from './water';
import { mix, type RGB } from './geo';
import { buildBroadleaf, buildBush, buildFlower, buildGrassClump, buildPine, buildPineCards, buildRock } from './props';

/**
 * Gives `target` its own copy of `source`'s geometry. Thin-instance buffers live on the geometry,
 * so meshes must not share one.
 */
function copyGeometry(source: Mesh, target: Mesh): void {
  let vd = source.metadata?.vd as VertexData | undefined;
  if (!vd) {
    vd = VertexData.ExtractFromMesh(source);
    source.metadata = { ...(source.metadata ?? {}), vd };
  }
  vd.applyToMesh(target);
}

/** Size of a prop sector in metres. Each sector is one draw call per mesh variant, culled on its own. */
const SECTOR = 48;

/** The built forest: meshes that cast shadows and the per-frame update. */
export interface ForestView {
  /** Meshes that should cast sun shadows. */
  shadowCasters: AbstractMesh[];
  /** Meshes that should receive shadows. */
  shadowReceivers: AbstractMesh[];
  /** Meshes the pond should reflect. */
  reflected: AbstractMesh[];
  /** Solid meshes that block sunlight for the sun shafts (terrain, trees, rocks). */
  occluders: AbstractMesh[];
  /** Call once per frame with the camera position. */
  update(camera: Vector3): void;
}

/** Soft, slightly cool ambient light shared by terrain and props. */
const FOREST_AMBIENT = new Color3(0.24, 0.26, 0.27);

/** Creates a vertex-coloured, non-shiny material, optionally swaying in the wind. */
function propMaterial(scene: Scene, name: string, wind?: WindSettings, twoSided = false): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = new Color3(1, 1, 1);
  m.specularColor = new Color3(0, 0, 0);
  // Ambient fill (scene.ambientColor is white): keeps shaded forest readable instead of black.
  m.ambientColor = FOREST_AMBIENT;
  m.backFaceCulling = !twoSided;
  if (wind) new WindPlugin(m, wind);
  return m;
}

/** Builds the terrain mesh with vertex colours for grass, forest floor, shore and rock. */
function buildTerrain(scene: Scene, forest: Forest): Mesh {
  const { terrain } = forest;
  const T = terrain.tuning.terrain;
  const n = T.subdivisions;
  const step = T.size / n;
  const half = T.size / 2;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const seed = terrain.tuning.seed;
  const lush: RGB = [0.42, 0.6, 0.12];
  const yellow: RGB = [0.56, 0.7, 0.16];
  // Forest floor: mossy green, light enough to read clearly in canopy shade.
  const floor: RGB = [0.3, 0.4, 0.15];
  const dirt: RGB = [0.42, 0.32, 0.21];
  const sand: RGB = [0.62, 0.56, 0.4];
  const deep: RGB = [0.14, 0.3, 0.28];
  const rock: RGB = [0.4, 0.42, 0.42];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = -half + i * step;
      const z = -half + j * step;
      const y = terrain.heightAt(x, z);
      positions.push(x, y, z);
      uvs.push(x / 8, z / 8);
      const g = terrain.grassDensity(x, z);
      const patch = fbm(x * 0.05, z * 0.05, seed + 61, 3);
      let c = mix(lush, yellow, smoothstep(0.45, 0.75, patch));
      c = mix(floor, c, smoothstep(0.05, 0.6, g));
      c = mix(c, dirt, terrain.dirtFactor(x, z));
      c = mix(c, rock, smoothstep(0.9, 1.4, terrain.slopeAt(x, z)));
      // Shore and water bed: sandy in the shallows so clear water reads turquoise, darker in the deep.
      const ws = terrain.waterSurfaceAt(x, z);
      if (y < ws + 0.35) c = mix(sand, c, smoothstep(ws - 0.1, ws + 0.35, y));
      if (y < ws) c = mix(sand, deep, smoothstep(ws - 0.2, ws - 1.6, y));
      colors.push(c[0], c[1], c[2], 1);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + n + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.colors = colors;
  vd.uvs = uvs;
  const mesh = new Mesh('terrain', scene);
  vd.applyToMesh(mesh);
  const mat = new StandardMaterial('terrainMat', scene);
  mat.diffuseTexture = createGroundDetail(scene);
  mat.specularColor = new Color3(0, 0, 0);
  mat.ambientColor = FOREST_AMBIENT;
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

/**
 * Places props as thin instances, one mesh per (variant, sector) so off-screen sectors are culled.
 * @returns The created meshes.
 */
function instanceProps(
  scene: Scene,
  name: string,
  sources: Mesh[],
  props: Prop[],
  material: StandardMaterial,
  colorJitter: number,
  sector = SECTOR,
): Mesh[] {
  const groups = new Map<string, Prop[]>();
  for (const p of props) {
    const key = `${p.variant % sources.length}:${Math.floor(p.x / sector)}:${Math.floor(p.z / sector)}`;
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(p);
  }
  const meshes: Mesh[] = [];
  const rng = createRng(name.length * 977);
  for (const [key, list] of groups) {
    const variant = Number(key.split(':')[0]);
    const mesh = new Mesh(`${name}_${key}`, scene);
    copyGeometry(sources[variant], mesh);
    mesh.material = material;
    mesh.isPickable = false;
    const matrices = new Float32Array(list.length * 16);
    const colors = new Float32Array(list.length * 4);
    const m = new Matrix();
    list.forEach((p, i) => {
      Matrix.ComposeToRef(
        new Vector3(p.scale, p.scale, p.scale),
        Quaternion.RotationYawPitchRoll(p.yaw, p.tiltX ?? 0, p.tiltZ ?? 0),
        new Vector3(p.x, p.y, p.z),
        m,
      );
      m.copyToArray(matrices, i * 16);
      const k = 1 - colorJitter / 2 + rng() * colorJitter;
      colors.set([k, k * (0.97 + rng() * 0.06), k, 1], i * 4);
    });
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
    mesh.thinInstanceSetBuffer('color', colors, 4, true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    mesh.freezeWorldMatrix();
    meshes.push(mesh);
  }
  for (const s of sources) s.setEnabled(false);
  return meshes;
}

/** Streams grass chunks around the camera, thinning them out with distance. */
class GrassField {
  private chunks = new Map<string, Mesh>();
  private source: Mesh;
  private material: StandardMaterial;

  /** Rocks indexed by 8 m cell, so grass doesn't grow through boulders. */
  private rockGrid = new Map<string, Prop[]>();

  constructor(
    private scene: Scene,
    private forest: Forest,
  ) {
    for (const r of forest.layout.rocks) {
      const key = `${Math.floor(r.x / 8)}:${Math.floor(r.z / 8)}`;
      let list = this.rockGrid.get(key);
      if (!list) this.rockGrid.set(key, (list = []));
      list.push(r);
    }
    const g = forest.terrain.tuning.grass;
    this.source = buildGrassClump(scene, g.bladesPerClump, g.bladeHeight);
    this.source.setEnabled(false);
    this.material = propMaterial(
      scene,
      'grassMat',
      { strength: forest.terrain.tuning.wind.strength, frequency: forest.terrain.tuning.wind.frequency, heightRef: g.bladeHeight, stiffness: 1.6, flutter: 0.02 },
      true,
    );
  }

  /** All grass meshes currently alive (for shadow receiving). */
  get meshes(): Mesh[] {
    return [...this.chunks.values()];
  }

  /** Creates, thins and removes chunks for the current camera position. */
  update(cam: Vector3, onCreate: (m: Mesh) => void): void {
    const g = this.forest.terrain.tuning.grass;
    const cs = g.chunkSize;
    const r = g.viewRadius;
    const ci = Math.floor(cam.x / cs);
    const cj = Math.floor(cam.z / cs);
    const span = Math.ceil(r / cs);
    let built = 0;
    const wanted: Array<[number, number, number]> = [];
    for (let j = cj - span; j <= cj + span; j++) {
      for (let i = ci - span; i <= ci + span; i++) {
        const cx = (i + 0.5) * cs;
        const cz = (j + 0.5) * cs;
        const d = Math.hypot(cx - cam.x, cz - cam.z);
        if (d < r + cs * 0.7) wanted.push([i, j, d]);
      }
    }
    wanted.sort((a, b) => a[2] - b[2]);
    const keep = new Set<string>();
    for (const [i, j, d] of wanted) {
      const key = `${i}:${j}`;
      keep.add(key);
      let mesh = this.chunks.get(key);
      if (!mesh) {
        if (built >= 6) continue;
        mesh = this.buildChunk(i, j);
        built++;
        this.chunks.set(key, mesh);
        onCreate(mesh);
      }
      const full = g.fullDensityRadius;
      const lod = d <= full ? 1 : Math.max(0.12, 1 - ((d - full) / (r - full)) * 0.88);
      const total = mesh.metadata.total as number;
      mesh.thinInstanceCount = Math.floor(total * lod);
    }
    for (const [key, mesh] of this.chunks) {
      if (!keep.has(key)) {
        mesh.dispose();
        this.chunks.delete(key);
      }
    }
  }

  private insideRock(x: number, z: number): boolean {
    const ci = Math.floor(x / 8);
    const cj = Math.floor(z / 8);
    for (let j = cj - 1; j <= cj + 1; j++) {
      for (let i = ci - 1; i <= ci + 1; i++) {
        for (const r of this.rockGrid.get(`${i}:${j}`) ?? []) {
          if (Math.hypot(x - r.x, z - r.z) < r.scale * (r.variant % 2 ? 1.05 : 0.85)) return true;
        }
      }
    }
    return false;
  }

  private buildChunk(i: number, j: number): Mesh {
    const { terrain } = this.forest;
    const g = terrain.tuning.grass;
    const cs = g.chunkSize;
    const rng = createRng(((i * 73856093) ^ (j * 19349663) ^ terrain.tuning.seed) >>> 0);
    const tries = Math.floor(cs * cs * g.clumpsPerSqm);
    const matrices: number[] = [];
    const colors: number[] = [];
    const m = new Matrix();
    const seed = terrain.tuning.seed;
    for (let k = 0; k < tries; k++) {
      const x = (i + rng()) * cs;
      const z = (j + rng()) * cs;
      const dens = terrain.grassDensity(x, z);
      if (rng() > dens || this.insideRock(x, z)) continue;
      const y = terrain.heightAt(x, z) - 0.03;
      const s = 0.75 + rng() * 0.55;
      const h = s * (0.8 + dens * 0.4);
      Matrix.ComposeToRef(new Vector3(s, h, s), Quaternion.RotationYawPitchRoll(rng() * 6.283, 0, 0), new Vector3(x, y, z), m);
      for (let q = 0; q < 16; q++) matrices.push(m.m[q]);
      const patch = fbm(x * 0.06, z * 0.06, seed + 61, 2);
      const warm = smoothstep(0.45, 0.75, patch);
      const b = 0.85 + rng() * 0.3;
      colors.push(b * (1 + warm * 0.25), b * (1 + warm * 0.05), b * (0.9 - warm * 0.2), 1);
    }
    const mesh = new Mesh(`grass_${i}_${j}`, this.scene);
    copyGeometry(this.source, mesh);
    mesh.material = this.material;
    mesh.isPickable = false;
    const count = matrices.length / 16;
    mesh.metadata = { total: count };
    if (count > 0) {
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);
      mesh.thinInstanceSetBuffer('color', new Float32Array(colors), 4, true);
      mesh.thinInstanceRefreshBoundingInfo(false);
    } else {
      mesh.setEnabled(false);
    }
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

/**
 * Builds every visible part of the forest.
 * @param scene Target scene.
 * @param forest Generated forest data.
 * @param sky Sky mesh the pond should reflect.
 */
export function buildForestView(scene: Scene, forest: Forest, sky: AbstractMesh): ForestView {
  const T = forest.terrain.tuning;
  const terrainMesh = buildTerrain(scene, forest);
  const wind = T.wind;
  WindPlugin.global = { directionX: wind.directionX, directionZ: wind.directionZ, gustScale: wind.gustScale, gustSpeed: wind.gustSpeed, intensity: 1 };

  // Gentle: tall pines barely sway, so they read as upright.
  const pineWind = { strength: 0.16, frequency: 0.8, heightRef: 17, stiffness: 2.4, flutter: 0.015 };
  const pineMat = propMaterial(scene, 'pineMat', pineWind);
  // Near pines: alpha-tested needle cards, drawn from both sides.
  const pineCardMat = propMaterial(scene, 'pineCardMat', { ...pineWind, flutter: 0.035 }, true);
  pineCardMat.diffuseTexture = createPineBranchTexture(scene);
  pineCardMat.transparencyMode = Material.MATERIAL_ALPHATEST;
  pineCardMat.alphaCutOff = 0.45;
  // Required in Babylon 9: with a transparency mode set, the alpha test only sees the texture's
  // alpha when this is on. Without it every card renders as a solid quad.
  pineCardMat.useAlphaFromDiffuseTexture = true;
  // Teal bounce light so shaded and backlit pines read as deep green, not black.
  for (const m of [pineMat, pineCardMat]) m.emissiveColor = new Color3(0.07, 0.13, 0.11);
  const leafMat = propMaterial(scene, 'leafMat', { strength: 0.3, frequency: 1.1, heightRef: 9, stiffness: 2.0, flutter: 0.05 });
  const rockMat = propMaterial(scene, 'rockMat');
  rockMat.specularColor = new Color3(0.06, 0.06, 0.06);
  // Soft bounce light so rocks facing away from the sun stay light grey, not navy.
  rockMat.emissiveColor = new Color3(0.1, 0.1, 0.11);
  const bushMat = propMaterial(scene, 'bushMat', { strength: 0.07, frequency: 1.4, heightRef: 1.2, stiffness: 1.5, flutter: 0.03 });
  const flowerMat = propMaterial(scene, 'flowerMat', { strength: 0.1, frequency: 1.6, heightRef: 0.3, stiffness: 1.5, flutter: 0.01 }, true);
  flowerMat.emissiveColor = new Color3(0.15, 0.15, 0.12);

  const variants = [0, 1, 2, 3];
  const pineProps = forest.layout.trees.filter((t) => t.kind === 'pine');
  const pines = instanceProps(scene, 'pines', variants.map((v) => buildPine(scene, v)), pineProps, pineMat, 0.25);
  const pinesNear = instanceProps(scene, 'pinesNear', variants.map((v) => buildPineCards(scene, v)), pineProps, pineCardMat, 0.25);
  // Same props and grouping, so pines[i] and pinesNear[i] cover the same sector.
  const pineLods = pines.map((far, i) => ({ far, near: pinesNear[i], center: far.getBoundingInfo().boundingBox.centerWorld.clone() }));
  const NEAR_LOD = 70;
  const DRAW_DISTANCE = 300;
  const leafy = instanceProps(scene, 'broadleaf', variants.map((v) => buildBroadleaf(scene, v)), forest.layout.trees.filter((t) => t.kind === 'broadleaf'), leafMat, 0.3);
  const rocks = instanceProps(scene, 'rocks', variants.map((v) => buildRock(scene, v)), forest.layout.rocks, rockMat, 0.2, SECTOR * 2);
  const bushes = instanceProps(scene, 'bushes', variants.map((v) => buildBush(scene, v)), forest.layout.bushes, bushMat, 0.3, SECTOR * 2);
  const flowers = instanceProps(scene, 'flowers', [buildFlower(scene, 0), buildFlower(scene, 1)], forest.layout.flowers, flowerMat, 0.1, SECTOR * 2);

  // Pond and river: clear turquoise water; the pond mirrors the sky and the trees around it.
  const p = T.pond;
  const nearPond = (m: Mesh) => {
    const c = m.getBoundingInfo().boundingBox.centerWorld;
    return Math.hypot(c.x - p.x, c.z - p.z) < 90;
  };
  const water = buildWater(scene, forest, [sky, terrainMesh, ...[...pines, ...pinesNear, ...leafy, ...rocks].filter(nearPond)]);

  const grass = new GrassField(scene, forest);
  const receivers: AbstractMesh[] = [terrainMesh];
  const view: ForestView = {
    shadowCasters: [...pines, ...pinesNear, ...leafy, ...rocks, ...bushes],
    shadowReceivers: receivers,
    reflected: [sky, terrainMesh],
    occluders: [terrainMesh, ...pines, ...pinesNear, ...leafy, ...rocks],
    update(camera: Vector3) {
      grass.update(camera, (m) => {
        m.receiveShadows = true;
      });
      // Pines: needle cards up close, solid tiers further out, nothing past the haze.
      for (const l of pineLods) {
        const d = Math.hypot(l.center.x - camera.x, l.center.z - camera.z);
        l.near.setEnabled(d < NEAR_LOD);
        l.far.setEnabled(d >= NEAR_LOD && d < DRAW_DISTANCE);
      }
      for (const m of [...leafy, ...rocks, ...bushes, ...flowers]) {
        const c = m.getBoundingInfo().boundingBox.centerWorld;
        m.setEnabled(Math.hypot(c.x - camera.x, c.z - camera.z) < DRAW_DISTANCE);
      }
    },
  };
  for (const m of [...pines, ...pinesNear, ...leafy, ...rocks, ...bushes, ...flowers]) {
    m.receiveShadows = true;
    receivers.push(m);
  }
  terrainMesh.receiveShadows = true;
  return view;
}
