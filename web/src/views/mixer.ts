import { type Standing, type Strip, UNITY, faderGain, faderLabel, gains, standings } from '../audio/mix';
import type { Track } from '../types';
import { el } from '../ui/dom';

const MASTER_FLOOR_DB = 48; // the output meter runs from this far below full scale up to full scale
const READING_MS = 200; // how often the meters are read out to a screen reader

/** The page's own controls for one strip. They are not seen: the console is drawn in 3D over them. */
interface StripView {
  root: HTMLElement;
  mute: HTMLButtonElement;
  solo: HTMLButtonElement;
  fader: HTMLInputElement;
  meter: HTMLMeterElement;
}

/** How full the output meter is, from 0 to 1, for a level where 1 is full scale. */
export function masterFill(level: number): number {
  if (level <= 0) return 0;
  return Math.max(0, Math.min(1, 1 + (20 * Math.log10(level)) / MASTER_FLOOR_DB));
}

/**
 * Where every control of the console stands: a fader, mute and solo per instrument, and a master fader.
 * It tells its host whenever one of them moves. It also keeps a plain copy of the console in the page,
 * out of sight, so the keyboard and a screen reader can work the same controls the 3D console shows.
 */
export class Mixer {
  readonly element: HTMLElement;
  readonly strips: Strip[];
  master: number;

  private readonly views: StripView[];
  private readonly masterFader: HTMLInputElement;
  private readonly masterMeter = el('meter', { class: 'output', min: 0, max: 1, 'aria-label': 'Output level' });
  private readonly clear = el('button', { class: 'clear', onclick: () => this.reset() }, 'Clear solo and mute');
  private read = 0;

  constructor(private readonly tracks: Track[], faders: Record<string, number>, master: number, private readonly changed: () => void) {
    this.strips = tracks.map((track) => ({ fader: faders[track.id] ?? UNITY, muted: false, soloed: false }));
    this.master = master;
    this.views = tracks.map((track, index) => this.buildStrip(track, index));
    this.masterFader = this.buildFader('Master level', master, (position) => this.setMaster(position));
    const output = el('div', { class: 'channel master' }, el('span', {}, 'Master'), this.masterFader, this.masterMeter, this.clear);
    this.element = el('div', { class: 'mixer unseen' }, el('div', { class: 'strips' }, ...this.views.map((view) => view.root)), output);
    this.show();
  }

  standings(): Standing[] {
    return standings(this.strips);
  }

  gains(): number[] {
    return gains(this.strips);
  }

  masterGain(): number {
    return faderGain(this.master);
  }

  /** Each fader's position by instrument, to remember for the next visit. */
  faders(): Record<string, number> {
    return Object.fromEntries(this.tracks.map((track, index) => [track.id, this.strips[index].fader]));
  }

  setFader(index: number, position: number): void {
    if (!this.strips[index]) return;
    this.strips[index].fader = Math.max(0, Math.min(1, position));
    this.update();
  }

  setMaster(position: number): void {
    this.master = Math.max(0, Math.min(1, position));
    this.update();
  }

  toggleMute(index: number): void {
    if (!this.strips[index]) return;
    this.strips[index].muted = !this.strips[index].muted;
    this.update();
  }

  toggleSolo(index: number): void {
    if (!this.strips[index]) return;
    this.strips[index].soloed = !this.strips[index].soloed;
    this.update();
  }

  /** Lifts every mute and solo. The faders stay where they are. */
  reset(): void {
    for (const strip of this.strips) strip.muted = strip.soloed = false;
    this.update();
  }

  /** Reads the meters out, a few times a second. `levels` is how brightly each instrument shows, and `output` what reaches the speakers. */
  showLevels(levels: number[], output: number): void {
    const now = performance.now();
    if (now - this.read < READING_MS) return;
    this.read = now;
    this.views.forEach((view, index) => (view.meter.value = Number(levels[index].toFixed(2))));
    this.masterMeter.value = Number(masterFill(output).toFixed(2));
  }

  private update(): void {
    this.show();
    this.changed();
  }

  private show(): void {
    const all = this.standings();
    this.views.forEach((view, index) => {
      const strip = this.strips[index];
      view.root.dataset.standing = all[index];
      view.mute.setAttribute('aria-pressed', String(strip.muted));
      view.solo.setAttribute('aria-pressed', String(strip.soloed));
      view.fader.value = String(strip.fader);
      view.fader.setAttribute('aria-valuetext', `${faderLabel(strip.fader)} dB`);
    });
    this.masterFader.value = String(this.master);
    this.masterFader.setAttribute('aria-valuetext', `${faderLabel(this.master)} dB`);
    this.clear.disabled = !this.strips.some((strip) => strip.muted || strip.soloed);
  }

  private buildStrip(track: Track, index: number): StripView {
    const mute = el('button', { class: 'mute', onclick: () => this.toggleMute(index) }, `Mute ${track.name}`);
    const solo = el('button', { class: 'solo', onclick: () => this.toggleSolo(index) }, `Solo ${track.name}`);
    const fader = this.buildFader(`${track.name} level`, this.strips[index].fader, (position) => this.setFader(index, position));
    const meter = el('meter', { min: 0, max: 1, 'aria-label': `${track.name} is playing this loud` });
    return { root: el('div', { class: 'channel' }, el('span', {}, track.name), mute, solo, fader, meter), mute, solo, fader, meter };
  }

  private buildFader(label: string, position: number, moved: (position: number) => void): HTMLInputElement {
    const fader = el('input', { class: 'fader', type: 'range', min: '0', max: '1', step: '0.005', value: String(position), 'aria-label': label });
    fader.addEventListener('input', () => moved(Number(fader.value)));
    return fader;
  }
}
