/**
 * Connects to the game server. Phase 1 only proves the round trip; Phase 2 adds Create/Join with
 * room codes and the lobby.
 */
import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '../../shared/types';

/** Resolves the server address: `VITE_SERVER_URL` in production, localhost in development. */
export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.hostname}:${DEFAULT_SERVER_PORT}`;
}

/** Live connection status shown on the HUD. */
export interface Connection {
  status: string;
  room?: Room;
}

/**
 * Joins (or creates) a forest room and keeps `status` up to date.
 * @param conn Status object to update.
 */
export async function connect(conn: Connection): Promise<void> {
  conn.status = 'connecting…';
  try {
    const client = new Client(serverUrl());
    const room = await client.joinOrCreate(ROOM_NAME, { name: 'Explorer' });
    conn.room = room;
    const refresh = () => {
      const n = (room.state as { players?: { size: number } }).players?.size ?? 1;
      conn.status = `online · ${n} player${n === 1 ? '' : 's'}`;
    };
    room.onStateChange(refresh);
    refresh();
    room.onLeave(() => (conn.status = 'disconnected'));
  } catch {
    conn.status = 'offline';
  }
}
