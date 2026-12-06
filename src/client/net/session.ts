/**
 * The client side of a room (design doc §3): wake the server, Create or Join by code, follow the
 * lobby, Start, report our position, and reconnect after an accidental disconnect or a page
 * refresh (the reconnection token is kept in sessionStorage for the room's rejoin window).
 */
import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_SERVER_PORT, ROOM_NAME, type RoomPhaseName } from '../../shared/types';

const TOKEN_KEY = 'forest.reconnect';

/** Resolves the game server address: `VITE_SERVER_URL` in production, this host in development. */
export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env.replace(/\/$/, '');
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.hostname}:${DEFAULT_SERVER_PORT}`;
}

/** HTTP(S) address of the same server, for the health check. */
export function serverHttpUrl(): string {
  return serverUrl().replace(/^ws/, 'http');
}

/** One player as the menu and the world show them. */
export interface PlayerView {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Minimal shape of the synchronised room state (decoded by the SDK). */
interface RoomStateLike {
  phase?: string;
  clock?: number;
  seed?: number;
  leader?: string;
  players?: { forEach(cb: (p: Omit<PlayerView, 'id'>, id: string) => void): void };
}

/**
 * Turns a Colyseus join error into a sentence for the player.
 * @param err Error thrown by create/join/reconnect.
 */
export function friendlyJoinError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/server-busy/i.test(msg)) return 'All game servers are busy. Please try again in a few minutes.';
  if (/not found|disposed/i.test(msg)) return 'No game with that code. Check it with your friend.';
  if (/locked|started/i.test(msg)) return 'That game has already started or is full.';
  if (/full/i.test(msg)) return 'That game is full.';
  return 'Could not reach the game server. Try again in a moment.';
}

/** Our connection to one room. */
export class GameSession {
  /** Called whenever anything in the room changes. */
  onChange: () => void = () => {};
  /** Called when we are no longer in the room ('' when we left on purpose). */
  onLeft: (message: string) => void = () => {};
  /** Called with a refusal reason (e.g. Start pressed by someone who isn't the leader). */
  onRefused: (reason: string) => void = () => {};
  /** True between an accidental disconnect and the reconnect. */
  reconnecting = false;
  private client = new Client(serverUrl());
  private room?: Room;

  /** Whether we are in a room. */
  get active(): boolean {
    return !!this.room;
  }

  /** Our session id in the room ('' when not in one). */
  get selfId(): string {
    return this.room?.sessionId ?? '';
  }

  /** The room code ('' when not in a room). */
  get code(): string {
    return this.room?.roomId ?? '';
  }

  /** 'lobby' or 'playing'. */
  get phase(): RoomPhaseName {
    return this.state()?.phase === 'playing' ? 'playing' : 'lobby';
  }

  /** Room clock in seconds since Start, as last sent by the server (undefined when not in a room). */
  get serverClock(): number | undefined {
    return this.room ? (this.state()?.clock ?? 0) : undefined;
  }

  /** Room seed (weather is derived from it). */
  get seed(): number {
    return this.state()?.seed ?? 0;
  }

  /** Session id of the room leader. */
  get leaderId(): string {
    return this.state()?.leader ?? '';
  }

  /** Whether we are the leader. */
  get isLeader(): boolean {
    return !!this.room && this.leaderId === this.room.sessionId;
  }

  /** Everyone in the room, in join order. */
  players(): PlayerView[] {
    const out: PlayerView[] = [];
    this.state()?.players?.forEach((p, id) =>
      out.push({ id, name: p.name, color: p.color, connected: p.connected, x: p.x, y: p.y, z: p.z, yaw: p.yaw }),
    );
    return out;
  }

  /**
   * Creates a new room; we become its leader.
   * @param name Our name.
   */
  async create(name: string): Promise<void> {
    this.attach(await this.client.create(ROOM_NAME, { name }));
  }

  /**
   * Joins a friend's room by code.
   * @param code Normalised room code.
   * @param name Our name.
   */
  async join(code: string, name: string): Promise<void> {
    this.attach(await this.client.joinById(code, { name }));
  }

  /** After a page refresh: rejoins the room we were in, if its rejoin window is still open. */
  async resume(): Promise<boolean> {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) return false;
    try {
      this.attach(await this.client.reconnect(token));
      return true;
    } catch {
      sessionStorage.removeItem(TOKEN_KEY);
      return false;
    }
  }

  /** Asks the server to start the game (leader only). */
  start(): void {
    this.room?.send('start');
  }

  /**
   * Reports our position (the server ignores it until the game has started).
   * @param pose Eye position and facing.
   */
  sendPose(pose: { x: number; y: number; z: number; yaw: number }): void {
    if (this.room && !this.reconnecting) this.room.send('pose', pose);
  }

  /**
   * Leaves the room on purpose. Others keep playing. We are home at once: the connection closes
   * in the background, because through Render's network a clean close can take ~20 seconds.
   */
  async leave(): Promise<void> {
    const room = this.room;
    if (!room) return;
    this.room = undefined;
    this.reconnecting = false;
    sessionStorage.removeItem(TOKEN_KEY);
    this.onLeft('');
    await room.leave(true).catch(() => {});
  }

  private state(): RoomStateLike | undefined {
    return this.room?.state as RoomStateLike | undefined;
  }

  private attach(room: Room): void {
    this.room = room;
    this.reconnecting = false;
    sessionStorage.setItem(TOKEN_KEY, room.reconnectionToken);
    // Events from a room we already left (its close can arrive late) are ignored.
    const current = () => this.room === room;
    room.onStateChange(() => current() && this.onChange());
    room.onMessage('refused', (m: { reason: string }) => current() && this.onRefused(m.reason));
    room.onDrop(() => {
      if (!current()) return;
      this.reconnecting = true;
      this.onChange();
    });
    room.onReconnect(() => {
      if (!current()) return;
      this.reconnecting = false;
      sessionStorage.setItem(TOKEN_KEY, room.reconnectionToken);
      this.onChange();
    });
    room.onLeave(() => {
      // Still our room, so we did not leave on purpose: the connection was lost for good.
      if (!current()) return;
      this.room = undefined;
      this.reconnecting = false;
      sessionStorage.removeItem(TOKEN_KEY);
      this.onLeft('You were disconnected from the game.');
    });
    this.onChange();
  }
}

/**
 * Polls the server's health check until it answers. Render's free server sleeps when unused and
 * takes about a minute to wake.
 * @param onSlow Called once if the server hasn't answered after a moment.
 */
export async function waitForServer(onSlow: () => void): Promise<void> {
  const slow = setTimeout(onSlow, 1500);
  try {
    for (;;) {
      try {
        const res = await fetch(`${serverHttpUrl()}/health`, { signal: AbortSignal.timeout(8000) });
        if (res.ok) return;
      } catch {
        // Not up yet.
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
  } finally {
    clearTimeout(slow);
  }
}
