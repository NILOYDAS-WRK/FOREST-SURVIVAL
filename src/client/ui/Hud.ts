/**
 * HUD: click-to-play prompt (with room code, Leave game and the sound volume), key-hint panel
 * (from the shared keymap), day/time and weather, FPS, renderer and server status. Plain DOM
 * over the canvas.
 */
import { DEFAULT_KEYMAP, type Action } from '../../shared/keymap';

/** Live values the HUD shows. */
export interface HudStatus {
  fps: number;
  renderer: string;
  server: string;
  locked: boolean;
  /** Room code while in a game ('' otherwise). */
  room: string;
  /** Day and time of day, e.g. "Day 1 · Morning", plus the weather when it matters. */
  time: string;
}

const HINTS: Array<[Action[], string]> = [
  [['moveForward', 'moveLeft', 'moveBack', 'moveRight'], 'Move'],
  [['sprint'], 'Sprint'],
  [['jump'], 'Jump'],
  [['pause'], 'Release mouse'],
  [['mute'], 'Sound on/off'],
];

/** Owns the overlay elements. */
export class Hud {
  private stats: HTMLElement;
  private start: HTMLElement;

  /** @param root Element to draw the HUD in. */
  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="hud-title">Forest Survival <span>Phase 4: day, night &amp; weather</span></div>
       <div class="hud-time"></div>
       <div class="hud-stats"></div>
       <div class="hud-hints">${HINTS.map(
         ([actions, label]) =>
           `<div><span class="keys">${actions.map((a) => `<kbd>${DEFAULT_KEYMAP[a].label}</kbd>`).join('')}</span>${label}</div>`,
       ).join('')}<div><span class="keys"><kbd>Mouse</kbd></span>Look</div></div>
       <div class="hud-start"><div class="hud-start-card"><b>Click to explore</b><small>W A S D to walk · Mouse to look · Esc to release</small>
         <label class="hud-sound"><span>Sound</span><input type="range" min="0" max="100" step="1" aria-label="Sound volume"><button type="button" class="btn small hud-mute">Mute</button></label>
         <div class="hud-room"><span></span><button type="button" class="btn small hud-leave">Leave game</button></div></div></div>`,
    );
    this.stats = root.querySelector('.hud-stats')!;
    this.start = root.querySelector('.hud-start')!;
    this.room = root.querySelector('.hud-room')!;
    root.querySelector('.hud-leave')!.addEventListener('click', () => this.onLeave());
    this.time = root.querySelector('.hud-time')!;
    this.slider = root.querySelector('.hud-sound input')!;
    this.muteBtn = root.querySelector('.hud-mute')!;
    this.slider.addEventListener('input', () => this.onVolume(Number(this.slider.value) / 100));
    this.muteBtn.addEventListener('click', () => this.onMute());
  }

  /** Called when the volume slider moves (0..1). */
  onVolume: (v: number) => void = () => {};
  /** Called when Mute is pressed. */
  onMute: () => void = () => {};
  private time: HTMLElement;
  private slider: HTMLInputElement;
  private muteBtn: HTMLButtonElement;

  /**
   * Shows the sound settings.
   * @param volume 0..1.
   * @param muted Whether sound is off.
   */
  showSound(volume: number, muted: boolean): void {
    this.slider.value = String(Math.round(volume * 100));
    this.muteBtn.textContent = muted ? 'Unmute' : 'Mute';
    this.slider.disabled = muted;
  }

  /** Called when the player presses "Leave game". */
  onLeave: () => void = () => {};
  private room: HTMLElement;

  /**
   * Refreshes the overlay.
   * @param s Current status.
   */
  update(s: HudStatus): void {
    this.stats.textContent = `${s.fps.toFixed(0)} FPS · ${s.renderer} · Server: ${s.server}`;
    if (this.time.textContent !== s.time) this.time.textContent = s.time;
    this.start.style.display = s.locked ? 'none' : '';
    this.room.style.display = s.room ? '' : 'none';
    const label = this.room.firstElementChild as HTMLElement;
    if (label.textContent !== `Room ${s.room}`) label.textContent = `Room ${s.room}`;
  }

  /** Hides everything except the 3D view (for clean evidence screenshots). */
  hideAll(): void {
    document.body.classList.add('clean');
  }
}
