/**
 * Other players in the forest. Phase 2 stand-in: a body in the player's colour, a face visor
 * showing which way they look, and their name above the head (design doc §5, §18). Positions
 * arrive about 10 times a second and are smoothed so movement looks continuous. The rigged
 * character model and animations replace this body in a later phase.
 */
import {
  Color3,
  CreateBox,
  CreateCapsule,
  CreatePlane,
  CreateSphere,
  DynamicTexture,
  Mesh,
  StandardMaterial,
  TransformNode,
  type Scene,
} from '@babylonjs/core';
import type { PlayerView } from '../net/session';

/** Eye height above the feet, matching the local player (see forest.json `player.eyeHeight`). */
interface AvatarOptions {
  eyeHeight: number;
  /** How quickly the drawn position catches up with the latest network position (per second). */
  smoothing: number;
}

interface Avatar {
  root: TransformNode;
  meshes: Mesh[];
  label: Mesh;
  name: string;
  color: string;
  yaw: number;
  seen: boolean;
}

/** Draws every other connected player. */
export class RemotePlayers {
  private avatars = new Map<string, Avatar>();

  /**
   * @param scene Target scene.
   * @param options Eye height and smoothing.
   * @param onMeshes Called with new meshes (e.g. to register them as shadow casters).
   */
  constructor(
    private scene: Scene,
    private options: AvatarOptions,
    private onMeshes: (meshes: Mesh[]) => void = () => {},
  ) {}

  /** How many avatars are currently drawn (for tests and the HUD). */
  get count(): number {
    return this.avatars.size;
  }

  /**
   * Matches the avatars to the room's players and moves them toward their latest positions.
   * @param players Everyone in the room.
   * @param selfId Our own session id (never drawn).
   * @param dt Seconds since the last frame.
   */
  update(players: readonly PlayerView[], selfId: string, dt: number): void {
    for (const a of this.avatars.values()) a.seen = false;
    for (const p of players) {
      if (p.id === selfId || !p.connected) continue;
      let a = this.avatars.get(p.id);
      if (!a || a.name !== p.name || a.color !== p.color) {
        if (a) this.dispose(p.id);
        a = this.build(p);
        this.avatars.set(p.id, a);
        a.root.position.set(p.x, p.y - this.options.eyeHeight, p.z);
        a.yaw = p.yaw;
      }
      a.seen = true;
      const k = 1 - Math.exp(-this.options.smoothing * dt);
      const pos = a.root.position;
      pos.x += (p.x - pos.x) * k;
      pos.y += (p.y - this.options.eyeHeight - pos.y) * k;
      pos.z += (p.z - pos.z) * k;
      // Turn the short way round.
      let d = p.yaw - a.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      a.yaw += d * k;
      a.root.rotation.y = a.yaw;
    }
    for (const [id, a] of this.avatars) if (!a.seen) this.dispose(id);
  }

  /** Removes every avatar (after leaving a room). */
  clear(): void {
    for (const id of [...this.avatars.keys()]) this.dispose(id);
  }

  private dispose(id: string): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.root.dispose(false, true);
    this.avatars.delete(id);
  }

  private build(p: PlayerView): Avatar {
    const s = this.scene;
    const root = new TransformNode(`avatar-${p.id}`, s);
    const color = Color3.FromHexString(p.color);
    const bodyMat = new StandardMaterial(`avatarBody-${p.id}`, s);
    bodyMat.diffuseColor = color;
    bodyMat.specularColor = new Color3(0.1, 0.1, 0.1);
    const skinMat = new StandardMaterial(`avatarSkin-${p.id}`, s);
    skinMat.diffuseColor = new Color3(0.93, 0.78, 0.64);
    skinMat.specularColor = new Color3(0.05, 0.05, 0.05);
    const visorMat = new StandardMaterial(`avatarVisor-${p.id}`, s);
    visorMat.diffuseColor = new Color3(0.12, 0.14, 0.16);

    const h = this.options.eyeHeight;
    // Body up to the neck, head centred just below eye height.
    const body = CreateCapsule(`avatarTorso-${p.id}`, { height: h * 0.9, radius: 0.27, tessellation: 12 }, s);
    body.position.y = h * 0.45;
    body.material = bodyMat;
    const head = CreateSphere(`avatarHead-${p.id}`, { diameter: 0.34, segments: 10 }, s);
    head.position.y = h - 0.08;
    head.material = skinMat;
    // Dark band across the eyes, on the side the player is facing (+z is forward at yaw 0).
    const visor = CreateBox(`avatarVisor-${p.id}`, { width: 0.26, height: 0.08, depth: 0.06 }, s);
    visor.position.set(0, h - 0.06, 0.15);
    visor.material = visorMat;
    for (const m of [body, head, visor]) {
      m.parent = root;
      m.isPickable = false;
      m.receiveShadows = true;
    }
    const label = this.buildLabel(p);
    label.parent = root;
    label.position.y = h + 0.36;
    this.onMeshes([body, head]);
    return { root, meshes: [body, head, visor], label, name: p.name, color: p.color, yaw: p.yaw, seen: true };
  }

  /** Name tag that always faces the camera. */
  private buildLabel(p: PlayerView): Mesh {
    const s = this.scene;
    const w = 512;
    const hgt = 128;
    const tex = new DynamicTexture(`avatarName-${p.id}`, { width: w, height: hgt }, s, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, w, hgt);
    ctx.font = '600 56px system-ui, -apple-system, Segoe UI, sans-serif';
    // Pill: [padding][colour dot][gap][name][padding].
    const pad = 30;
    const dot = 22;
    const gap = 14;
    const textW = Math.min(ctx.measureText(p.name).width, w - 2 * pad - dot - gap - 20);
    const tw = pad + dot + gap + textW + pad;
    const left = (w - tw) / 2;
    ctx.fillStyle = 'rgba(10, 22, 14, 0.6)';
    ctx.beginPath();
    ctx.roundRect(left, 22, tw, 84, 42);
    ctx.fill();
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(left + pad + dot / 2, 64, dot / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.name, left + pad + dot + gap, 66, textW);
    tex.update();
    const mat = new StandardMaterial(`avatarNameMat-${p.id}`, s);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(1, 1, 1);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    const plane = CreatePlane(`avatarLabel-${p.id}`, { width: 1.6, height: 0.4 }, s);
    plane.material = mat;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    return plane;
  }
}
