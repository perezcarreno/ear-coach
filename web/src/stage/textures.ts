import * as THREE from 'three';

const NAME_FONT = '"Instrument Sans Variable", system-ui, sans-serif';

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

function textured(element: HTMLCanvasElement): THREE.Texture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A small repeatable pseudo-random number, so the theater looks the same on every visit. */
function scatter(seed: number): number {
  const wave = Math.sin(seed * 127.1) * 43758.5453;
  return wave - Math.floor(wave);
}

/** An instrument's name for the sign over its place on stage. Drawn white so its material can tint it. */
export function nameTexture(name: string): THREE.Texture {
  const [element, pen] = canvas(512, 128);
  pen.fillStyle = '#ffffff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = `600 76px ${NAME_FONT}`;
  pen.fillText(name.toUpperCase(), 256, 68, 492);
  return textured(element);
}

let pool: THREE.Texture | null = null;

/** A soft round patch of light, for the floor under an instrument. */
export function poolTexture(): THREE.Texture {
  if (pool) return pool;
  const [element, pen] = canvas(256, 256);
  const glow = pen.createRadialGradient(128, 128, 0, 128, 128, 128);
  glow.addColorStop(0, 'rgba(255,255,255,0.9)');
  glow.addColorStop(0.35, 'rgba(255,255,255,0.4)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, 256, 256);
  return (pool = textured(element));
}

let beam: THREE.Texture | null = null;

/** A beam of light in haze: bright at the lamp, fading on its way down, soft at both edges. */
export function beamTexture(): THREE.Texture {
  if (beam) return beam;
  const [element, pen] = canvas(64, 256);
  const fall = pen.createLinearGradient(0, 0, 0, 256);
  fall.addColorStop(0, 'rgba(255,255,255,0.95)');
  fall.addColorStop(0.5, 'rgba(255,255,255,0.4)');
  fall.addColorStop(1, 'rgba(255,255,255,0.08)');
  pen.fillStyle = fall;
  pen.fillRect(0, 0, 64, 256);
  return (beam = textured(element));
}

/** Dark stage boards running from the back wall to the front edge. */
export function boardsTexture(): THREE.Texture {
  const [element, pen] = canvas(1024, 256);
  pen.fillStyle = '#100e22';
  pen.fillRect(0, 0, 1024, 256);
  for (let board = 0; board < 48; board++) {
    const x = (board / 48) * 1024;
    pen.fillStyle = `rgba(110,96,255,${0.02 + scatter(board) * 0.05})`;
    pen.fillRect(x + 1, 0, 1024 / 48 - 2, 256);
    pen.fillStyle = 'rgba(3,2,10,0.7)';
    pen.fillRect(x, 0, 1.5, 256);
  }
  return textured(element);
}

/** A heavy curtain: vertical folds that catch a little light. */
export function curtainTexture(): THREE.Texture {
  const [element, pen] = canvas(1024, 64);
  for (let x = 0; x < 1024; x++) {
    const fold = 0.5 + 0.5 * Math.sin(x * 0.11 + Math.sin(x * 0.023) * 2.4);
    const shade = Math.round(10 + fold * 26);
    pen.fillStyle = `rgb(${Math.round(shade * 0.75)},${Math.round(shade * 0.55)},${Math.round(shade * 1.6)})`;
    pen.fillRect(x, 0, 1, 64);
  }
  return textured(element);
}
