/**
 * World-generation entry point shared by client and server.
 */
import tuningJson from '../tuning/forest.json';
import { scatterForest, type ForestLayout } from './scatter';
import { Terrain, type ForestTuning } from './terrain';

export { Terrain, type ForestTuning, type RiverPoint, type RiverSample } from './terrain';
export { scatterForest, type ForestLayout, type Prop, type PropKind } from './scatter';
export * from './rng';

/** The default tuning loaded from `src/shared/tuning/forest.json`. */
export const DEFAULT_TUNING: ForestTuning = tuningJson as ForestTuning;

/** A generated forest: terrain queries plus every placed prop. */
export interface Forest {
  terrain: Terrain;
  layout: ForestLayout;
}

/**
 * Generates the forest for a tuning (and its seed).
 * @param tuning Tuning values; defaults to {@link DEFAULT_TUNING}.
 */
export function generateForest(tuning: ForestTuning = DEFAULT_TUNING): Forest {
  const terrain = new Terrain(tuning);
  return { terrain, layout: scatterForest(terrain) };
}
