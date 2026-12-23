import * as THREE from 'three';
import { faderAt } from '../audio/mix';
import { BED, CENTER, FADER, vuMark } from './geometry';

const NAME_FONT = '"Instrument Sans Variable", system-ui, sans-serif';
const NUMBER_FONT = '"DM Mono", ui-monospace, monospace';
const PANEL = '#474c59'; // the console's painted metal: the blue-grey slate of a large studio desk
const CENTER_PANEL = '#414653';
const LEGEND = '#e4e6ee'; // what is printed on it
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

/** Painted metal with a fine brushed grain, and a seam down each side where two modules meet. */
function metal(pen: Pen, width: number, height: number, shade = PANEL): void {
  pen.fillStyle = shade;
  pen.fillRect(0, 0, width, height);
  for (let line = 0; line < height; line += 2) {
    pen.fillStyle = `rgba(255,255,255,${scatter(line) * 0.03})`;
    pen.fillRect(0, line, width, 1);
  }
  pen.fillStyle = 'rgba(0,0,0,0.6)';
  pen.fillRect(0, 0, 2, height);
  pen.fillStyle = 'rgba(255,255,255,0.1)';
  pen.fillRect(2, 0, 1, height);
}

/** The slot a fader runs in, with its decibel marks, drawn with its middle at `x`. */
function faderSlot(pen: Pen, x: number, scale: number): void {
  const y = (distance: number) => distance * scale;
  pen.fillStyle = 'rgba(0,0,0,0.28)'; // the recess the slot is cut into
  pen.beginPath();
  pen.roundRect(x - 9, y(FADER.top - 0.3), 18, y(FADER.bottom - FADER.top + 0.6), 6);
  pen.fill();
  pen.fillStyle = '#020204';
  pen.beginPath();
  pen.roundRect(x - 4, y(FADER.top - 0.24), 8, y(FADER.bottom - FADER.top + 0.48), 4);
  pen.fill();
  pen.font = `500 13px ${NUMBER_FONT}`;
  pen.textAlign = 'right';
  pen.textBaseline = 'middle';
  for (const mark of MARKS) {
    const at = y(FADER.bottom + (FADER.top - FADER.bottom) * faderAt(mark));
    pen.fillStyle = mark === 0 ? '#ffffff' : LEGEND;
    pen.fillRect(x - 21, at - 1, mark === 0 ? 11 : 8, 2);
    pen.fillRect(x + (mark === 0 ? 10 : 13), at - 1, mark === 0 ? 11 : 8, 2);
    pen.fillText(String(Math.abs(mark)), x - 24, at + 1);
  }
  pen.fillStyle = LEGEND;
  pen.fillRect(x - 21, y(FADER.bottom) - 1, 8, 2);
  pen.fillText('∞', x - 24, y(FADER.bottom) + 1);
}

/** One strip's share of the fader panel, with the fader slot at `slot` across it. It repeats across the console. */
export function bedTexture(slot: number): THREE.Texture {
  const height = 512;
  const [element, pen] = canvas(TILE, height);
  metal(pen, TILE, height);
  faderSlot(pen, TILE * slot, height / BED);
  return textured(element, true);
}

/** One strip's share of the meter bridge: a black screen behind glass, in a thin frame. */
export function bridgeTexture(): THREE.Texture {
  const height = 160;
  const [element, pen] = canvas(TILE, height);
  pen.fillStyle = '#101116';
  pen.fillRect(0, 0, TILE, height);
  pen.fillStyle = '#050507';
  pen.fillRect(3, 6, TILE - 6, height - 12);
  pen.strokeStyle = 'rgba(255,255,255,0.08)';
  pen.strokeRect(3.5, 6.5, TILE - 7, height - 13);
  return textured(element, true);
}

export interface Legend {
  text: string;
  x: number; // in strips from the section's left edge
  distance: number; // from the hinge
}

/** The center section's panel: the names of its controls, the well the jog wheel sits in and the master fader's slot. */
export function centerTexture(masterAt: number, legends: Legend[], wheel: { x: number; distance: number; radius: number }): THREE.Texture {
  const height = 512;
  const scale = height / BED;
  const [element, pen] = canvas(TILE * CENTER, height);
  metal(pen, TILE * CENTER, height, CENTER_PANEL);
  faderSlot(pen, masterAt * TILE, scale);
  // the wheel is round on the desk, and this picture is stretched to fit it, so the well is drawn as an ellipse
  pen.fillStyle = 'rgba(0,0,0,0.5)';
  pen.beginPath();
  pen.ellipse(wheel.x * TILE, wheel.distance * scale, (wheel.radius + 0.07) * TILE, (wheel.radius + 0.07) * scale, 0, 0, Math.PI * 2);
  pen.fill();
  pen.fillStyle = LEGEND;
  pen.font = `600 14px ${NAME_FONT}`;
  pen.textAlign = 'left';
  pen.textBaseline = 'middle';
  for (const legend of legends) {
    pen.save();
    pen.translate(legend.x * TILE, legend.distance * scale);
    pen.scale(1, scale / TILE); // so the letters are not squashed on the desk
    pen.fillText(legend.text, 0, 0);
    pen.restore();
  }
  return textured(element);
}

/** The name display over a strip: white letters on a dark screen, with a bar in the instrument's color. */
export function scribbleTexture(name: string, color: string): THREE.Texture {
  const [element, pen] = canvas(256, 77);
  pen.fillStyle = '#07080c';
  pen.fillRect(0, 0, 256, 77);
  pen.fillStyle = color;
  pen.fillRect(0, 0, 256, 10);
  pen.fillStyle = '#f4f5fa';
  pen.font = `600 42px ${NAME_FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(name.toUpperCase(), 128, 46, 244);
  return textured(element);
}

/** The top of a button: a pale cap with its name, which glows through when the button is lit. */
export function capTexture(label: string): THREE.Texture {
  const [element, pen] = cap();
  pen.fillStyle = '#0a0a12';
  pen.font = `700 ${label.length > 5 ? 38 : 50}px ${NAME_FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(label, 96, 68, 172);
  return textured(element);
}

export type Symbol = 'start' | 'rewind' | 'forward' | 'stop' | 'play' | 'pause' | 'cycle';

/** The top of a transport button, with the sign a tape machine uses for it. */
export function symbolTexture(symbol: Symbol): THREE.Texture {
  const [element, pen] = cap();
  pen.fillStyle = pen.strokeStyle = '#0a0a12';
  const triangle = (x: number, pointsRight: boolean, size = 30) => {
    const way = pointsRight ? 1 : -1;
    pen.beginPath();
    pen.moveTo(x - way * size * 0.5, 64 - size);
    pen.lineTo(x + way * size * 0.5, 64);
    pen.lineTo(x - way * size * 0.5, 64 + size);
    pen.fill();
  };
  if (symbol === 'play') triangle(100, true, 34);
  if (symbol === 'pause') [70, 108].forEach((x) => pen.fillRect(x, 32, 18, 64));
  if (symbol === 'stop') pen.fillRect(66, 34, 60, 60);
  if (symbol === 'rewind') [78, 112].forEach((x) => triangle(x, false));
  if (symbol === 'forward') [80, 114].forEach((x) => triangle(x, true));
  if (symbol === 'start') {
    pen.fillRect(58, 34, 12, 60);
    triangle(100, false);
  }
  if (symbol === 'cycle') {
    pen.lineWidth = 12;
    pen.beginPath();
    pen.arc(96, 66, 30, -0.3, Math.PI * 1.5);
    pen.stroke();
    pen.beginPath();
    pen.moveTo(92, 14);
    pen.lineTo(122, 36);
    pen.lineTo(92, 58);
    pen.fill();
  }
  return textured(element);
}

function cap(): [HTMLCanvasElement, Pen] {
  const [element, pen] = canvas(192, 128);
  pen.fillStyle = '#f1efe9';
  pen.fillRect(0, 0, 192, 128);
  pen.strokeStyle = 'rgba(0,0,0,0.3)';
  pen.lineWidth = 6;
  pen.strokeRect(3, 3, 186, 122);
  return [element, pen];
}

/** The maker's name across the hood of the meter bridge. */
export function brandTexture(): THREE.Texture {
  const [element, pen] = canvas(1024, 96);
  pen.fillStyle = '#eef0f6';
  pen.font = `600 46px ${NAME_FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText('Ear Coach  ·  Listening  Console', 512, 52);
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
