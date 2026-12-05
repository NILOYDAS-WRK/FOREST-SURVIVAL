/**
 * Synchronised room state. Colyseus sends only what changes to every client.
 */
import { schema, t, type SchemaType } from '@colyseus/schema';

/** One connected player as every client sees them. */
export const PlayerState = schema(
  {
    name: t.string(),
    color: t.string(),
    x: t.number(),
    y: t.number(),
    z: t.number(),
    yaw: t.number(),
  },
  'PlayerState',
);
/** Instance type of {@link PlayerState}. */
export type PlayerState = SchemaType<typeof PlayerState>;

/** Whole-room state: the world seed and the players keyed by session id. */
export const ForestState = schema(
  {
    seed: t.number(),
    players: t.map(PlayerState),
  },
  'ForestState',
);
/** Instance type of {@link ForestState}. */
export type ForestState = SchemaType<typeof ForestState>;
