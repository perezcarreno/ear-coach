import { describe, expect, it } from 'vitest';
import { spots } from './layout';

const apart = (a: { x: number; depth: number }, b: { x: number; depth: number }) => Math.hypot(a.x - b.x, (a.depth - b.depth) * 0.6);

describe('spots', () => {
  it('puts the singer front and center and the drums behind', () => {
    const [vocals, drums] = spots(['vocals', 'drums']);
    expect(vocals.x).toBe(0);
    expect(Math.abs(drums.x)).toBeLessThan(0.2);
    expect(drums.depth).toBeGreaterThan(vocals.depth + 0.5);
  });

  it('gives a kind of instrument the same place whatever else is in the song', () => {
    expect(spots(['bass'])[0]).toEqual(spots(['drums', 'piano', 'bass'])[2]);
  });

  it('keeps every instrument on the stage with room around it', () => {
    const ids = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'strings', 'brass', 'winds', 'other', 'kazoo', 'theremin'];
    const placed = spots(ids);
    for (const spot of placed) {
      expect(Math.abs(spot.x)).toBeLessThanOrEqual(1);
      expect(spot.depth).toBeGreaterThanOrEqual(0);
      expect(spot.depth).toBeLessThanOrEqual(1);
    }
    for (let a = 0; a < placed.length; a++) for (let b = a + 1; b < placed.length; b++) expect(apart(placed[a], placed[b]), `${ids[a]} and ${ids[b]}`).toBeGreaterThan(0.2);
  });

  it('finds a place for an instrument it has never heard of', () => {
    expect(spots(['kazoo'])).toHaveLength(1);
  });
});
