/**
 * Rain around the camera (design doc §6): falling streaks blown by the wind, and small splashes
 * on the ground (or the water surface) near the player. Both scale with the rain strength and
 * cost nothing when it is dry.
 */
import { Color4, ParticleSystem, Vector3, type Scene } from '@babylonjs/core';
import type { Terrain } from '../../shared/world';
import { createRainTexture, createSplashTexture } from './textures';

/** Rain look and cost. */
const RAIN = {
  /** Streaks and splashes per second at full rain. */
  dropsPerSec: 5200,
  splashesPerSec: 1100,
  capacity: 6000,
  splashCapacity: 700,
  /** Box around the camera where drops start, metres. */
  radius: 24,
  topMin: 14,
  topMax: 20,
  fallSpeed: 24,
  /** Splashes appear within this distance. */
  splashRadius: 11,
};

/** Rain streaks and splashes that follow the camera. */
export class Rain {
  private drops: ParticleSystem;
  private splashes: ParticleSystem;
  private origin = new Vector3();

  /**
   * @param scene Target scene.
   * @param terrain For splash heights.
   */
  constructor(scene: Scene, private terrain: Terrain) {
    const d = new ParticleSystem('rain', RAIN.capacity, scene);
    d.particleTexture = createRainTexture(scene);
    d.emitter = this.origin;
    d.minEmitBox = new Vector3(-RAIN.radius, RAIN.topMin, -RAIN.radius);
    d.maxEmitBox = new Vector3(RAIN.radius, RAIN.topMax, RAIN.radius);
    d.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    d.minSize = 1;
    d.maxSize = 1;
    d.minScaleX = 0.025;
    d.maxScaleX = 0.04;
    d.minScaleY = 0.55;
    d.maxScaleY = 0.9;
    d.minLifeTime = 0.85;
    d.maxLifeTime = 0.95;
    d.minEmitPower = 1;
    d.maxEmitPower = 1;
    d.color1 = new Color4(0.78, 0.83, 0.9, 0.6);
    d.color2 = new Color4(0.7, 0.76, 0.85, 0.45);
    d.colorDead = new Color4(0.7, 0.76, 0.85, 0.2);
    d.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    d.emitRate = 0;
    d.updateSpeed = 1 / 60;
    d.start();
    this.drops = d;

    const s = new ParticleSystem('rainSplash', RAIN.splashCapacity, scene);
    s.particleTexture = createSplashTexture(scene);
    s.emitter = this.origin;
    // Each splash lands on the real ground (or water) height at a random spot near the player.
    s.startPositionFunction = (_world, pos) => {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * RAIN.splashRadius;
      const x = this.origin.x + Math.cos(a) * r;
      const z = this.origin.z + Math.sin(a) * r;
      const ground = Math.max(this.terrain.heightAt(x, z), this.terrain.waterSurfaceAt(x, z));
      pos.set(x, ground + 0.04, z);
    };
    s.billboardMode = ParticleSystem.BILLBOARDMODE_Y;
    s.minLifeTime = 0.18;
    s.maxLifeTime = 0.28;
    // Size gradients are absolute sizes in metres (they replace minSize/maxSize).
    s.addSizeGradient(0, 0.06, 0.09);
    s.addSizeGradient(1, 0.14, 0.2);
    s.minScaleY = 0.8;
    s.maxScaleY = 1;
    s.minEmitPower = 0;
    s.maxEmitPower = 0;
    s.color1 = new Color4(0.85, 0.9, 0.95, 0.55);
    s.color2 = new Color4(0.8, 0.85, 0.92, 0.4);
    s.colorDead = new Color4(0.8, 0.85, 0.92, 0);
    s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    s.emitRate = 0;
    s.updateSpeed = 1 / 60;
    s.start();
    this.splashes = s;
  }

  /**
   * Follows the camera and sets how hard it rains.
   * @param camera Camera position.
   * @param rain Rain strength 0..1.
   * @param windX Wind direction x (unit).
   * @param windZ Wind direction z (unit).
   * @param wind Wind strength 0..1.
   * @param light 0..1 brightness (rain is darker at night).
   */
  update(camera: Vector3, rain: number, windX: number, windZ: number, wind: number, light: number): void {
    this.origin.copyFrom(camera);
    const on = rain > 0.02;
    this.drops.emitRate = on ? RAIN.dropsPerSec * rain : 0;
    this.splashes.emitRate = on ? RAIN.splashesPerSec * rain : 0;
    // Slanted by the wind; the drops start a little upwind so the slant stays over the player.
    const drift = 2 + wind * 6;
    this.drops.direction1.set(windX * drift, -RAIN.fallSpeed, windZ * drift);
    this.drops.direction2.set(windX * drift * 1.3, -RAIN.fallSpeed * 1.1, windZ * drift * 1.3);
    const up = -drift * 0.4;
    this.drops.minEmitBox.set(-RAIN.radius + windX * up, RAIN.topMin, -RAIN.radius + windZ * up);
    this.drops.maxEmitBox.set(RAIN.radius + windX * up, RAIN.topMax, RAIN.radius + windZ * up);
    const b = 0.35 + 0.65 * light;
    this.drops.color1.set(0.78 * b, 0.83 * b, 0.9 * b, 0.6);
    this.drops.color2.set(0.7 * b, 0.76 * b, 0.85 * b, 0.45);
    this.splashes.color1.set(0.85 * b, 0.9 * b, 0.95 * b, 0.55);
    this.splashes.color2.set(0.8 * b, 0.85 * b, 0.92 * b, 0.4);
  }
}
