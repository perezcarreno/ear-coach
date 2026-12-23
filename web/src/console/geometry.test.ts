import { describe, expect, it } from 'vitest';
import { CENTER, FADER, LOUDEST, capAt, channelNeedle, needleAt, places, positionAt, vuMark } from './geometry';

describe('fader travel', () => {
  it('runs from the bottom of the slot to the top', () => {
    expect(capAt(0)).toBe(FADER.bottom);
    expect(capAt(1)).toBeCloseTo(FADER.top);
    expect(capAt(7)).toBeCloseTo(FADER.top);
  });

  it('reads a position back from where the cap is, and stops at the ends', () => {
    expect(positionAt(capAt(0.3))).toBeCloseTo(0.3);
    expect(positionAt(FADER.bottom + 1)).toBe(0);
    expect(positionAt(FADER.top - 1)).toBe(1);
  });
});

describe('meters', () => {
  it('swings a channel needle further the louder the instrument is, just past 0 at its loudest', () => {
    expect(channelNeedle(0)).toBe(0);
    expect(channelNeedle(0.5)).toBeCloseTo(LOUDEST / 2);
    expect(channelNeedle(3)).toBe(LOUDEST);
    expect(LOUDEST).toBeGreaterThan(vuMark(0));
  });

  it('puts 0 VU at 10 dB below full scale and pins the needle past +3', () => {
    expect(needleAt(10 ** (-10 / 20))).toBeCloseTo(vuMark(0), 3);
    expect(needleAt(0)).toBe(0);
    expect(needleAt(1)).toBe(1);
    expect(vuMark(3)).toBeCloseTo(1, 3);
  });
});

describe('places', () => {
  it('sets the strips side by side on whole slots, left of the center section', () => {
    const { strips, center } = places(4);
    expect(strips.map((x) => x - strips[0])).toEqual([0, 1, 2, 3]);
    expect(Number.isInteger(strips[0] - 0.5)).toBe(true);
    expect(center).toBe(strips[3] + 0.5);
  });

  it('seats the engineer in the middle of what is in use', () => {
    const { strips, center, middle } = places(6);
    expect(middle).toBeCloseTo((strips[0] - 0.5 + center + CENTER) / 2);
  });
});
