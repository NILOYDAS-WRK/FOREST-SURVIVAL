/**
 * Home screen and lobby (design doc §3), as plain DOM over the forest backdrop:
 * Home (name, Create Game, Join Game) → Join (type a code) → Lobby (code to share, players,
 * Start for the leader) → hidden while playing.
 */
import { isValidRoomCode, normalizeRoomCode, ROOM_TUNING, cleanPlayerName } from '../../shared/rooms';
import { friendlyJoinError, waitForServer, type GameSession } from '../net/session';

const NAME_KEY = 'forest.name';

/**
 * Waking screen timing (design doc §2/§3): Render's free server takes about 30–60 s to wake.
 * The bar eases toward `cap` with time constant `tau` seconds, so it keeps moving but never
 * claims to be done; after `slowAfter` seconds a "taking longer" note appears.
 */
const WAKE = { tau: 22, cap: 0.94, slowAfter: 90, finishMs: 450 };

type Screen = 'home' | 'join' | 'lobby' | 'hidden';

/** Escapes text for safe use inside HTML. */
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The menu overlay. Shows the lobby until the leader starts, then hides itself. */
export class Menu {
  private el: HTMLElement;
  private screen: Screen = 'home';
  private serverReady = false;
  private serverSlow = false;
  private busy = false;
  private error = '';
  private copied = false;
  private wakeStart = 0;
  private wakeTimer = 0;
  private wakeDone = false;

  /**
   * @param root Element to draw into.
   * @param session Room connection the menu drives.
   * @param onPlaying Called once when the game starts (or we rejoin a game in progress).
   */
  constructor(
    root: HTMLElement,
    private session: GameSession,
    private onPlaying: () => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'menu';
    root.appendChild(this.el);
    session.onChange = () => this.sync();
    session.onRefused = (reason) => {
      this.error = reason === 'not-leader' ? 'Only the room leader can start the game.' : 'The game could not start.';
      this.render();
    };
    session.onLeft = (message) => {
      this.screen = 'home';
      this.error = message;
      this.busy = false;
      this.render();
    };
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('submit', (e) => e.preventDefault());
    // Enter in the code box joins.
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target as HTMLInputElement).name === 'code') {
        e.preventDefault();
        this.el.querySelector<HTMLElement>('[data-action=join]')?.click();
      }
    });
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.render();
    void this.boot();
  }

  /** Whether the menu is covering the game. */
  get visible(): boolean {
    return this.screen !== 'hidden';
  }

  /** Returns to the home screen (after leaving a game). */
  showHome(message = ''): void {
    this.screen = 'home';
    this.error = message;
    this.render();
  }

  private async boot(): Promise<void> {
    await waitForServer(() => {
      // Not up within a moment: it is asleep. Show the waking screen and keep the bar moving.
      this.serverSlow = true;
      this.wakeStart = performance.now();
      this.render();
      this.wakeTimer = window.setInterval(() => this.updateWake(), 500);
    });
    if (this.serverSlow) {
      // Fill the bar, then continue by ourselves.
      clearInterval(this.wakeTimer);
      this.wakeDone = true;
      this.updateWake();
      await new Promise((r) => setTimeout(r, WAKE.finishMs));
    }
    this.serverReady = true;
    // A page refresh in the middle of a game: go straight back in.
    if (await this.session.resume()) return;
    this.render();
  }

  /** Waking progress 0–1 (1 once the server has answered). */
  private wakeProgress(): number {
    if (this.wakeDone) return 1;
    const t = (performance.now() - this.wakeStart) / 1000;
    return WAKE.cap * (1 - Math.exp(-t / WAKE.tau));
  }

  /** Moves the bar without re-rendering, so typing a name is never interrupted. */
  private updateWake(): void {
    const fill = this.el.querySelector<HTMLElement>('.wake-fill');
    if (fill) fill.style.width = `${(this.wakeProgress() * 100).toFixed(1)}%`;
    const note = this.el.querySelector<HTMLElement>('.wake-note');
    if (note) note.textContent = this.wakeNote();
  }

  private wakeNote(): string {
    if (this.wakeDone) return 'Ready!';
    const t = (performance.now() - this.wakeStart) / 1000;
    return t > WAKE.slowAfter
      ? 'Taking longer than usual… still trying.'
      : 'Up to a minute if nobody has played for a while.';
  }

  /** Follows the room: lobby until Start, then out of the way. */
  private sync(): void {
    if (!this.session.active) return;
    if (this.session.phase === 'playing') {
      if (this.screen !== 'hidden') {
        this.screen = 'hidden';
        this.render();
        this.onPlaying();
      }
      return;
    }
    this.screen = 'lobby';
    this.render();
  }

  private name(): string {
    const input = this.el.querySelector<HTMLInputElement>('input[name=name]');
    const name = cleanPlayerName(input?.value ?? localStorage.getItem(NAME_KEY) ?? '');
    localStorage.setItem(NAME_KEY, name);
    return name;
  }

  private async run(task: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.render();
    try {
      await task();
    } catch (err) {
      this.error = friendlyJoinError(err);
    }
    this.busy = false;
    this.render();
  }

  private onClick(e: Event): void {
    const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (!action) return;
    switch (action) {
      case 'create':
        void this.run(() => this.session.create(this.name()));
        break;
      case 'show-join':
        this.name();
        this.screen = 'join';
        this.error = '';
        this.render();
        this.el.querySelector<HTMLInputElement>('input[name=code]')?.focus();
        break;
      case 'join': {
        const code = normalizeRoomCode(this.el.querySelector<HTMLInputElement>('input[name=code]')?.value ?? '');
        if (!isValidRoomCode(code)) {
          this.error = `A room code is ${ROOM_TUNING.codeLength} letters and numbers.`;
          this.render();
          return;
        }
        void this.run(() => this.session.join(code, this.name()));
        break;
      }
      case 'back':
        this.screen = 'home';
        this.error = '';
        this.render();
        break;
      case 'copy':
        void navigator.clipboard?.writeText(this.session.code).then(() => {
          this.copied = true;
          this.render();
          setTimeout(() => {
            this.copied = false;
            this.render();
          }, 1500);
        });
        break;
      case 'start':
        this.session.start();
        break;
      case 'leave':
        void this.session.leave();
        break;
    }
  }

  private onInput(e: Event): void {
    const t = e.target as HTMLInputElement;
    if (t.name === 'code') {
      const pos = t.value.length;
      t.value = normalizeRoomCode(t.value).slice(0, ROOM_TUNING.codeLength);
      t.setSelectionRange(pos, pos);
    }
  }

  private render(): void {
    this.el.style.display = this.screen === 'hidden' ? 'none' : '';
    document.body.classList.toggle('in-menu', this.screen !== 'hidden');
    if (this.screen === 'hidden') return;
    // Keep what the player is typing across re-renders.
    const typed = {
      name: this.el.querySelector<HTMLInputElement>('input[name=name]')?.value,
      code: this.el.querySelector<HTMLInputElement>('input[name=code]')?.value,
    };
    const focused = (document.activeElement as HTMLInputElement | null)?.name;
    this.el.innerHTML = `<div class="menu-card">${this.body()}</div>`;
    const nameInput = this.el.querySelector<HTMLInputElement>('input[name=name]');
    if (nameInput) nameInput.value = typed.name ?? localStorage.getItem(NAME_KEY) ?? '';
    const codeInput = this.el.querySelector<HTMLInputElement>('input[name=code]');
    if (codeInput && typed.code !== undefined) codeInput.value = typed.code;
    if (focused) this.el.querySelector<HTMLInputElement>(`input[name=${focused}]`)?.focus();
  }

  private body(): string {
    const err = this.error ? `<p class="menu-error" role="alert">${esc(this.error)}</p>` : '';
    const title = `<h1>Forest Survival</h1><p class="menu-tag">Explore together. Survive together.<br>Fear the night. Enjoy the fire.</p>`;
    if (this.screen === 'lobby') return this.lobby(err);
    const waiting = !this.serverReady;
    const status = !waiting
      ? ''
      : this.serverSlow
        ? `<div class="wake" role="status" aria-live="polite">
            <div class="wake-title"><span class="wake-ember" aria-hidden="true"></span>Starting the game server, please wait…</div>
            <div class="wake-bar" role="progressbar" aria-label="Starting the game server"><div class="wake-fill" style="width:${(this.wakeProgress() * 100).toFixed(1)}%"></div></div>
            <div class="wake-note">${this.wakeNote()}</div>
          </div>`
        : '<p class="menu-status">Connecting to the game server…</p>';
    const disabled = waiting || this.busy ? 'disabled' : '';
    if (this.screen === 'join') {
      return `${title}
        <form class="menu-form">
          <label>Room code<input name="code" class="code-input" autocomplete="off" spellcheck="false" maxlength="${ROOM_TUNING.codeLength + 2}" placeholder="${'•'.repeat(ROOM_TUNING.codeLength)}"></label>
          ${err}${status}
          <button type="button" class="btn primary" data-action="join" ${disabled}>${this.busy ? 'Joining…' : 'Join'}</button>
          <button type="button" class="btn link" data-action="back">Back</button>
        </form>`;
    }
    // While the server wakes, the buttons are replaced by the waking screen; they appear by
    // themselves when it is ready. The name can be typed meanwhile.
    const buttons = waiting
      ? ''
      : `<button type="button" class="btn primary" data-action="create" ${disabled}>${this.busy ? 'Creating…' : 'Create Game'}</button>
        <button type="button" class="btn" data-action="show-join" ${disabled}>Join Game</button>`;
    return `${title}
      <form class="menu-form">
        <label>Your name<input name="name" maxlength="${ROOM_TUNING.nameMaxLength}" autocomplete="nickname" placeholder="Explorer"></label>
        ${err}${status}
        ${buttons}
      </form>`;
  }

  private lobby(err: string): string {
    const s = this.session;
    const players = s.players();
    const leader = players.find((p) => p.id === s.leaderId);
    const list = players
      .map(
        (p) => `<li class="${p.connected ? '' : 'away'}"><span class="dot" style="background:${esc(p.color)}"></span>
          <span class="pname">${esc(p.name)}${p.id === s.selfId ? ' <small>(you)</small>' : ''}</span>
          ${p.id === s.leaderId ? '<span class="badge">Leader</span>' : ''}${p.connected ? '' : '<span class="badge muted">Reconnecting…</span>'}</li>`,
      )
      .join('');
    const action = s.isLeader
      ? `<button type="button" class="btn primary" data-action="start">Start Game</button>`
      : `<p class="menu-status">Waiting for ${esc(leader?.name ?? 'the leader')} to start…</p>`;
    return `<h2>Lobby</h2>
      <div class="code-box"><span class="code-label">Room code</span>
        <span class="code" aria-label="Room code">${esc(s.code)}</span>
        <button type="button" class="btn small" data-action="copy">${this.copied ? 'Copied' : 'Copy'}</button></div>
      <p class="menu-tag">Share this code with your friends.</p>
      <div class="players-head"><span>Players</span><span>${players.length} / ${ROOM_TUNING.maxPlayers}</span></div>
      <ul class="players">${list}</ul>
      ${err}${s.reconnecting ? '<p class="menu-status">Connection lost. Reconnecting…</p>' : ''}
      ${action}
      <button type="button" class="btn link" data-action="leave">Leave</button>`;
  }
}
