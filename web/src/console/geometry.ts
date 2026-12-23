/** Sizes and places on the console, in units of one channel strip's width. Pure numbers, no drawing. */

export const BED = 3.5; // how deep the panel with the faders is, from the hinge under the meter bridge to the armrest
export const BRIDGE = 1.3; // how tall the meter bridge is
export const CENTER = 5; // how many strips wide the center section is, with the transport and the master fader
export const FADER = { top: 0.6, bottom: 3.05 }; // how far from the hinge a fader cap sits at each end of its travel
export const LOUDEST = 0.8; // how far across its meter a channel's needle stands at the instrument's own loudest

const VU_ZERO = 10 ** (-10 / 20); // the level a VU meter calls 0: 10 dB below full scale
const VU_FULL = 10 ** (3 / 20); // the top of its scale, +3 dB, as a multiple of that

const unit = (value: number) => Math.max(0, Math.min(1, value));

/** How far from the hinge a fader cap sits for a fader position from 0 (bottom) to 1 (top). */
export function capAt(position: number): number {
  return FADER.bottom + (FADER.top - FADER.bottom) * unit(position);
}

/** The fader position for a point this far from the hinge, kept inside the fader's travel. */
export function positionAt(distance: number): number {
  return unit((FADER.bottom - distance) / (FADER.bottom - FADER.top));
}

/** How far across its scale a channel's needle stands, from 0 to 1, for how brightly the instrument shows. */
export function channelNeedle(level: number): number {
  return unit(level) * LOUDEST;
}

/** How far across its scale a VU needle stands, from 0 to 1, for a level where 1 is full scale. */
export function needleAt(level: number): number {
  return unit(level / (VU_ZERO * VU_FULL));
}

/** Where a VU scale prints a decibel mark, as a share of the needle's swing. */
export function vuMark(decibels: number): number {
  return unit(10 ** (decibels / 20) / VU_FULL);
}

export interface Places {
  strips: number[]; // the middle of each instrument's strip, left to right
  center: number; // the left edge of the center section
  middle: number; // the middle of everything in use, where the engineer sits
}

/** Lays the instruments out side by side with the center section to their right. Every strip sits on a whole number, like the slots of a real frame. */
export function places(instruments: number): Places {
  const left = -Math.ceil((instruments + CENTER) / 2);
  return {
    strips: Array.from({ length: instruments }, (_, index) => left + index + 0.5),
    center: left + instruments,
    middle: left + (instruments + CENTER) / 2,
  };
}
