export interface Loop {
  start: number;
  end: number;
}

/** Where the song is after playing for `elapsed` song-seconds from `offset`, wrapping inside a loop. */
export function positionAfter(offset: number, elapsed: number, loop: Loop | null, duration: number): number {
  const position = offset + Math.max(0, elapsed);
  if (loop && offset < loop.end && position >= loop.end) {
    return loop.start + ((position - loop.end) % (loop.end - loop.start));
  }
  return Math.min(position, duration);
}

/** A loop the player can use: in order, inside the song and long enough to hear. */
export function usableLoop(a: number, b: number, duration: number): Loop | null {
  const start = Math.max(0, Math.min(a, b));
  const end = Math.min(duration, Math.max(a, b));
  return end - start >= 0.25 ? { start, end } : null;
}
