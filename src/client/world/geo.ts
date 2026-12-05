/**
 * Tiny helper for building vertex-coloured meshes procedurally (no downloaded models needed yet).
 */
import { Mesh, Vector3, VertexData, type Scene } from '@babylonjs/core';

/** RGB colour as a 3-tuple in linear-ish 0..1 space. */
export type RGB = [number, number, number];

/** Accumulates triangles, normals and vertex colours, then turns them into one mesh. */
export class GeoBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly uvs: number[] = [];
  readonly indices: number[] = [];

  /** Number of vertices added so far. */
  get vertexCount(): number {
    return this.positions.length / 3;
  }

  /**
   * Adds one vertex and returns its index.
   * @param p Position.
   * @param n Normal (will be normalised).
   * @param c Colour.
   * @param u Texture u (defaults to the solid strip used by untextured parts).
   * @param v Texture v.
   */
  vertex(p: Vector3, n: Vector3, c: RGB, u = 0.5, v = 0.01): number {
    const len = n.length() || 1;
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x / len, n.y / len, n.z / len);
    this.colors.push(c[0], c[1], c[2], 1);
    this.uvs.push(u, v);
    return this.vertexCount - 1;
  }

  /**
   * Adds a triangle by vertex indices (counter-clockwise when seen from outside).
   */
  tri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /**
   * Appends existing vertex data, remapping each vertex through `map`.
   * @param vd Source geometry (positions, normals, indices).
   * @param map Returns the final position, normal and colour for each source vertex.
   */
  append(vd: VertexData, map: (p: Vector3, n: Vector3) => { p: Vector3; n: Vector3; c: RGB }): void {
    const base = this.vertexCount;
    const pos = vd.positions!;
    const nor = vd.normals!;
    for (let i = 0; i < pos.length; i += 3) {
      const r = map(new Vector3(pos[i], pos[i + 1], pos[i + 2]), new Vector3(nor[i], nor[i + 1], nor[i + 2]));
      this.vertex(r.p, r.n, r.c);
    }
    const idx = vd.indices!;
    for (let i = 0; i < idx.length; i++) this.indices.push(base + idx[i]);
  }

  /**
   * Creates the mesh.
   * @param name Mesh name.
   * @param scene Target scene.
   */
  build(name: string, scene: Scene): Mesh {
    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = this.normals;
    vd.colors = this.colors;
    vd.uvs = this.uvs;
    vd.indices = this.indices;
    vd.applyToMesh(mesh);
    return mesh;
  }
}

/**
 * Linear blend of two colours.
 * @param a Colour at t = 0.
 * @param b Colour at t = 1.
 * @param t Blend factor.
 */
export function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * Scales a colour's brightness.
 * @param c Colour.
 * @param f Factor.
 */
export function shade(c: RGB, f: number): RGB {
  return [c[0] * f, c[1] * f, c[2] * f];
}
