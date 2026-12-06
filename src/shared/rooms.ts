/**
 * Room codes, player names and room tuning, shared by the client (Join screen) and the server
 * (design doc §3: create a room, share the code, friends join the lobby).
 */
import tuning from './tuning/rooms.json';

/** Room tuning values, see `tuning/rooms.json`. */
export interface RoomTuning {
  /** Players per room (1–8, solo works). */
  maxPlayers: number;
  /** Characters in a room code. */
  codeLength: number;
  /** Characters a code may use: no 0/O or 1/I, so codes read aloud without mistakes. */
  codeAlphabet: string;
  /** Longest player name shown in the lobby and above heads. */
  nameMaxLength: number;
  /** Seconds a dropped player may reconnect while the room is still in the lobby. */
  lobbyRejoinSeconds: number;
  /** Seconds a dropped player may reconnect after Start (accidental disconnects). */
  gameRejoinSeconds: number;
  /** How often each client reports its position. */
  poseSendHz: number;
  /**
   * Rooms one server runs at once before Create Game says the servers are busy (design doc §3).
   * The `MAX_ROOMS` environment variable overrides it. 6 fits Render's free server with room to
   * spare (load test 2026-12-06: ~5–8 full night rooms).
   */
  maxRooms: number;
}

/** Default room tuning. */
export const ROOM_TUNING: RoomTuning = tuning;

/**
 * Makes a new room code that is not already in use.
 * @param rng Random source in [0, 1).
 * @param isTaken Returns true for codes that belong to a live room.
 */
export function generateRoomCode(rng: () => number, isTaken: (code: string) => boolean, t: RoomTuning = ROOM_TUNING): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < t.codeLength; i++) code += t.codeAlphabet[Math.floor(rng() * t.codeAlphabet.length)];
    if (!isTaken(code)) return code;
  }
}

/**
 * Cleans up a code as typed by a friend: upper case, no spaces or dashes.
 * @param input Raw text from the Join box.
 */
export function normalizeRoomCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * True when a (normalised) code has the right length and only allowed characters.
 * @param code Normalised code.
 */
export function isValidRoomCode(code: string, t: RoomTuning = ROOM_TUNING): boolean {
  return code.length === t.codeLength && [...code].every((c) => t.codeAlphabet.includes(c));
}

/**
 * Trims a player name to something safe to show: no control characters or angle brackets,
 * single spaces, at most `nameMaxLength` characters. Returns '' when nothing is left.
 * @param input Raw name.
 */
export function cleanPlayerName(input: unknown, t: RoomTuning = ROOM_TUNING): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, t.nameMaxLength)
    .trim();
}
