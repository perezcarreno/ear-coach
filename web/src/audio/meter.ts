const RANGE_DB = 36; // how far below a track's loudest moments its light goes fully out
const RISE = 30; // how fast a light comes up, as a share of the way each second
const FALL = 7; // and how fast it dies away, which is slower so a short note can be seen

/** How loud a block of samples is: the root of their mean square. */
export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < samples.length; index++) sum += samples[index] * samples[index];
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

/**
 * How brightly to show a level, from 0 to 1. It is measured against the track's own loudest moments,
 * in decibels, so a quiet flute lights up as clearly as a loud drum kit.
 */
export function brightness(level: number, peak: number): number {
  if (level <= 0 || peak <= 0) return 0;
  const below = 20 * Math.log10(level / peak);
  return Math.max(0, Math.min(1, 1 + below / RANGE_DB));
}

/** Moves a shown level toward a new reading: quickly up, slowly down. */
export function settle(shown: number, reading: number, seconds: number): number {
  const pull = 1 - Math.exp(-seconds * (reading > shown ? RISE : FALL));
  return shown + (reading - shown) * pull;
}
