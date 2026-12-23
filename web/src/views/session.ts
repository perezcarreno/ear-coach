import { api } from '../api';
import { usableLoop } from '../audio/clock';
import { Engine } from '../audio/engine';
import { brightness, settle } from '../audio/meter';
import { Console } from '../console/desk';
import { type Settings, loadSettings, saveSettings } from '../settings';
import { Stage } from '../stage/scene';
import { clock } from '../theme';
import type { Chart } from '../types';
import { moreText } from '../ui/progress';
import { CHEVRON_LEFT, el, icon } from '../ui/dom';
import { SectionMap } from '../ui/sectionmap';
import { Mixer } from './mixer';

const SPEEDS = [50, 60, 70, 80, 90, 100];
const SKIP_SECONDS = 5;
const MORE_POLL_MS = 3000;

/** One song open on the console: the stage shows what each instrument is doing, and the console decides what you hear. */
export class Session {
  private readonly engine: Engine;
  private readonly settings: Settings = loadSettings();
  private readonly mixer: Mixer;
  private readonly stageHost = el('div', { class: 'stage-view' });
  private readonly consoleHost = el('div', { class: 'console-view' });
  private readonly mapCanvas = el('canvas', { class: 'map' });
  private readonly timeLabel = el('span', { class: 'time' }, '0:00');
  private readonly playButton = el('button', { class: 'play', onclick: () => this.toggle() }, 'Play');
  private readonly sectionButton = el('button', { class: 'button', title: 'Repeat the section the song is in (L)', onclick: () => this.loopSection() });
  private readonly rangeButton = el('button', { class: 'button', title: 'Then drag across the strip to mark the part to repeat', onclick: () => this.pickRange(true) }, 'Loop a range');
  private readonly loopName = el('strong', {});
  private readonly loopRange = el('span', { class: 'range' });
  /** The loop controls show one of three states: choose a loop, mark a range, or the loop that is on. */
  private readonly loopChoices = el('div', { class: 'loop-state' }, this.sectionButton, this.rangeButton);
  private readonly loopMarking = el(
    'div',
    { class: 'loop-state' },
    el('span', { class: 'loop-note' }, 'Drag across the strip to mark the part to repeat.'),
    el('button', { class: 'button', onclick: () => this.pickRange(false) }, 'Cancel'),
  );
  private readonly loopOn = el(
    'div',
    { class: 'loop-state' },
    el('span', { class: 'loop-text' }, this.loopName, this.loopRange),
    el('button', { class: 'button', title: 'Stop repeating (Esc)', onclick: () => this.clearLoop() }, 'Stop loop'),
  );
  private readonly loopBox = el('div', { class: 'loop' }, this.loopChoices, this.loopMarking, this.loopOn);
  private readonly busy = el('div', { class: 'busy' }, 'Loading the recordings');
  private readonly speedButtons = new Map<number, HTMLButtonElement>();
  private readonly map: SectionMap;
  private readonly stage: Stage;
  private readonly console: Console;
  private speed = 100;
  private readonly shown: number[]; // how brightly each instrument shows right now, 0 to 1
  private picking = false;
  private sectionShown: string | null = null;
  private frameId = 0;
  private lastFrame = performance.now();
  private closed = false;
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private readonly moreLine = el('span', { class: 'more', hidden: true });
  private readonly moreButton = el('button', { class: 'button more', hidden: true, onclick: () => reopen() }, 'New instruments are ready. Show them');
  private moreTimer = 0;
  private outdated = false; // the second pass has finished, and this screen still shows the tracks from before it

  static async open(root: HTMLElement, songId: string): Promise<Session> {
    const chart = await api.chart(songId);
    const session = new Session(root, songId, chart);
    await session.loadSpeed(100);
    void session.watchSecondPass(false);
    return session;
  }

  private constructor(root: HTMLElement, private readonly songId: string, private readonly chart: Chart) {
    this.engine = new Engine(chart.tracks.map((track) => track.id));
    this.shown = chart.tracks.map(() => 0);
    this.mixer = new Mixer(chart.tracks, this.settings.faders[songId] ?? {}, this.settings.master, () => this.mixed());
    this.map = new SectionMap(this.mapCanvas, chart, {
      seek: (seconds) => this.engine.seek(seconds),
      loop: (start, end) => this.setLoop(start, end),
    });
    const strip = el('div', { class: 'strip' }, this.loopBox, this.mapCanvas);
    const stage = el('div', { class: 'stage' }, this.stageHost, this.busy);
    const desk = el('div', { class: 'desk' }, this.consoleHost, this.buildTransport(), this.mixer.element);
    root.replaceChildren(el('div', { class: 'session' }, this.buildTop(), strip, stage, desk));
    this.stage = new Stage(this.stageHost, chart.tracks, (index) => this.mixer.toggleSolo(index));
    this.console = new Console(this.consoleHost, chart.tracks, {
      fader: (index, position) => this.mixer.setFader(index, position),
      master: (position) => this.mixer.setMaster(position),
      mute: (index) => this.mixer.toggleMute(index),
      solo: (index) => this.mixer.toggleSolo(index),
      play: () => this.toggle(),
      stop: () => this.stop(),
      start: () => this.toStart(),
      skip: (way) => this.engine.seek(this.engine.time() + way * SKIP_SECONDS),
      cycle: () => (this.engine.loop ? this.clearLoop() : this.loopSection()),
      speed: (percent) => void this.loadSpeed(percent),
      clear: () => this.mixer.reset(),
    });

    this.engine.onStop = () => this.showPlaying();
    window.addEventListener('keydown', this.onKey);
    root.addEventListener('click', (event) => {
      // a clicked button keeps the keyboard focus, and Space would press it again instead of playing
      (event.target as HTMLElement).closest('button')?.blur();
    });
    this.mixed(false);
    this.showPlaying();
    this.showSpeed();
    this.showLoop();
    this.showSection(0);
    this.frameId = requestAnimationFrame(() => this.frame());
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.moreTimer);
    cancelAnimationFrame(this.frameId);
    window.removeEventListener('keydown', this.onKey);
    this.stage.dispose();
    this.console.dispose();
    this.engine.dispose();
  }

  private buildTop(): HTMLElement {
    const found = this.chart.tracks.length === 1 ? '1 instrument' : `${this.chart.tracks.length} instruments`;
    return el(
      'header',
      { class: 'bar top' },
      el('a', { class: 'back', href: '#/' }, icon(CHEVRON_LEFT), 'Library'),
      el('h1', {}, this.chart.title),
      el('span', { class: 'tempo' }, `${Math.round(this.chart.tempo)} BPM`),
      el('span', { class: 'tempo' }, found),
      this.moreLine,
      this.moreButton,
      el('span', { class: 'spacer' }),
      el('span', { class: 'tip' }, 'Press SOLO on a strip, or click an instrument on stage, to hear it alone.'),
    );
  }

  /** The page's own play and speed buttons. Like the mixer's, they are out of sight under the 3D console. */
  private buildTransport(): HTMLElement {
    const speeds = el('div', { class: 'speeds' });
    for (const speed of SPEEDS) {
      const button = el('button', { onclick: () => void this.loadSpeed(speed) }, `${speed}% speed`);
      this.speedButtons.set(speed, button);
      speeds.append(button);
    }
    const start = el('button', { onclick: () => this.toStart() }, 'Back to the start');
    const back = el('button', { onclick: () => this.engine.seek(this.engine.time() - SKIP_SECONDS) }, `Back ${SKIP_SECONDS} seconds`);
    const on = el('button', { onclick: () => this.engine.seek(this.engine.time() + SKIP_SECONDS) }, `Forward ${SKIP_SECONDS} seconds`);
    return el('div', { class: 'transport unseen' }, this.playButton, start, back, on, this.timeLabel, speeds);
  }

  /** Something on the console moved: pass it on to the sound, the map and the next visit. */
  private mixed(remember = true): void {
    const gains = this.mixer.gains();
    this.chart.tracks.forEach((track, index) => this.engine.setGain(track.id, gains[index]));
    this.engine.setMaster(this.mixer.masterGain());
    this.map.setStandings(this.mixer.standings());
    this.console.setStrips(this.mixer.strips, this.mixer.standings(), this.mixer.master);
    if (!remember) return;
    this.settings.master = this.mixer.master;
    this.settings.faders[this.songId] = this.mixer.faders();
    saveSettings(this.settings);
  }

  private async loadSpeed(speed: number): Promise<void> {
    if (this.outdated) return reopen(); // the slowed copies now hold the new instruments, not the ones on screen
    this.busy.textContent = speed === 100 ? 'Loading the recordings' : `Slowing the recordings to ${speed}%`;
    this.busy.hidden = false;
    try {
      await this.engine.load(this.songId, speed, this.chart.duration);
      if (this.closed) return;
      this.speed = speed;
      this.showSpeed();
      this.busy.hidden = true;
    } catch (problem) {
      this.busy.textContent = (problem as Error).message;
    }
  }

  private frame(): void {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const time = this.engine.time();
    this.chart.tracks.forEach((track, index) => {
      this.shown[index] = settle(this.shown[index], brightness(this.engine.level(track.id), track.peak), seconds);
    });
    const output = this.engine.masterLevels();
    this.mixer.showLevels(this.shown, Math.max(...output));
    this.stage.frame(this.shown, this.mixer.standings(), seconds);
    this.console.frame(this.shown, output, seconds);
    this.map.draw(time, this.engine.loop);
    this.showSection(time);
    const said = `${clock(time)} / ${clock(this.chart.duration)}`;
    if (said !== this.timeLabel.textContent) this.timeLabel.textContent = said;
    this.console.setTime(said, time);
    this.frameId = requestAnimationFrame(() => this.frame());
  }

  private toggle(): void {
    this.engine.toggle();
    this.showPlaying();
    if (this.outdated && !this.engine.playing) reopen();
  }

  /**
   * Follows the second pass while this song is open. When it ends, the song's recordings have been
   * replaced, so the screen opens again with the new instruments: at once if nothing is playing,
   * otherwise at the next pause or on the button.
   */
  private async watchSecondPass(running: boolean): Promise<void> {
    const song = await api
      .library()
      .then((library) => library.ready.find((each) => each.id === this.songId))
      .catch(() => undefined);
    if (this.closed) return;
    const more = song?.more ?? null;
    this.moreLine.hidden = !more;
    if (more) {
      this.moreLine.textContent = moreText(more);
    } else if (running && song) {
      this.outdated = true;
      this.moreButton.hidden = false;
      if (!this.engine.playing) reopen();
      return;
    }
    if (more || !song) this.moreTimer = window.setTimeout(() => void this.watchSecondPass(Boolean(more) || running), MORE_POLL_MS);
  }

  /** The stop button: stops the song where it is, and from a stop goes back to the start. */
  private stop(): void {
    if (this.engine.playing) this.toggle();
    else this.toStart();
  }

  /** Back to the start of the song, or of the part that repeats. */
  private toStart(): void {
    this.engine.seek(this.engine.loop?.start ?? 0);
  }

  private showPlaying(): void {
    this.playButton.textContent = this.engine.playing ? 'Pause' : 'Play';
    this.console.setPlaying(this.engine.playing);
  }

  private showSpeed(): void {
    this.speedButtons.forEach((button, each) => button.setAttribute('aria-pressed', String(each === this.speed)));
    this.console.setSpeed(this.speed);
  }

  private setLoop(start: number, end: number): void {
    this.engine.setLoop(usableLoop(start, end, this.chart.duration));
    this.pickRange(false);
    this.showLoop();
  }

  private clearLoop(): void {
    this.engine.setLoop(null);
    this.pickRange(false);
    this.showLoop();
  }

  private loopSection(): void {
    const section = this.map.sectionAt(this.engine.time());
    if (section) this.setLoop(section.start, section.end);
  }

  /** Turns on picking: the next drag across the section strip marks the part to repeat. */
  private pickRange(on: boolean): void {
    this.picking = on;
    this.map.pickRange(on);
    this.showLoop();
  }

  /** Says plainly whether a loop is on, and which part it repeats. */
  private showLoop(): void {
    const { loop } = this.engine;
    const on = Boolean(loop) && !this.picking;
    this.console.setLooping(Boolean(loop));
    this.loopMarking.hidden = !this.picking;
    this.loopOn.hidden = !on;
    this.loopChoices.hidden = on || this.picking;
    this.loopBox.classList.toggle('on', on);
    if (!loop) return;
    const section = this.chart.sections.find((each) => Math.abs(each.start - loop.start) < 0.01 && Math.abs(each.end - loop.end) < 0.01);
    this.loopName.textContent = section ? `Looping section ${section.label}` : 'Looping a range';
    this.loopRange.textContent = `${clock(loop.start)} to ${clock(loop.end)}`;
  }

  /** Names the section the song is in on its loop button. */
  private showSection(time: number): void {
    const label = this.map.sectionAt(time)?.label ?? '';
    if (label === this.sectionShown) return;
    this.sectionShown = label;
    this.sectionButton.hidden = !label;
    this.sectionButton.textContent = `Loop section ${label}`;
  }

  private key(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const actions: Record<string, () => void> = {
      Space: () => this.toggle(),
      ArrowLeft: () => this.engine.seek(this.engine.time() - SKIP_SECONDS),
      ArrowRight: () => this.engine.seek(this.engine.time() + SKIP_SECONDS),
      Home: () => this.toStart(),
      KeyL: () => this.loopSection(),
      Escape: () => this.clearLoop(),
      Digit0: () => this.mixer.reset(),
    };
    const strip = /^Digit[1-9]$/.test(event.code) ? Number(event.code.slice(5)) - 1 : -1;
    const action = strip >= 0 ? () => (event.shiftKey ? this.mixer.toggleMute(strip) : this.mixer.toggleSolo(strip)) : actions[event.code];
    if (!action) return;
    event.preventDefault();
    action();
  }
}

/** Opens the song on screen again from what the library holds now. */
function reopen(): void {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
