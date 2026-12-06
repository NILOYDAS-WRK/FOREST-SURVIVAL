/**
 * Client entry point: picks WebGPU (falls back to WebGL2), builds the forest, and runs the loop.
 *
 * URL options for testing:
 *  - `?gl=1`   force WebGL2
 *  - `?cam=x,z,yawDeg,pitchDeg[,height]`   start the camera at a fixed view
 *  - `?clean=1` hide the HUD (evidence screenshots)
 *  - `?offline=1` don't connect to the server
 *  - `?tod=MIN`  start at this minute of the day cycle (0 = dawn, 7 = midday, 13.5 = dusk, 17 = night)
 *  - `?speed=N`  run the day N times faster (menu and offline only; in a game the server's clock rules)
 *  - `?weather=clear|cloudy|rain|fog`  force the weather (visual testing)
 */
import { Engine, Scene, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';
import { generateForest } from '../shared/world';
import { PlayerController } from './player/PlayerController';
import { buildEnvironment } from './render/environment';
import { WindPlugin } from './render/WindPlugin';
import { buildForestView } from './world/ForestView';
import { Hud } from './ui/Hud';
import { GameSession } from './net/session';
import { Menu } from './ui/Menu';
import { RemotePlayers } from './world/RemotePlayers';
import { ROOM_TUNING } from '../shared/rooms';
import { ClockSync, ENVIRONMENT_TUNING, skyAt, timeLabel, weatherAt, type WeatherKind, type WeatherState } from '../shared/daynight';
import { DEFAULT_KEYMAP } from '../shared/keymap';
import { Ambience } from './audio/ambience';
import { Rain } from './render/rain';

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

  // Time of day and weather. In a game the server's clock rules (everyone sees the same sky);
  // in the menu and offline a local clock runs, which ?tod and ?speed can move for testing.
  const D = ENVIRONMENT_TUNING.day;
  const cycle = D.dawnMin + D.dayMin + D.duskMin + D.nightMin;
  const tod = params.get('tod');
  const localOffset = tod !== null ? ((((Number(tod) - D.startMinute) % cycle) + cycle) % cycle) * 60 : 0;
  const speed = Number(params.get('speed') ?? '1') || 1;
  const forcedWeather = params.get('weather') as WeatherKind | null;
  const pageStart = performance.now();
  let sync = new ClockSync();
  let lastServerClock: number | undefined;
  const elapsedNow = (now: number): number => {
    const sc = session.active && session.phase === 'playing' ? session.serverClock : undefined;
    if (sc === undefined) {
      lastServerClock = undefined;
      return localOffset + ((now - pageStart) / 1000) * speed;
    }
    if (sc !== lastServerClock) {
      if (lastServerClock === undefined) sync = new ClockSync();
      lastServerClock = sc;
      sync.set(sc, now);
    }
    return sync.get(now);
  };
  const weatherNow = (elapsed: number): WeatherState =>
    forcedWeather && ENVIRONMENT_TUNING.weather.kinds[forcedWeather]
      ? ENVIRONMENT_TUNING.weather.kinds[forcedWeather]
      : weatherAt(session.active ? session.seed : forest.terrain.tuning.seed, elapsed);

  const rain = new Rain(scene, forest.terrain);
  const ambience = new Ambience();
  // Browsers only allow sound after the player clicks or presses a key.
  const unlockSound = () => ambience.unlock();
  window.addEventListener('pointerdown', unlockSound, true);
  window.addEventListener('keydown', unlockSound, true);

  const hud = new Hud(document.getElementById('hud')!);
  hud.showSound(ambience.volume, ambience.muted);
  hud.onVolume = (v) => {
    ambience.volume = v;
    hud.showSound(ambience.volume, ambience.muted);
  };
  hud.onMute = () => {
    ambience.muted = !ambience.muted;
    hud.showSound(ambience.volume, ambience.muted);
  };
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
    if (DEFAULT_KEYMAP.mute.codes.includes(e.code)) hud.onMute();
  });
  if (params.has('clean')) hud.hideAll();
  const offline = params.has('offline');
  const session = new GameSession();
  const P = forest.terrain.tuning.player;
  const remotes = new RemotePlayers(scene, { eyeHeight: P.eyeHeight, smoothing: 10 }, (ms) => ms.forEach((m) => env.shadows.addShadowCaster(m, false)));
  if (!offline) {
    // Menu first: the forest is the backdrop and the player can't walk until the game starts.
    player.enabled = false;
    if (!cam) player.teleport(46, 22, (41.6 * Math.PI) / 180, (-12 * Math.PI) / 180, 0);
    new Menu(document.getElementById('menu')!, session, () => {
      const i = session.players().findIndex((p) => p.id === session.selfId);
      // Everyone after the first stands on a small ring around the spawn point, not on top of each other.
      const a = (i / ROOM_TUNING.maxPlayers) * Math.PI * 2;
      const r = i > 0 ? 3.5 : 0;
      player.teleport(P.spawnX + Math.cos(a) * r, P.spawnZ + Math.sin(a) * r, (P.spawnYawDeg * Math.PI) / 180, 0);
      player.enabled = true;
    });
    session.onLeft = ((orig) => (msg: string) => {
      orig(msg);
      player.enabled = false;
      remotes.clear();
      document.exitPointerLock();
      player.teleport(46, 22, (41.6 * Math.PI) / 180, (-12 * Math.PI) / 180, 0);
    })(session.onLeft);
    // Others keep playing; we go back to the home screen.
    hud.onLeave = () => void session.leave();
  }

  let poseTimer = 0;
  let timeText = '';
  const envState: { elapsed: number; sky?: ReturnType<typeof skyAt>; weather?: WeatherState } = { elapsed: 0 };
  let frames = 0;
  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    WindPlugin.time += dt;
    player.update(dt);
    const p = player.camera.position;
    view.update(p);
    const elapsed = elapsedNow(performance.now());
    const sky = skyAt(elapsed);
    const weather = weatherNow(elapsed);
    env.update(dt, p, sky, weather);
    const wind = WindPlugin.global;
    wind.intensity = 0.55 + weather.wind * 1.3;
    rain.update(p, weather.rain, wind.directionX, wind.directionZ, weather.wind, 0.25 + 0.75 * sky.daylight);
    ambience.update(dt, sky, weather, { x: p.x, z: p.z, yaw: player.yaw }, forest.terrain);
    timeText = timeLabel(sky) + (weather.rain > 0.5 ? ' · Rain' : weather.fog > 0.5 ? ' · Fog' : '');
    envState.elapsed = elapsed;
    envState.sky = sky;
    envState.weather = weather;
    poseTimer += dt;
    if (!player.enabled && !offline) player.yaw += dt * 0.02;
    if (session.active && session.phase === 'playing') {
      if (poseTimer > 1 / ROOM_TUNING.poseSendHz) {
        poseTimer = 0;
        session.sendPose({ x: p.x, y: p.y, z: p.z, yaw: player.yaw });
      }
      remotes.update(session.players(), session.selfId, dt);
    }
    const n = session.players().length;
    const server = offline ? 'offline (test)' : !session.active ? 'not in a game' : session.reconnecting ? 'reconnecting…' : `room ${session.code} · ${n} player${n === 1 ? '' : 's'}`;
    hud.update({ fps: engine.getFps(), renderer: name, server, locked: player.locked || !player.enabled, room: session.active ? session.code : '', time: timeText });
    frames++;
    if (frames === 90) (window as unknown as { __forestReady: boolean }).__forestReady = true;
  });

  engine.runRenderLoop(() => scene.render());
  window.addEventListener('resize', () => engine.resize());
  (window as unknown as { __forest: unknown }).__forest = { scene, engine, forest, player, env: envState, ambience };
}

void main();
