/**
 * First-person walking for Phase 1: WASD, mouse look (pointer lock), sprint, jump, following the
 * terrain and bumping into tree trunks and boulders. Keys come from the shared keymap.
 * (Server-checked movement and the character model arrive in Phase 3.)
 */
import { UniversalCamera, Vector3, type Scene } from '@babylonjs/core';
import { actionForCode, type Action } from '../../shared/keymap';
import type { Forest, Prop } from '../../shared/world';

/** A solid circle on the ground the player can't walk through. */
interface Blocker {
  x: number;
  z: number;
  r: number;
}

/** Owns the camera and turns input into movement over the terrain. */
export class PlayerController {
  readonly camera: UniversalCamera;
  /** Pitch (look up/down) in radians. */
  pitch = 0;
  /** Yaw (turn) in radians. */
  yaw: number;
  /** True while Shift-sprinting and moving. */
  sprinting = false;
  /** When false (menus are open) keys and mouse are ignored and the mouse is never captured. */
  enabled = true;
  private held = new Set<Action>();
  private vy = 0;
  private grounded = true;
  private grid = new Map<string, Blocker[]>();
  private readonly cell = 8;

  /**
   * @param scene Target scene.
   * @param canvas Canvas that captures the mouse.
   * @param forest Forest to walk on.
   */
  constructor(
    scene: Scene,
    private canvas: HTMLCanvasElement,
    private forest: Forest,
  ) {
    const P = forest.terrain.tuning.player;
    this.yaw = (P.spawnYawDeg * Math.PI) / 180;
    const y = forest.terrain.heightAt(P.spawnX, P.spawnZ) + P.eyeHeight;
    this.camera = new UniversalCamera('eye', new Vector3(P.spawnX, y, P.spawnZ), scene);
    this.camera.inputs.clear();
    this.camera.fov = 1.05;
    this.camera.minZ = 0.1;
    this.camera.maxZ = 2500;
    this.indexBlockers([...forest.layout.trees, ...forest.layout.rocks]);
    this.bindInput();
    this.applyCamera();
  }

  /** Whether the mouse is captured for looking around. */
  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /**
   * Places the camera directly (used by screenshot/evidence URLs).
   * @param x World x.
   * @param z World z.
   * @param yaw Yaw radians.
   * @param pitch Pitch radians.
   * @param height Optional extra height above eye level.
   */
  teleport(x: number, z: number, yaw: number, pitch: number, height = 0): void {
    const P = this.forest.terrain.tuning.player;
    this.camera.position.set(x, this.forest.terrain.heightAt(x, z) + P.eyeHeight + height, z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.applyCamera();
  }

  /**
   * Advances movement by one frame.
   * @param dt Seconds since the last frame (clamped by the caller).
   */
  update(dt: number): void {
    const P = this.forest.terrain.tuning.player;
    const t = this.forest.terrain;
    let fx = 0;
    let fz = 0;
    if (this.held.has('moveForward')) fz += 1;
    if (this.held.has('moveBack')) fz -= 1;
    if (this.held.has('moveRight')) fx += 1;
    if (this.held.has('moveLeft')) fx -= 1;
    const moving = fx !== 0 || fz !== 0;
    this.sprinting = moving && this.held.has('sprint');
    const speed = this.sprinting ? P.sprintSpeed : P.walkSpeed;
    const pos = this.camera.position;
    if (moving) {
      const len = Math.hypot(fx, fz);
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      const dx = ((fx * cos + fz * sin) / len) * speed * dt;
      const dz = ((-fx * sin + fz * cos) / len) * speed * dt;
      let nx = pos.x + dx;
      let nz = pos.z + dz;
      [nx, nz] = this.resolveBlockers(nx, nz, P.radius);
      // Don't wade into deep pond or river water yet (swimming is a later feature).
      if (t.waterDepth(nx, nz) < 0.7) {
        pos.x = nx;
        pos.z = nz;
      }
      const lim = t.tuning.terrain.size / 2 - 6;
      pos.x = Math.max(-lim, Math.min(lim, pos.x));
      pos.z = Math.max(-lim, Math.min(lim, pos.z));
    }
    const ground = t.heightAt(pos.x, pos.z) + P.eyeHeight;
    if (this.held.has('jump') && this.grounded) {
      this.vy = P.jumpVelocity;
      this.grounded = false;
    }
    this.vy -= P.gravity * dt;
    pos.y += this.vy * dt;
    if (pos.y <= ground) {
      pos.y = ground;
      this.vy = 0;
      this.grounded = true;
    }
    this.applyCamera();
  }

  private applyCamera(): void {
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  private indexBlockers(props: Prop[]): void {
    for (const p of props) {
      const r = p.kind === 'rock' ? 0.85 * p.scale : p.kind === 'pine' ? 0.35 * p.scale : 0.4 * p.scale;
      if (p.kind === 'rock' && p.scale < 0.7) continue;
      const key = `${Math.floor(p.x / this.cell)}:${Math.floor(p.z / this.cell)}`;
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push({ x: p.x, z: p.z, r });
    }
  }

  private resolveBlockers(x: number, z: number, radius: number): [number, number] {
    const ci = Math.floor(x / this.cell);
    const cj = Math.floor(z / this.cell);
    for (let j = cj - 1; j <= cj + 1; j++) {
      for (let i = ci - 1; i <= ci + 1; i++) {
        for (const b of this.grid.get(`${i}:${j}`) ?? []) {
          const dx = x - b.x;
          const dz = z - b.z;
          const d = Math.hypot(dx, dz);
          const min = b.r + radius;
          if (d < min && d > 1e-4) {
            x = b.x + (dx / d) * min;
            z = b.z + (dz / d) * min;
          }
        }
      }
    }
    return [x, z];
  }

  private bindInput(): void {
    window.addEventListener('keydown', (e) => {
      // Typing a name or room code must not walk the player (or swallow the space bar).
      if (!this.enabled || isTextField(e.target)) return;
      const a = actionForCode(e.code);
      if (!a) return;
      if (a === 'inventory' || a === 'jump') e.preventDefault();
      this.held.add(a);
    });
    window.addEventListener('keyup', (e) => {
      const a = actionForCode(e.code);
      if (a) this.held.delete(a);
    });
    window.addEventListener('blur', () => this.held.clear());
    this.canvas.addEventListener('click', () => {
      if (this.enabled && !this.locked) void this.canvas.requestPointerLock();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled || !this.locked) return;
      const sens = 0.0022;
      this.yaw += e.movementX * sens;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + e.movementY * sens));
    });
  }
}

/** True for inputs where the keyboard is being used to type. */
function isTextField(t: EventTarget | null): boolean {
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
}
