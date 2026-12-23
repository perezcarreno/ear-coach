/** One channel of the console: where its fader sits, and its mute and solo buttons. */
export interface Strip {
  fader: number; // 0 at the bottom of its travel, 1 at the top
  muted: boolean;
  soloed: boolean;
}

export type Standing = 'solo' | 'on' | 'muted' | 'cut'; // cut: silenced because another strip is soloed

export const UNITY = 0.75; // the fader position that leaves the recording as loud as it is
const CURVE = 2.5; // how fast the fader falls away below unity. The top of the travel adds about 6 dB

/** How much a fader position turns the sound up or down: 0 is silence, 1 is unchanged. */
export function faderGain(position: number): number {
  return (Math.max(0, Math.min(1, position)) / UNITY) ** CURVE;
}

/** Where a fader sits to turn the sound up or down by this many decibels. The marks beside a fader are drawn with it. */
export function faderAt(decibels: number): number {
  return Math.max(0, Math.min(1, UNITY * 10 ** (decibels / (20 * CURVE))));
}

/** The same in decibels, as a console prints it beside the fader. */
export function faderLabel(position: number): string {
  const gain = faderGain(position);
  if (gain < 0.001) return '-∞';
  const decibels = 20 * Math.log10(gain);
  if (Math.abs(decibels) < 0.05) return '0.0';
  return `${decibels > 0 ? '+' : '-'}${Math.abs(decibels).toFixed(1)}`;
}

/**
 * Where each strip stands, as on a live console: once any strip is soloed, only soloed strips sound.
 * Solo wins over mute on the same strip, so one click on solo always lets you hear that instrument.
 */
export function standings(strips: Strip[]): Standing[] {
  const anySolo = strips.some((strip) => strip.soloed);
  return strips.map((strip) => {
    if (strip.soloed) return 'solo';
    if (anySolo) return 'cut';
    return strip.muted ? 'muted' : 'on';
  });
}

/** How loud each strip plays: its fader when it sounds, nothing when it is muted or cut by a solo. */
export function gains(strips: Strip[]): number[] {
  return standings(strips).map((standing, index) => (standing === 'solo' || standing === 'on' ? faderGain(strips[index].fader) : 0));
}
