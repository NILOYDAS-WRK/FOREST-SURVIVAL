/**
 * Clear turquoise water for the pond and the river. Colour and opacity come from the real water
 * depth at each vertex: a bright foam line at the shore, light see-through turquoise in the
 * shallows and a deeper teal in the middle. Scrolling ripple normals give moving highlights; the
 * pond also reflects the sky and nearby trees (softly blurred), and the river's ripples flow downstream.
 */
import {
  Color3,
  FresnelParameters,
  Mesh,
  MirrorTexture,
  Plane,
  StandardMaterial,
  Texture,
  VertexData,
  type AbstractMesh,
  type Scene,
} from '@babylonjs/core';
import type { Forest } from '../../shared/world';
import { createWaterNormals } from '../render/textures';

type RGBA = [number, number, number, number];

const FOAM: RGBA = [0.95, 0.99, 0.98, 0.95];
const SHALLOW: RGBA = [0.38, 0.84, 0.8, 0.42];
const DEEP: RGBA = [0.04, 0.4, 0.48, 0.9];

/** Depth (m) up to which the water is solid foam, and where the foam has faded into the shallows. */
const FOAM_DEPTH = 0.04;
const SHALLOW_DEPTH = 0.32;

/** World metres per ripple-texture tile. */
const RIPPLE_TILE = 6;

/**
 * Water colour for a depth in metres: foam at the waterline, then shallow, then deep.
 * @param depth Water depth (negative = the vertex is on dry ground just past the shore).
 */
export function waterColorForDepth(depth: number): RGBA {
  const lerp = (a: RGBA, b: RGBA, t: number): RGBA => {
    const k = Math.min(1, Math.max(0, t));
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
  };
  if (depth <= FOAM_DEPTH) return FOAM;
  if (depth < SHALLOW_DEPTH) return lerp(FOAM, SHALLOW, (depth - FOAM_DEPTH) / (SHALLOW_DEPTH - FOAM_DEPTH));
  return lerp(SHALLOW, DEEP, (depth - SHALLOW_DEPTH) / 1.4);
}

/** Shared look for both water bodies: ripple normals, sun glints, fresnel sky tint. */
function waterMaterial(scene: Scene, name: string): { mat: StandardMaterial; ripples: Texture } {
  const ripples = createWaterNormals(scene);
  ripples.level = 0.55;
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = new Color3(1, 1, 1);
  mat.emissiveColor = new Color3(0.16, 0.24, 0.24);
  mat.specularColor = new Color3(1.0, 0.95, 0.85);
  mat.specularPower = 160;
  mat.bumpTexture = ripples;
  mat.backFaceCulling = true;
  // Lighter, sky-tinted surface at grazing angles.
  mat.emissiveFresnelParameters = new FresnelParameters({
    bias: 0.2,
    power: 2.5,
    leftColor: new Color3(0.5, 0.66, 0.74),
    rightColor: new Color3(0, 0, 0),
  });
  return { mat, ripples };
}

/** Handles to the water meshes and their animation. */
export interface WaterView {
  pond: Mesh;
  river: Mesh;
}

/**
 * Builds the pond and river surfaces and starts their ripple animation.
 * @param scene Target scene.
 * @param forest Generated forest (terrain, pond and river data).
 * @param reflected Meshes the pond mirrors (sky, terrain, nearby trees).
 */
export function buildWater(scene: Scene, forest: Forest, reflected: AbstractMesh[]): WaterView {
  const { terrain } = forest;
  const T = terrain.tuning;
  const wl = terrain.waterLevel;

  // Pond: a grid over the basin; quads entirely on dry land, or in the river mouth, are skipped.
  const p = T.pond;
  const half = p.radius * 1.5;
  const step = 0.5;
  const n = Math.ceil((half * 2) / step);
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const wet: boolean[] = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = p.x - half + i * step;
      const z = p.z - half + j * step;
      // Depth against the ground as rendered, so the foam sits exactly on the visible waterline.
      const depth = wl - terrain.gridHeightAt(x, z);
      positions.push(x, wl, z);
      colors.push(...waterColorForDepth(depth));
      uvs.push(x / RIPPLE_TILE, z / RIPPLE_TILE);
      wet.push(depth > -0.05 && terrain.pondDistance(x, z) < 1.15);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + n + 1;
      const d = c + 1;
      if (!(wet[a] || wet[b] || wet[c] || wet[d])) continue;
      indices.push(a, b, c, b, d, c);
    }
  }
  const pond = buildSurface(scene, 'pond', positions, colors, uvs, indices);
  const pondLook = waterMaterial(scene, 'pondMat');
  pondLook.ripples.uScale = 1;
  pondLook.ripples.vScale = 1;
  // Soft, blurred reflection of the sky and the trees around the pond.
  const mirror = new MirrorTexture('pondMirror', 512, scene, true);
  mirror.mirrorPlane = new Plane(0, -1, 0, wl);
  mirror.renderList = reflected;
  mirror.level = 0.55;
  mirror.blurKernel = 12;
  mirror.refreshRate = 2;
  pondLook.mat.reflectionTexture = mirror;
  pondLook.mat.reflectionFresnelParameters = new FresnelParameters({
    bias: 0.12,
    power: 2,
    leftColor: new Color3(1, 1, 1),
    rightColor: new Color3(0.25, 0.25, 0.25),
  });
  pond.material = pondLook.mat;

  // River: a ribbon along the centreline at the local water height, ending where the pond begins.
  const rv = T.river;
  // Dense near both banks, where the foam line is.
  const across = [-1.2, -1.1, -1.04, -0.98, -0.92, -0.85, -0.7, -0.4, 0, 0.4, 0.7, 0.85, 0.92, 0.98, 1.04, 1.1, 1.2];
  const rp: number[] = [];
  const rc: number[] = [];
  const ru: number[] = [];
  const ri: number[] = [];
  const path = terrain.riverPath;
  let rows = 0;
  for (let k = 0; k < path.length; k++) {
    const pt = path[k];
    if (terrain.pondDistance(pt.x, pt.z) < 1.1) break;
    const a = path[Math.max(0, k - 1)];
    const b = path[Math.min(path.length - 1, k + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    for (const f of across) {
      const x = pt.x + nx * f * rv.halfWidth;
      const z = pt.z + nz * f * rv.halfWidth;
      rp.push(x, pt.level, z);
      rc.push(...waterColorForDepth(pt.level - terrain.gridHeightAt(x, z)));
      ru.push((f * rv.halfWidth) / RIPPLE_TILE, pt.s / RIPPLE_TILE);
    }
    if (rows > 0) {
      const w = across.length;
      const r0 = (rows - 1) * w;
      const r1 = rows * w;
      for (let c = 0; c < w - 1; c++) ri.push(r0 + c, r1 + c, r0 + c + 1, r0 + c + 1, r1 + c, r1 + c + 1);
    }
    rows++;
  }
  const river = buildSurface(scene, 'river', rp, rc, ru, ri);
  const riverLook = waterMaterial(scene, 'riverMat');
  river.material = riverLook.mat;

  // Animate: the pond ripples drift gently; the river's ripples run downstream (v grows downstream).
  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    pondLook.ripples.uOffset += dt * 0.015;
    pondLook.ripples.vOffset += dt * 0.01;
    riverLook.ripples.vOffset -= (dt * rv.flowSpeed) / RIPPLE_TILE;
  });
  return { pond, river };
}

/** Makes an unpickable, vertex-coloured, see-through surface mesh. */
function buildSurface(scene: Scene, name: string, positions: number[], colors: number[], uvs: number[], indices: number[]): Mesh {
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.colors = colors;
  vd.uvs = uvs;
  vd.normals = normals;
  vd.indices = indices;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  mesh.hasVertexAlpha = true;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  return mesh;
}
