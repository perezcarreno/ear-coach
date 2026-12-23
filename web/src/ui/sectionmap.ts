import type { Loop } from '../audio/clock';
import type { Standing } from '../audio/mix';
import { PAPER, VOLT, trackColor } from '../theme';
import type { Chart } from '../types';
import { fitCanvas } from './dom';

const SECTION_TINTS = ['#4a2f7a', '#1f5a73', '#74306b', '#2f3f8f', '#1e6a62', '#6a2f4f'];
const DRAG_PIXELS = 6;
const LABELS = 20; // pixels at the top for the section letters
const LANE = 7; // the height of one instrument's lane
const LANE_GAP = 2;
const QUIET = 0.28; // how much of its color a lane keeps while its instrument is silenced

export interface MapActions {
  seek(seconds: number): void;
  loop(start: number, end: number): void;
}

/** What a press and release on the map means. A drag only makes a loop while the player is picking a range. */
export function gesture(pressed: number, released: number, picking: boolean, dragSeconds: number): { loop: Loop } | { seek: number } | null {
  if (!picking) return { seek: released };
  if (Math.abs(released - pressed) < dragSeconds) return null;
  return { loop: { start: Math.min(pressed, released), end: Math.max(pressed, released) } };
}

/** How tall the map is, in pixels, for a song with this many instruments. */
export function mapHeight(tracks: number): number {
  return LABELS + tracks * (LANE + LANE_GAP) + LANE_GAP;
}

/** The top of an instrument's lane, counting instruments from 0. */
export function laneTop(index: number): number {
  return LABELS + LANE_GAP + index * (LANE + LANE_GAP);
}

/**
 * A strip across the top showing the sections of the song and where you are, with one lane per
 * instrument that is bright wherever that instrument plays.
 */
export class SectionMap {
  private pressed: number | null = null;
  private dragged: number | null = null;
  private picking = false;
  private standings: Standing[] = [];
  private readonly lanes = document.createElement('canvas'); // drawn once and reused until something changes
  private drawnFor = '';

  constructor(private readonly canvas: HTMLCanvasElement, private readonly chart: Chart, private readonly actions: MapActions) {
    canvas.style.height = `${mapHeight(chart.tracks.length)}px`;
    canvas.addEventListener('pointerdown', (event) => this.press(event));
    canvas.addEventListener('pointermove', (event) => this.move(event));
    canvas.addEventListener('pointerup', (event) => this.release(event));
    canvas.addEventListener('dblclick', (event) => this.loopSection(this.timeAt(event)));
  }

  /** Lanes of silenced instruments are drawn faint. */
  setStandings(standings: Standing[]): void {
    this.standings = standings;
  }

  /** While picking, a drag across the map marks the part to loop. Otherwise a click only moves the position. */
  pickRange(on: boolean): void {
    this.picking = on;
    this.canvas.classList.toggle('picking', on);
  }

  sectionAt(seconds: number) {
    return this.chart.sections.find((section) => seconds >= section.start && seconds < section.end) ?? null;
  }

  draw(time: number, loop: Loop | null): void {
    const { width, height, pen } = fitCanvas(this.canvas);
    const x = (seconds: number) => (seconds / this.chart.duration) * width;
    pen.clearRect(0, 0, width, height);
    this.drawSections(pen, x, height);
    pen.drawImage(this.lanesFor(width, height), 0, 0, width, height);
    const range = this.draft() ?? loop;
    if (range) {
      pen.fillStyle = 'rgba(5,4,12,0.7)'; // everything outside the loop goes dark
      pen.fillRect(0, 0, x(range.start), height);
      pen.fillRect(x(range.end), 0, width - x(range.end), height);
      pen.fillStyle = VOLT;
      pen.fillRect(x(range.start), 0, 3, height);
      pen.fillRect(x(range.end) - 3, 0, 3, height);
      pen.fillRect(x(range.start), 0, x(range.end) - x(range.start), 2);
      pen.fillRect(x(range.start), height - 2, x(range.end) - x(range.start), 2);
    }
    pen.fillStyle = PAPER;
    pen.fillRect(Math.round(x(time)) - 1, 0, 2, height);
  }

  private drawSections(pen: CanvasRenderingContext2D, x: (seconds: number) => number, height: number): void {
    pen.font = '600 12px "Instrument Sans Variable", sans-serif';
    pen.textBaseline = 'top';
    for (const section of this.chart.sections) {
      const kind = section.label.charCodeAt(0) - 65;
      const left = x(section.start);
      pen.fillStyle = SECTION_TINTS[kind % SECTION_TINTS.length];
      pen.fillRect(left + 1, 0, x(section.end) - left - 2, height);
      pen.fillStyle = 'rgba(233,236,255,0.75)';
      pen.fillText(section.label, left + 7, 5);
    }
  }

  /** The instrument lanes as a picture, redrawn only when the size or what is silenced changes. */
  private lanesFor(width: number, height: number): HTMLCanvasElement {
    const ratio = window.devicePixelRatio || 1;
    const drawn = `${width}x${height}@${ratio}:${this.standings.join()}`;
    if (drawn === this.drawnFor) return this.lanes;
    this.drawnFor = drawn;
    this.lanes.width = Math.round(width * ratio);
    this.lanes.height = Math.round(height * ratio);
    const pen = this.lanes.getContext('2d')!;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.fillStyle = 'rgba(7,6,14,0.62)'; // calms the section colors so the lanes read clearly
    pen.fillRect(0, LABELS, width, height - LABELS);
    this.chart.tracks.forEach((track, index) => {
      const standing = this.standings[index] ?? 'on';
      const strength = standing === 'muted' || standing === 'cut' ? QUIET : 1;
      const step = width / track.levels.length;
      pen.fillStyle = trackColor(track.id);
      track.levels.forEach((level, bin) => {
        if (!level) return;
        pen.globalAlpha = (level / 99) ** 1.5 * strength;
        pen.fillRect(bin * step, laneTop(index), Math.max(1, step + 0.5), LANE);
      });
    });
    pen.globalAlpha = 1;
    return this.lanes;
  }

  private timeAt(event: MouseEvent): number {
    const box = this.canvas.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    return Math.max(0, Math.min(1, share)) * this.chart.duration;
  }

  private dragSeconds(): number {
    return (DRAG_PIXELS / Math.max(1, this.canvas.clientWidth)) * this.chart.duration;
  }

  /** The range being dragged out right now, if any. */
  private draft(): Loop | null {
    if (this.pressed === null || this.dragged === null) return null;
    const move = gesture(this.pressed, this.dragged, this.picking, this.dragSeconds());
    return move && 'loop' in move ? move.loop : null;
  }

  private press(event: PointerEvent): void {
    this.canvas.setPointerCapture(event.pointerId);
    this.pressed = this.dragged = this.timeAt(event);
  }

  private move(event: PointerEvent): void {
    if (this.pressed !== null) this.dragged = this.timeAt(event);
  }

  private release(event: PointerEvent): void {
    if (this.pressed === null) return;
    const move = gesture(this.pressed, this.timeAt(event), this.picking, this.dragSeconds());
    this.pressed = this.dragged = null;
    if (!move) return;
    if ('loop' in move) this.actions.loop(move.loop.start, move.loop.end);
    else this.actions.seek(move.seek);
  }

  private loopSection(seconds: number): void {
    const section = this.sectionAt(seconds);
    if (section) this.actions.loop(section.start, section.end);
  }
}
