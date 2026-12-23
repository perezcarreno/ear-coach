import * as THREE from 'three';
import { faderAt } from '../audio/mix';
import { BED, BRIDGE, CENTER, FADER, RISE, vuMark } from './geometry';

const NAME_FONT = '"Instrument Sans Variable", system-ui, sans-serif';
const NUMBER_FONT = '"DM Mono", ui-monospace, monospace';
const PANEL = '#2a2d39'; // the console's painted metal
const LEGEND = '#c5c8d6'; // what is printed on it
const TILE = 128; // pixels across one strip
const MARKS = [6, 3, 0, -5, -10, -20, -30, -40]; // the decibel marks beside a fader

type Pen = CanvasRenderingContext2D;

function canvas(width: number, height: number): [HTMLCanvasElement, Pen] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

function textured(element: HTMLCanvasElement, repeats = false): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeats) texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

/** A small repeatable pseudo-random number, so the console looks the same on every visit. */
export function scatter(seed: number): number {
  const wave = Math.sin(seed * 127.1) * 43758.5453;
  return wave - Math.floor(wave);
}

/** Painted metal with a fine brushed grain, and a seam down each side where two strips meet. */
function metal(pen: Pen, width: number, height: number, shade = PANEL): void {
  pen.fillStyle = shade;
  pen.fillRect(0, 0, width, height);
  for (let line = 0; line < height; line += 2) {
    pen.fillStyle = `rgba(255,255,255,${scatter(line) * 0.025})`;
    pen.fillRect(0, line, width, 1);
  }
  pen.fillStyle = 'rgba(0,0,0,0.55)';
  pen.fillRect(0, 0, 2, height);
  pen.fillStyle = 'rgba(255,255,255,0.07)';
  pen.fillRect(2, 0, 1, height);
}

/** The slot a fader runs in, with its decibel marks, drawn with its middle at `x`. */
function faderSlot(pen: Pen, x: number, scale: number): void {
  const y = (distance: number) => distance * scale;
  pen.fillStyle = '#05050a';
  pen.beginPath();
  pen.roundRect(x - 5, y(FADER.top - 0.2), 10, y(FADER.bottom - FADER.top + 0.4), 5);
  pen.fill();
  pen.font = `500 15px ${NUMBER_FONT}`;
  pen.textAlign = 'right';
  pen.textBaseline = 'middle';
  for (const mark of MARKS) {
    const at = y(FADER.bottom + (FADER.top - FADER.bottom) * faderAt(mark));
    pen.fillStyle = mark === 0 ? '#ffffff' : LEGEND;
    pen.fillRect(x - 26, at - 1, mark === 0 ? 16 : 11, 2);
    pen.fillText(String(Math.abs(mark)), x - 30, at + 1);
  }
  pen.fillStyle = LEGEND;
  pen.fillRect(x - 26, y(FADER.bottom) - 1, 11, 2);
  pen.fillText('∞', x - 30, y(FADER.bottom) + 1);
}

/** One strip's share of the fader panel. It repeats across the whole console. */
export function bedTexture(): THREE.Texture {
  const height = 512;
  const [element, pen] = canvas(TILE, height);
  metal(pen, TILE, height);
  faderSlot(pen, TILE * 0.62, height / BED);
  return textured(element, true);
}

/** One strip's share of the sloping panel: a ring of marks around each knob. */
export function riseTexture(knobs: number[]): THREE.Texture {
  const height = 224;
  const [element, pen] = canvas(TILE, height);
  metal(pen, TILE, height, '#252833');
  pen.fillStyle = LEGEND;
  for (const distance of knobs) {
    const y = height * (1 - distance / RISE);
    for (let dot = 0; dot <= 10; dot++) {
      const turn = Math.PI * (0.75 + (dot / 10) * 1.5);
      pen.beginPath();
      pen.arc(TILE / 2 + Math.cos(turn) * 36, y + Math.sin(turn) * 36, dot % 5 === 0 ? 2.4 : 1.4, 0, Math.PI * 2);
      pen.fill();
    }
  }
  return textured(element, true);
}

/** One strip's share of the meter bridge: a dark window for the lights, with marks beside it. */
export function bridgeTexture(): THREE.Texture {
  const height = 176;
  const [element, pen] = canvas(TILE, height);
  metal(pen, TILE, height, '#1c1e28');
  const y = (up: number) => height * (1 - up / BRIDGE);
  pen.fillStyle = '#030306';
  pen.beginPath();
  pen.roundRect(TILE / 2 - 28, y(BRIDGE - 0.1), 56, y(0.1) - y(BRIDGE - 0.1), 4);
  pen.fill();
  pen.fillStyle = 'rgba(197,200,214,0.5)';
  for (let mark = 0; mark < 5; mark++) pen.fillRect(TILE / 2 + 32, y(0.16 + mark * 0.17), 8, 1.5);
  return textured(element, true);
}

/** The center section's panel, with the names of its controls and the master fader's slot. */
export function centerTexture(masterAt: number, legends: { text: string; x: number; distance: number }[]): THREE.Texture {
  const height = 512;
  const [element, pen] = canvas(TILE * CENTER, height);
  metal(pen, TILE * CENTER, height, '#232631');
  faderSlot(pen, masterAt * TILE, height / BED);
  pen.fillStyle = LEGEND;
  pen.font = `600 15px ${NAME_FONT}`;
  pen.textAlign = 'left';
  pen.textBaseline = 'middle';
  for (const legend of legends) pen.fillText(legend.text, legend.x * TILE, (legend.distance / BED) * height);
  return textured(element);
}

/** A strip of colored tape with an instrument's name on it, the way engineers label a console. */
export function tapeTexture(name: string, color: string): THREE.Texture {
  const [element, pen] = canvas(256, 104);
  pen.fillStyle = color;
  pen.fillRect(0, 0, 256, 104);
  pen.fillStyle = 'rgba(255,255,255,0.16)';
  pen.fillRect(0, 0, 256, 6);
  pen.fillStyle = '#07060e';
  pen.font = `700 50px ${NAME_FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(name.toUpperCase(), 128, 56, 236);
  return textured(element);
}

/** The top of a button: a pale cap with its name, which glows through when the button is lit. */
export function capTexture(label: string): THREE.Texture {
  const [element, pen] = canvas(192, 128);
  pen.fillStyle = '#d7d9e6';
  pen.fillRect(0, 0, 192, 128);
  pen.strokeStyle = 'rgba(0,0,0,0.35)';
  pen.lineWidth = 6;
  pen.strokeRect(3, 3, 186, 122);
  pen.fillStyle = '#0a0a12';
  pen.font = `700 ${label.length > 5 ? 38 : 50}px ${NAME_FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(label, 96, 68, 172);
  return textured(element);
}

export const VU = { width: 512, height: 300, pivot: 372, reach: 268, swing: 0.84 }; // the face in pixels, and the needle's swing in radians each way

/** The face of a VU meter: a cream dial with its scale, and red above 0. */
export function vuTexture(): THREE.Texture {
  const [element, pen] = canvas(VU.width, VU.height);
  const glow = pen.createRadialGradient(256, 330, 40, 256, 250, 380);
  glow.addColorStop(0, '#fff3cf');
  glow.addColorStop(1, '#d9b877');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, VU.width, VU.height);
  const turn = (share: number) => -Math.PI / 2 + (share * 2 - 1) * VU.swing;
  const arc = (from: number, to: number, color: string, width: number) => {
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.beginPath();
    pen.arc(256, VU.pivot, VU.reach - 26, turn(from), turn(to));
    pen.stroke();
  };
  arc(0, vuMark(0), '#16130c', 3);
  arc(vuMark(0), 1, '#c0261d', 9);
  pen.font = `500 19px ${NUMBER_FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  for (const mark of [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]) {
    const angle = turn(vuMark(mark));
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    pen.strokeStyle = pen.fillStyle = mark > 0 ? '#c0261d' : '#16130c';
    pen.lineWidth = 3;
    pen.beginPath();
    pen.moveTo(256 + cos * (VU.reach - 26), VU.pivot + sin * (VU.reach - 26));
    pen.lineTo(256 + cos * (VU.reach - 6), VU.pivot + sin * (VU.reach - 6));
    pen.stroke();
    if (mark !== -2 && mark !== 2) pen.fillText(String(Math.abs(mark)), 256 + cos * (VU.reach + 14), VU.pivot + sin * (VU.reach + 14));
  }
  pen.fillStyle = '#16130c';
  pen.font = `700 34px ${NAME_FONT}`;
  pen.fillText('VU', 256, 236);
  return textured(element);
}

/** A window of glowing digits, redrawn only when what it says changes. */
export class Readout {
  readonly texture: THREE.CanvasTexture;
  private readonly pen: Pen;
  private said = '';

  constructor() {
    const [element, pen] = canvas(512, 96);
    this.pen = pen;
    this.texture = textured(element);
    this.say(' ');
  }

  say(text: string): void {
    if (text === this.said) return;
    this.said = text;
    const { pen } = this;
    pen.fillStyle = '#060308';
    pen.fillRect(0, 0, 512, 96);
    pen.fillStyle = '#ff8a1f';
    pen.font = `500 60px ${NUMBER_FONT}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(text, 256, 52);
    this.texture.needsUpdate = true;
  }
}
