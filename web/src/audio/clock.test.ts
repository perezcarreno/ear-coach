import { describe, expect, it } from 'vitest';
import { positionAfter, usableLoop } from './clock';

describe('positionAfter', () => {
  it('moves forward from where playback started', () => {
    expect(positionAfter(10, 2.5, null, 100)).toBe(12.5);
  });

  it('stops at the end of the song', () => {
    expect(positionAfter(98, 5, null, 100)).toBe(100);
  });

  it('wraps back to the loop start each time it reaches the loop end', () => {
    const loop = { start: 20, end: 24 };
    expect(positionAfter(21, 2, loop, 100)).toBe(23);
    expect(positionAfter(21, 3, loop, 100)).toBe(20);
    expect(positionAfter(21, 8.5, loop, 100)).toBe(21.5);
  });

  it('never runs backwards while the sound is still on its way to the speakers', () => {
    expect(positionAfter(10, -0.02, null, 100)).toBe(10);
  });
});

describe('usableLoop', () => {
  it('puts the two ends in order', () => {
    expect(usableLoop(30, 12, 100)).toEqual({ start: 12, end: 30 });
  });

  it('keeps the loop inside the song', () => {
    expect(usableLoop(-3, 140, 100)).toEqual({ start: 0, end: 100 });
  });

  it('refuses a loop too short to hear', () => {
    expect(usableLoop(12, 12.1, 100)).toBeNull();
  });
});
