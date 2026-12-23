import { describe, expect, it } from 'vitest';
import { brightness, loudness, settle } from './meter';

describe('loudness', () => {
  it('is zero for silence and for no samples at all', () => {
    expect(loudness(new Float32Array(64))).toBe(0);
    expect(loudness(new Float32Array(0))).toBe(0);
  });

  it('is the root mean square of the samples', () => {
    expect(loudness(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
  });
});

describe('brightness', () => {
  it('is full at the track’s own loudest level, however quiet that is', () => {
    expect(brightness(0.02, 0.02)).toBe(1);
    expect(brightness(0.5, 0.2)).toBe(1);
  });

  it('halves every 18 dB below that, and is out at 36', () => {
    expect(brightness(0.1 * 10 ** (-18 / 20), 0.1)).toBeCloseTo(0.5);
    expect(brightness(0.1 * 10 ** (-40 / 20), 0.1)).toBe(0);
  });

  it('is dark for silence or a track with no peak', () => {
    expect(brightness(0, 0.1)).toBe(0);
    expect(brightness(0.1, 0)).toBe(0);
  });
});

describe('settle', () => {
  it('rises faster than it falls', () => {
    const up = settle(0, 1, 0.016);
    const down = 1 - settle(1, 0, 0.016);
    expect(up).toBeGreaterThan(down * 2);
  });

  it('gets there in the end', () => {
    expect(settle(0.2, 0.8, 10)).toBeCloseTo(0.8);
  });
});
