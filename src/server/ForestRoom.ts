/**
 * One forest session (design doc §3). The creator gets a short room code; friends join the lobby
 * with it; the leader presses Start and the room locks. The rules and important data live here,
 * never in one player's browser: anyone may leave, leadership passes on, and the session (with everything in it) is
 * deleted when the last player leaves. Accidental disconnects may reconnect for a while.
 */
import { Room, ServerError, type Client } from 'colyseus';
import { generateRoomCode, ROOM_TUNING } from '../shared/rooms';
import { DEFAULT_TUNING } from '../shared/world';
import { MAX_PLAYERS, pickPlayerColor, type ClientMessages } from '../shared/types';
import { ENVIRONMENT_TUNING } from '../shared/daynight';
import { canCreateRoom, SERVER_CONFIG } from './config';
import { RoomRules } from './rules/RoomRules';
import { ForestState, PlayerState } from './state';

/** Codes of rooms alive in this server process (one process on Render's free tier). */
const liveCodes = new Set<string>();

/** Close code for a join the room rules refused. */
const REFUSED = 4400;

/** Error code and message for Create Game when the server is at its room limit (doc §3). */
export const SERVER_BUSY = { code: 4503, message: 'server-busy' } as const;

/** Server-authoritative forest room. */
export class ForestRoom extends Room<{ state: ForestState }> {
  maxClients = MAX_PLAYERS;
  private rules = new RoomRules(ROOM_TUNING);
  /** Server time when the game started (0 while in the lobby). */
  private startedAt = 0;

  /** Picks the room code, sets up the world seed and message handlers. */
  onCreate(): void {
    // Server full: refuse new rooms; rooms already running are not affected.
    if (!canCreateRoom(liveCodes.size, SERVER_CONFIG)) throw new ServerError(SERVER_BUSY.code, SERVER_BUSY.message);
    const code = generateRoomCode(Math.random, (c) => liveCodes.has(c));
    liveCodes.add(code);
    // The code is the room id, so friends join with `joinById(code)`.
    this.roomId = code;
    this.setState(new ForestState({ code, phase: 'lobby', leader: '', seed: DEFAULT_TUNING.seed, clock: 0 }));

    // The room clock (day, night, weather): the server owns it and sends it now and then.
    this.clock.setInterval(() => {
      if (this.startedAt) this.state.clock = (Date.now() - this.startedAt) / 1000;
    }, ENVIRONMENT_TUNING.day.syncSeconds * 1000);

    this.onMessage('pose', (client: Client, pose: ClientMessages['pose']) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.rules.phase !== 'playing' || !isFinitePose(pose)) return;
      p.x = pose.x;
      p.y = pose.y;
      p.z = pose.z;
      p.yaw = pose.yaw;
    });

    this.onMessage('start', (client: Client) => {
      const r = this.rules.start(client.sessionId);
      if (!r.ok) {
        client.send('refused', { reason: r.reason });
        return;
      }
      // No new players after Start; members who drop can still reconnect.
      void this.lock();
      this.startedAt = Date.now();
      this.state.clock = 0;
      this.state.phase = 'playing';
    });
  }

  /** Adds the joining player to the lobby at the spawn point with a free colour. */
  onJoin(client: Client, options?: { name?: string }): void {
    const r = this.rules.join(client.sessionId, options?.name);
    if (!r.ok) throw new ServerError(REFUSED, r.reason);
    const member = this.rules.get(client.sessionId)!;
    const used = [...this.state.players.values()].map((p) => p.color);
    const sp = DEFAULT_TUNING.player;
    this.state.players.set(
      client.sessionId,
      new PlayerState({ name: member.name, color: pickPlayerColor(used), connected: true, x: sp.spawnX, y: 0, z: sp.spawnZ, yaw: 0 }),
    );
    this.syncLeader();
  }

  /** Lost connection without leaving: keep their place and let them reconnect. */
  async onDrop(client: Client): Promise<void> {
    const seconds = this.rules.drop(client.sessionId);
    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = false;
    this.syncLeader();
    await this.allowReconnection(client, seconds);
  }

  /** Came back within the window. */
  onReconnect(client: Client): void {
    this.rules.reconnect(client.sessionId);
    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = true;
    this.syncLeader();
  }

  /** Left for good. The room disposes itself when nobody is left (no saving). */
  onLeave(client: Client): void {
    this.rules.leave(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.syncLeader();
  }

  /** The session is over: free the code. */
  onDispose(): void {
    liveCodes.delete(this.roomId);
  }

  private syncLeader(): void {
    this.state.leader = this.rules.leaderId;
  }
}

function isFinitePose(p: unknown): p is ClientMessages['pose'] {
  const q = p as ClientMessages['pose'];
  return !!q && [q.x, q.y, q.z, q.yaw].every((n) => typeof n === 'number' && Number.isFinite(n));
}
