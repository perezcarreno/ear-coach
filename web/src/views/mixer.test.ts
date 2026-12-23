import { describe, expect, it } from 'vitest';
import { masterFill } from './mixer';

describe('master meter', () => {
  it('is full at full scale and empty in silence', () => {
    expect(masterFill(1)).toBe(1);
    expect(masterFill(2)).toBe(1);
    expect(masterFill(0)).toBe(0);
  });

  it('is half full 24 dB below full scale', () => {
    expect(masterFill(10 ** (-24 / 20))).toBeCloseTo(0.5);
  });
});
