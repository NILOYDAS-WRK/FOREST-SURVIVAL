/**
 * Phase 1 HUD: click-to-play prompt, key-hint panel (from the shared keymap), FPS, renderer and
 * server status. Plain DOM over the canvas.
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
}

const HINTS: Array<[Action[], string]> = [
  [['moveForward', 'moveLeft', 'moveBack', 'moveRight'], 'Move'],
  [['sprint'], 'Sprint'],
  [['jump'], 'Jump'],
  [['pause'], 'Release mouse'],
];

/** Owns the overlay elements. */
export class Hud {
  private stats: HTMLElement;
  private start: HTMLElement;

  /** @param root Element to draw the HUD in. */
  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="hud-title">Forest Survival <span>Phase 2: rooms</span></div>
       <div class="hud-stats"></div>
       <div class="hud-hints">${HINTS.map(
         ([actions, label]) =>
           `<div><span class="keys">${actions.map((a) => `<kbd>${DEFAULT_KEYMAP[a].label}</kbd>`).join('')}</span>${label}</div>`,
       ).join('')}<div><span class="keys"><kbd>Mouse</kbd></span>Look</div></div>
       <div class="hud-start"><div class="hud-start-card"><b>Click to explore</b><small>W A S D to walk · Mouse to look · Esc to release</small>
         <div class="hud-room"><span></span><button type="button" class="btn small hud-leave">Leave game</button></div></div></div>`,
    );
    this.stats = root.querySelector('.hud-stats')!;
    this.start = root.querySelector('.hud-start')!;
    this.room = root.querySelector('.hud-room')!;
    root.querySelector('.hud-leave')!.addEventListener('click', () => this.onLeave());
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
