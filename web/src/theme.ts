export const INK = '#07060e';
export const PAPER = '#e9ecff';
export const VOLT = '#fcee0a';

/** One neon color per kind of instrument, the same on its channel strip, its lane on the map and its place on stage. */
const TRACK_COLORS: Record<string, string> = {
  vocals: '#ff2bc2',
  drums: '#ff8a1f',
  bass: '#8f6bff',
  guitar: '#3dff8a',
  piano: '#1fd9ff',
  strings: '#ff5d7a',
  brass: '#ffc02e',
  winds: '#2ef5d0',
  other: '#b8c4ff',
};
const SPARE_COLORS = ['#4d7cff', '#c8ff3d', '#ff7bf0', '#7be0ff'];

/** The color of a track. A kind this app has no color for gets a spare one that stays the same from visit to visit. */
export function trackColor(id: string): string {
  if (TRACK_COLORS[id]) return TRACK_COLORS[id];
  let sum = 0;
  for (const letter of id) sum += letter.charCodeAt(0);
  return SPARE_COLORS[sum % SPARE_COLORS.length];
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
