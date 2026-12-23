import { UNITY } from './audio/mix';

const KEY = 'ear-coach';

/** What the mixer remembers between visits: the master fader, and each song's faders by instrument. */
export interface Settings {
  master: number;
  faders: Record<string, Record<string, number>>;
}

export function loadSettings(): Settings {
  const fresh: Settings = { master: UNITY, faders: {} };
  try {
    return { ...fresh, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return fresh;
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
