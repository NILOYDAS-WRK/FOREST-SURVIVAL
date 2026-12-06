/**
 * Server settings, read only from environment variables so the same code runs on Render's free
 * service today and can move to another Node.js host later (design doc §2) without changes:
 *
 * - `PORT` — port to listen on (Render sets this itself).
 * - `ALLOWED_ORIGINS` — comma-separated website addresses allowed to use the server,
 *   e.g. `https://forest.vercel.app`. Unset or `*` allows every site (local development).
 * - `MAX_ROOMS` — how many rooms may run at once before Create Game says the servers are busy
 *   (design doc §3 "Server full"). Default from `tuning/rooms.json`.
 */
import { ROOM_TUNING } from '../shared/rooms';
import { DEFAULT_SERVER_PORT } from '../shared/types';

/** Settings the server runs with. */
export interface ServerConfig {
  port: number;
  /** Website origins allowed to create and join rooms, or '*' for any. */
  allowedOrigins: string[] | '*';
  /** Rooms allowed at once. */
  maxRooms: number;
}

/** Values used when a variable is unset or invalid. */
export interface ServerConfigDefaults {
  port: number;
  maxRooms: number;
}

/** Positive whole number, or undefined when the text is not one. */
function positiveInt(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const n = Number(text.trim());
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Reads the settings from environment variables.
 * @param env Usually `process.env`.
 * @param defaults Values for unset or invalid variables.
 */
export function readServerConfig(
  env: Record<string, string | undefined>,
  defaults: ServerConfigDefaults = { port: DEFAULT_SERVER_PORT, maxRooms: ROOM_TUNING.maxRooms },
): ServerConfig {
  const origins = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  return {
    port: positiveInt(env.PORT) ?? defaults.port,
    maxRooms: positiveInt(env.MAX_ROOMS) ?? defaults.maxRooms,
    allowedOrigins: origins.length === 0 || origins.includes('*') ? '*' : origins,
  };
}

/**
 * Whether a website may use the server.
 * @param origin The browser's Origin header (null when missing).
 * @param config Server settings.
 */
export function isOriginAllowed(origin: string | null | undefined, config: ServerConfig): boolean {
  if (config.allowedOrigins === '*') return true;
  return !!origin && config.allowedOrigins.includes(origin.replace(/\/+$/, ''));
}

/**
 * Whether one more room may open.
 * @param liveRooms Rooms running now.
 * @param config Server settings.
 */
export function canCreateRoom(liveRooms: number, config: ServerConfig): boolean {
  return liveRooms < config.maxRooms;
}

/** Settings of this server process. */
export const SERVER_CONFIG: ServerConfig = readServerConfig(process.env);
