/**
 * One forest session. Phase 1 skeleton: players join, get a colour, and share their position.
 * Phase 2 adds room codes, the lobby, Start/lock, leader hand-off and rejoin.
 */
import { Room, type Client } from 'colyseus';
import { DEFAULT_TUNING } from '../shared/world';
import { MAX_PLAYERS, pickPlayerColor, type ClientMessages } from '../shared/types';
import { ForestState, PlayerState } from './state';

/** Server-authoritative forest room. The game runs here, never in a player's browser. */
export class ForestRoom extends Room<{ state: ForestState }> {
  maxClients = MAX_PLAYERS;

  /** Sets up the world seed and message handlers. */
  onCreate(): void {
    this.setState(new ForestState({ seed: DEFAULT_TUNING.seed }));
    this.onMessage('pose', (client: Client, pose: ClientMessages['pose']) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !isFinitePose(pose)) return;
      p.x = pose.x;
      p.y = pose.y;
      p.z = pose.z;
      p.yaw = pose.yaw;
    });
  }

  /** Adds the joining player at the spawn point with a free colour. */
  onJoin(client: Client, options?: { name?: string }): void {
    const used = [...this.state.players.values()].map((p) => p.color);
    const sp = DEFAULT_TUNING.player;
    const name = (options?.name ?? '').trim().slice(0, 16) || `Player ${this.state.players.size + 1}`;
    this.state.players.set(
      client.sessionId,
      new PlayerState({ name, color: pickPlayerColor(used), x: sp.spawnX, y: 0, z: sp.spawnZ, yaw: 0 }),
    );
  }

  /** Removes the player. The room disposes itself when the last one leaves (no saving). */
  onLeave(client: Client): void {
    this.state.players.delete(client.sessionId);
  }
}

function isFinitePose(p: unknown): p is ClientMessages['pose'] {
  const q = p as ClientMessages['pose'];
  return !!q && [q.x, q.y, q.z, q.yaw].every((n) => typeof n === 'number' && Number.isFinite(n));
}
