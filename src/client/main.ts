/**
 * Client entry point: picks WebGPU (falls back to WebGL2), builds the forest, and runs the loop.
 *
 * URL options for testing:
 *  - `?gl=1`   force WebGL2
 *  - `?cam=x,z,yawDeg,pitchDeg[,height]`   start the camera at a fixed view
 *  - `?clean=1` hide the HUD (evidence screenshots)
 *  - `?offline=1` don't connect to the server
 */
import { Engine, Scene, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';
import { generateForest } from '../shared/world';
import { PlayerController } from './player/PlayerController';
import { buildEnvironment } from './render/environment';
import { WindPlugin } from './render/WindPlugin';
import { buildForestView } from './world/ForestView';
import { Hud } from './ui/Hud';
import { connect, type Connection } from './net/connection';

async function createEngine(canvas: HTMLCanvasElement, forceGL: boolean): Promise<{ engine: AbstractEngine; name: string }> {
  if (!forceGL && (await WebGPUEngine.IsSupportedAsync)) {
    try {
      const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: false });
      await engine.initAsync();
      return { engine, name: 'WebGPU' };
    } catch (err) {
      console.warn('WebGPU failed, falling back to WebGL2', err);
    }
  }
  return { engine: new Engine(canvas, true, { stencil: true }, true), name: 'WebGL2' };
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const { engine, name } = await createEngine(canvas, params.has('gl'));
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true;

  const forest = generateForest();
  const player = new PlayerController(scene, canvas, forest);
  const env = buildEnvironment(scene, player.camera);
  const view = buildForestView(scene, forest, env.sky);
  for (const m of view.shadowCasters) env.shadows.addShadowCaster(m, false);
  env.enableGodRays(view.occluders);

  const cam = params.get('cam');
  if (cam) {
    const [x, z, yaw, pitch, h] = cam.split(',').map(Number);
    player.teleport(x, z, (yaw * Math.PI) / 180, (pitch * Math.PI) / 180, h || 0);
  }

  const hud = new Hud(document.getElementById('hud')!);
  if (params.has('clean')) hud.hideAll();
  const conn: Connection = { status: params.has('offline') ? 'offline (test)' : 'connecting…' };
  if (!params.has('offline')) void connect(conn);

  let poseTimer = 0;
  let frames = 0;
  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    WindPlugin.time += dt;
    player.update(dt);
    const p = player.camera.position;
    view.update(p);
    env.update(dt, p);
    poseTimer += dt;
    if (conn.room && poseTimer > 0.1) {
      poseTimer = 0;
      conn.room.send('pose', { x: p.x, y: p.y, z: p.z, yaw: player.yaw });
    }
    hud.update({ fps: engine.getFps(), renderer: name, server: conn.status, locked: player.locked });
    frames++;
    if (frames === 90) (window as unknown as { __forestReady: boolean }).__forestReady = true;
  });

  engine.runRenderLoop(() => scene.render());
  window.addEventListener('resize', () => engine.resize());
  (window as unknown as { __forest: unknown }).__forest = { scene, engine, forest, player };
}

void main();
