import { type Standing, type Strip, UNITY, faderGain, faderLabel, gains, standings } from '../audio/mix';
import { trackColor } from '../theme';
import type { Track } from '../types';
import { el } from '../ui/dom';

const MASTER_FLOOR_DB = 48; // the master meter runs from this far below full scale up to full scale

/** The parts of one channel strip that change while the song plays. */
interface StripView {
  root: HTMLElement;
  mute: HTMLButtonElement;
  solo: HTMLButtonElement;
  fader: HTMLInputElement;
  reading: HTMLElement;
  meter: HTMLElement;
}

/** How full the master meter is, from 0 to 1, for a level where 1 is full scale. */
export function masterFill(level: number): number {
  if (level <= 0) return 0;
  return Math.max(0, Math.min(1, 1 + (20 * Math.log10(level)) / MASTER_FLOOR_DB));
}

/**
 * The console: one channel strip per instrument with a fader, mute and solo, and a master fader.
 * It owns where every control stands and tells its host whenever one of them moves.
 */
export class Mixer {
  readonly element: HTMLElement;
  readonly strips: Strip[];
  master: number;

  private readonly views: StripView[];
  private readonly masterMeter = el('div', { class: 'meter-fill' });
  /** Lifts every mute and solo. It sits with the transport, where there is room for its name. */
  readonly clear = el('button', { class: 'button', title: 'Let every instrument sound again (0)', onclick: () => this.reset() }, 'Clear solo and mute');

  constructor(private readonly tracks: Track[], faders: Record<string, number>, master: number, private readonly changed: () => void) {
    this.strips = tracks.map((track) => ({ fader: faders[track.id] ?? UNITY, muted: false, soloed: false }));
    this.master = master;
    this.views = tracks.map((track, index) => this.buildStrip(track, index));
    this.element = el('div', { class: 'mixer' }, el('div', { class: 'strips' }, ...this.views.map((view) => view.root)), this.buildMaster());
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

  /** Moves the meters. `levels` is how brightly each instrument shows, 0 to 1, and `master` the output where 1 is full scale. */
  showLevels(levels: number[], master: number): void {
    this.views.forEach((view, index) => (view.meter.style.transform = `scaleY(${levels[index].toFixed(3)})`));
    this.masterMeter.style.transform = `scaleY(${masterFill(master).toFixed(3)})`;
    this.masterMeter.classList.toggle('over', master >= 1);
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
      view.mute.classList.toggle('on', strip.muted);
      view.mute.setAttribute('aria-pressed', String(strip.muted));
      view.solo.classList.toggle('on', strip.soloed);
      view.solo.setAttribute('aria-pressed', String(strip.soloed));
      view.reading.textContent = faderLabel(strip.fader);
    });
    this.clear.disabled = !this.strips.some((strip) => strip.muted || strip.soloed);
  }

  private buildStrip(track: Track, index: number): StripView {
    const mute = el('button', { class: 'mute', title: `Mute ${track.name} (Shift ${index + 1})`, onclick: () => this.toggleMute(index) }, 'M');
    const solo = el('button', { class: 'solo', title: `Solo ${track.name} (${index + 1})`, onclick: () => this.toggleSolo(index) }, 'S');
    const fader = this.buildFader(`${track.name} level`, this.strips[index].fader, (position) => (this.strips[index].fader = position));
    const reading = el('span', { class: 'reading' });
    const meter = el('div', { class: 'meter-fill' });
    const root = el(
      'div',
      { class: 'channel', style: `--color:${trackColor(track.id)}` },
      el('span', { class: 'channel-name', title: track.name }, track.name),
      el('div', { class: 'channel-buttons' }, mute, solo),
      el('div', { class: 'channel-fader' }, el('div', { class: 'meter' }, meter), fader),
      reading,
      el('span', { class: 'channel-key' }, index < 9 ? String(index + 1) : ''),
    );
    return { root, mute, solo, fader, reading, meter };
  }

  private buildMaster(): HTMLElement {
    const reading = el('span', { class: 'reading' }, faderLabel(this.master));
    const fader = this.buildFader('Master level', this.master, (position) => {
      this.master = position;
      reading.textContent = faderLabel(position);
    });
    return el(
      'div',
      { class: 'channel master' },
      el('span', { class: 'channel-name' }, 'Master'),
      el('div', { class: 'channel-buttons' }, el('span', { class: 'out' }, 'Out')),
      el('div', { class: 'channel-fader' }, el('div', { class: 'meter' }, this.masterMeter), fader),
      reading,
      el('span', { class: 'channel-key' }),
    );
  }

  /** A vertical fader. A double click puts it back at unity, as on a console's 0 mark. */
  private buildFader(label: string, position: number, moved: (position: number) => void): HTMLInputElement {
    const fader = el('input', { class: 'fader', type: 'range', min: '0', max: '1', step: '0.005', value: String(position), 'aria-label': label, title: 'Double-click for 0 dB' });
    fader.addEventListener('input', () => {
      moved(Number(fader.value));
      this.update();
    });
    fader.addEventListener('dblclick', () => {
      fader.value = String(UNITY);
      moved(UNITY);
      this.update();
    });
    return fader;
  }
}
