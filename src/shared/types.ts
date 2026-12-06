/**
 * Types and constants shared by the client and the server.
 */
import { ROOM_TUNING } from './rooms';

/** Colyseus room name for a forest session. */
export const ROOM_NAME = 'forest';

/** Maximum players per room (design doc §3), from `tuning/rooms.json`. */
export const MAX_PLAYERS = ROOM_TUNING.maxPlayers;

/** Default server port for local development. */
export const DEFAULT_SERVER_PORT = 2567;

/** Distinct player colours so friends can tell each other apart (design doc §18). */
export const PLAYER_COLORS: readonly string[] = [
  '#e8553f', '#3f8ee8', '#f2c94c', '#6fcf97', '#bb6bd9', '#f2994a', '#56ccf2', '#eb5c9b',
];

/** Messages a client may send to the server. */
export interface ClientMessages {
  /** Client-reported pose. Phase 3 will replace this with server-checked movement. */
  pose: { x: number; y: number; z: number; yaw: number };
  /** The room leader starts the game for everyone (no payload). */
  start: undefined;
}

/** Messages the server sends to one client. */
export interface ServerMessages {
  /** A request was refused; `reason` is a {@link RefusalReason}-style code. */
  refused: { reason: string };
}

/** Room phase as synchronised to clients. */
export type RoomPhaseName = 'lobby' | 'playing';

/**
 * Picks the first colour no current player is using, falling back to cycling the palette.
 * @param used Colours already taken in the room.
 */
export function pickPlayerColor(used: readonly string[]): string {
  const free = PLAYER_COLORS.find((c) => !used.includes(c));
  return free ?? PLAYER_COLORS[used.length % PLAYER_COLORS.length];
}
