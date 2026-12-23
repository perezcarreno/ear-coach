/** A place on the stage: x from -1 (house left) to 1 (house right), depth from 0 (the front edge) to 1 (the back wall). */
export interface Spot {
  x: number;
  depth: number;
}

/**
 * Where a band usually stands, in three rows: the singer out front between the piano and the extras,
 * bass and guitar behind them, and the drums in the middle of the back row with the sections around them.
 * Each row stands in the gaps of the row in front, so the booth sees every instrument.
 */
const HOME: Record<string, Spot> = {
  vocals: { x: 0, depth: 0.1 },
  piano: { x: -0.74, depth: 0.22 },
  other: { x: 0.74, depth: 0.2 },
  bass: { x: -0.34, depth: 0.46 },
  guitar: { x: 0.34, depth: 0.46 },
  strings: { x: -0.72, depth: 0.84 },
  drums: { x: -0.08, depth: 0.8 },
  brass: { x: 0.4, depth: 0.86 },
  winds: { x: 0.84, depth: 0.84 },
};

/** Places for kinds of instrument this app has no home for, taken in order. */
const SPARE: Spot[] = [
  { x: -0.4, depth: 0.86 },
  { x: 0.9, depth: 0.5 },
  { x: -0.9, depth: 0.52 },
  { x: 0, depth: 0.46 },
];

/** A place on stage for each track. The same kind of instrument stands in the same place in every song. */
export function spots(ids: string[]): Spot[] {
  let spare = 0;
  return ids.map((id) => HOME[id] ?? SPARE[spare++ % SPARE.length]);
}
