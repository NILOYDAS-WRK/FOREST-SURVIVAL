/**
 * Synchronised room state. Colyseus sends only what changes to every client.
 */
import { schema, t, type SchemaType } from '@colyseus/schema';

/** One player as every client sees them. */
export const PlayerState = schema(
  {
    name: t.string(),
    color: t.string(),
    /** False while the player is disconnected and may still reconnect. */
    connected: t.boolean(),
    x: t.number(),
    y: t.number(),
    z: t.number(),
    yaw: t.number(),
  },
  'PlayerState',
);
/** Instance type of {@link PlayerState}. */
export type PlayerState = SchemaType<typeof PlayerState>;

/** Whole-room state: code, phase, leader, world seed and the players keyed by session id. */
export const ForestState = schema(
  {
    /** The room code friends type to join. */
    code: t.string(),
    /** 'lobby' until the leader presses Start, then 'playing'. */
    phase: t.string(),
    /** Session id of the room leader. */
    leader: t.string(),
    seed: t.number(),
    /**
     * Seconds since the leader pressed Start: the room clock that drives day, night and weather
     * (shared/daynight.ts). Sent every couple of seconds; browsers count on in between.
     */
    clock: t.number(),
    players: t.map(PlayerState),
  },
  'ForestState',
);
/** Instance type of {@link ForestState}. */
export type ForestState = SchemaType<typeof ForestState>;
