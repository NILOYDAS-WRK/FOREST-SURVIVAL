/**
 * The rules of one room (design doc §3), kept free of networking so they can be unit tested:
 * lobby → Start → playing, leader hand-off, locking, accidental disconnects and the end of the
 * session. ForestRoom applies these decisions to Colyseus.
 */
import { cleanPlayerName, type RoomTuning } from '../../shared/rooms';

/** Where the room is in its life. */
export type RoomPhase = 'lobby' | 'playing';

/** One member of the room, connected or waiting to reconnect. */
export interface RoomMember {
  id: string;
  name: string;
  connected: boolean;
}

/** Why a join or Start was refused. */
export type RefusalReason = 'full' | 'started' | 'not-leader' | 'not-lobby';

/** Outcome of a join or Start request. */
export type RuleResult = { ok: true } | { ok: false; reason: RefusalReason };

/** Lobby and session rules for one room. */
export class RoomRules {
  /** Current phase; becomes 'playing' when the leader presses Start. */
  phase: RoomPhase = 'lobby';
  /** Session id of the room leader ('' when the room is empty). */
  leaderId = '';
  private members: RoomMember[] = [];
  private joined = 0;

  /** @param tuning Room limits and rejoin windows. */
  constructor(private readonly tuning: RoomTuning) {}

  /** Members in join order. */
  get players(): readonly RoomMember[] {
    return this.members;
  }

  /**
   * Looks up a member.
   * @param id Session id.
   */
  get(id: string): RoomMember | undefined {
    return this.members.find((m) => m.id === id);
  }

  /**
   * Adds a new player to the lobby.
   * @param id Session id.
   * @param rawName Name as typed; cleaned, and numbered if someone already has it.
   */
  join(id: string, rawName: unknown): RuleResult {
    if (this.phase !== 'lobby') return { ok: false, reason: 'started' };
    if (this.members.length >= this.tuning.maxPlayers) return { ok: false, reason: 'full' };
    this.joined++;
    const base = cleanPlayerName(rawName, this.tuning) || `Player ${this.joined}`;
    this.members.push({ id, name: this.uniqueName(base), connected: true });
    if (!this.leaderId) this.leaderId = id;
    return { ok: true };
  }

  /**
   * The leader starts the game for everyone; the room then locks.
   * @param id Session id of whoever pressed Start.
   */
  start(id: string): RuleResult {
    if (this.phase !== 'lobby') return { ok: false, reason: 'not-lobby' };
    if (id !== this.leaderId) return { ok: false, reason: 'not-leader' };
    this.phase = 'playing';
    return { ok: true };
  }

  /**
   * A player lost connection without leaving. They stay a member and may reconnect.
   * @param id Session id.
   * @returns Seconds they have to reconnect.
   */
  drop(id: string): number {
    const m = this.get(id);
    if (m) m.connected = false;
    if (id === this.leaderId) this.leaderId = this.pickLeader();
    return this.phase === 'lobby' ? this.tuning.lobbyRejoinSeconds : this.tuning.gameRejoinSeconds;
  }

  /**
   * A dropped player came back. They do not take leadership back.
   * @param id Session id.
   */
  reconnect(id: string): void {
    const m = this.get(id);
    if (m) m.connected = true;
    if (!this.leaderId) this.leaderId = id;
  }

  /**
   * A player left for good (or their reconnect window ran out).
   * @param id Session id.
   * @returns `empty` when nobody is left, so the session ends and everything is deleted.
   */
  leave(id: string): { empty: boolean } {
    this.members = this.members.filter((m) => m.id !== id);
    if (id === this.leaderId || !this.get(this.leaderId)) this.leaderId = this.pickLeader();
    return { empty: this.members.length === 0 };
  }

  /** First connected member in join order, else the first member, else ''. */
  private pickLeader(): string {
    return (this.members.find((m) => m.connected) ?? this.members[0])?.id ?? '';
  }

  private uniqueName(base: string): string {
    const taken = new Set(this.members.map((m) => m.name));
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) {
      const suffix = ` ${n}`;
      const name = base.slice(0, this.tuning.nameMaxLength - suffix.length) + suffix;
      if (!taken.has(name)) return name;
    }
  }
}
