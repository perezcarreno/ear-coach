import * as THREE from 'three';

const NAME_FONT = '"Instrument Sans Variable", system-ui, sans-serif';

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

function textured(element: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A small repeatable pseudo-random number, so the theater looks the same on every visit. */
export function scatter(seed: number): number {
  const wave = Math.sin(seed * 127.1) * 43758.5453;
  return wave - Math.floor(wave);
}

/** An instrument's name for the sign at its place on stage. Drawn white so its material can tint it. */
export function nameTexture(name: string): THREE.Texture {
  const [element, pen] = canvas(512, 128);
  pen.fillStyle = '#ffffff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = `600 76px ${NAME_FONT}`;
  pen.fillText(name.toUpperCase(), 256, 68, 492);
  return textured(element);
}

let glow: THREE.Texture | null = null;

/** A soft round patch of light: the pool on the floor under an instrument, and the flare of its lamp. */
export function glowTexture(): THREE.Texture {
  if (glow) return glow;
  const [element, pen] = canvas(256, 256);
  const fade = pen.createRadialGradient(128, 128, 0, 128, 128, 128);
  fade.addColorStop(0, 'rgba(255,255,255,0.95)');
  fade.addColorStop(0.3, 'rgba(255,255,255,0.42)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 256, 256);
  return (glow = textured(element));
}

/** Black stage boards running from the back wall to the front edge, worn where the feet go. */
export function boardsTexture(): THREE.Texture {
  const [element, pen] = canvas(2048, 512);
  pen.fillStyle = '#0b0a16';
  pen.fillRect(0, 0, 2048, 512);
  const boards = 64;
  for (let board = 0; board < boards; board++) {
    const x = (board / boards) * 2048;
    pen.fillStyle = `rgba(120,110,255,${0.015 + scatter(board) * 0.045})`;
    pen.fillRect(x + 1, 0, 2048 / boards - 2, 512);
    pen.fillStyle = 'rgba(0,0,0,0.8)';
    pen.fillRect(x, 0, 1.5, 512);
    for (let scuff = 0; scuff < 5; scuff++) {
      pen.fillStyle = `rgba(200,200,255,${scatter(board * 7 + scuff) * 0.03})`;
      pen.fillRect(x + 3, scatter(board + scuff * 3.1) * 512, 2048 / boards - 6, 2 + scatter(scuff + board) * 30);
    }
  }
  return textured(element);
}

/** The criss-cross of a lighting truss, seen from the house. Clear between its tubes. */
export function trussTexture(): THREE.Texture {
  const [element, pen] = canvas(1024, 32);
  pen.strokeStyle = '#ffffff';
  pen.lineWidth = 3.5;
  pen.strokeRect(0, 2, 1024, 28);
  pen.lineWidth = 2;
  pen.beginPath();
  for (let x = 0; x < 1024; x += 32) {
    pen.moveTo(x, 30);
    pen.lineTo(x + 16, 2);
    pen.lineTo(x + 32, 30);
  }
  pen.stroke();
  return textured(element);
}

/** Light washing up a wall from the floor: full at the bottom, gone a little way up. */
export function washTexture(): THREE.Texture {
  const [element, pen] = canvas(8, 256);
  const rise = pen.createLinearGradient(0, 256, 0, 0);
  rise.addColorStop(0, 'rgba(255,255,255,0.9)');
  rise.addColorStop(0.35, 'rgba(255,255,255,0.3)');
  rise.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = rise;
  pen.fillRect(0, 0, 8, 256);
  return textured(element);
}
