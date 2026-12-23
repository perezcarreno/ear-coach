import { describe, expect, it } from 'vitest';
import { gesture, laneTop, mapHeight } from './sectionmap';

describe('gesture', () => {
  it('moves the position on a click', () => {
    expect(gesture(10, 10, false, 0.5)).toEqual({ seek: 10 });
  });

  it('never makes a loop from a click that slipped, only moves the position', () => {
    expect(gesture(10, 11.2, false, 0.5)).toEqual({ seek: 11.2 });
  });

  it('makes a loop from a drag while picking a range, in either direction', () => {
    expect(gesture(10, 18, true, 0.5)).toEqual({ loop: { start: 10, end: 18 } });
    expect(gesture(18, 10, true, 0.5)).toEqual({ loop: { start: 10, end: 18 } });
  });

  it('does nothing on a plain click while picking a range', () => {
    expect(gesture(10, 10.2, true, 0.5)).toBeNull();
  });
});

describe('instrument lanes', () => {
  it('grows the map by one lane for every instrument', () => {
    expect(mapHeight(6) - mapHeight(5)).toBe(laneTop(1) - laneTop(0));
  });

  it('keeps every lane inside the map, under the section letters', () => {
    expect(laneTop(0)).toBeGreaterThanOrEqual(20);
    expect(laneTop(5) + 7).toBeLessThanOrEqual(mapHeight(6));
  });
});
