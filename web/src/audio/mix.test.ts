import { describe, expect, it } from 'vitest';
import { type Strip, UNITY, faderAt, faderGain, faderLabel, gains, standings } from './mix';

const strip = (over: Partial<Strip> = {}): Strip => ({ fader: UNITY, muted: false, soloed: false, ...over });

describe('faders', () => {
  it('leaves the recording alone at unity, and is silent at the bottom', () => {
    expect(faderGain(UNITY)).toBe(1);
    expect(faderGain(0)).toBe(0);
  });

  it('adds about 6 dB at the top of its travel', () => {
    expect(20 * Math.log10(faderGain(1))).toBeCloseTo(6.2, 1);
  });

  it('has a place for every decibel mark, which is where that gain is reached', () => {
    expect(faderAt(0)).toBe(UNITY);
    expect(20 * Math.log10(faderGain(faderAt(-20)))).toBeCloseTo(-20);
    expect(faderAt(40)).toBe(1);
  });

  it('is printed in decibels', () => {
    expect(faderLabel(UNITY)).toBe('0.0');
    expect(faderLabel(1)).toBe('+6.2');
    expect(faderLabel(0.5)).toBe('-8.8');
    expect(faderLabel(0)).toBe('-∞');
  });
});

describe('mute and solo', () => {
  it('plays every strip at its fader when nothing is pressed', () => {
    expect(gains([strip(), strip({ fader: 0 })])).toEqual([1, 0]);
  });

  it('silences a muted strip', () => {
    expect(standings([strip({ muted: true }), strip()])).toEqual(['muted', 'on']);
    expect(gains([strip({ muted: true }), strip()])).toEqual([0, 1]);
  });

  it('silences every strip that is not soloed once one is', () => {
    const strips = [strip({ soloed: true }), strip(), strip({ soloed: true }), strip({ muted: true })];
    expect(standings(strips)).toEqual(['solo', 'cut', 'solo', 'cut']);
    expect(gains(strips)).toEqual([1, 0, 1, 0]);
  });

  it('lets a soloed strip sound even when it is also muted', () => {
    expect(gains([strip({ muted: true, soloed: true }), strip()])).toEqual([1, 0]);
  });
});
