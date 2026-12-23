import * as THREE from 'three';

/** The two materials an instrument is drawn with: a dark body that glows from inside, and bright outlines. */
export interface Look {
  body: THREE.MeshStandardMaterial;
  lines: THREE.LineBasicMaterial;
}

const TURN = Math.PI / 2;

/** Builds an instrument out of simple shapes, each with its edges outlined. */
class Builder {
  readonly group = new THREE.Group();

  constructor(private readonly look: Look) {}

  add(shape: THREE.BufferGeometry, at: [number, number, number], turn: [number, number, number] = [0, 0, 0], stretch: [number, number, number] = [1, 1, 1]): this {
    const part = new THREE.Mesh(shape, this.look.body);
    part.position.set(...at);
    part.rotation.set(...turn);
    part.scale.set(...stretch);
    part.add(new THREE.LineSegments(new THREE.EdgesGeometry(shape, 28), this.look.lines));
    this.group.add(part);
    return this;
  }

  box(size: [number, number, number], at: [number, number, number], turn?: [number, number, number]): this {
    return this.add(new THREE.BoxGeometry(...size), at, turn);
  }

  /** An upright cylinder, unless it is turned. */
  drum(radius: number, height: number, at: [number, number, number], turn?: [number, number, number], stretch?: [number, number, number]): this {
    return this.add(new THREE.CylinderGeometry(radius, radius, height, 20), at, turn, stretch);
  }

  pole(height: number, at: [number, number, number], turn?: [number, number, number]): this {
    return this.add(new THREE.CylinderGeometry(0.025, 0.025, height, 6), at, turn);
  }
}

/** A singer at a microphone. */
function vocals(make: Builder): void {
  make.add(new THREE.CapsuleGeometry(0.24, 0.75, 4, 12), [0, 1.0, 0]);
  make.add(new THREE.SphereGeometry(0.19, 14, 10), [0, 1.82, 0]);
  make.drum(0.26, 0.04, [0, 0.02, 0.55]).pole(1.5, [0, 0.77, 0.55]);
  make.drum(0.06, 0.2, [0, 1.56, 0.5], [TURN * 0.7, 0, 0]);
}

/** A drum kit seen from the front: the bass drum, toms and snare around it, cymbals above. */
function drums(make: Builder): void {
  make.drum(0.5, 0.42, [0, 0.52, 0], [TURN, 0, 0]);
  make.drum(0.21, 0.18, [-0.26, 1.2, 0.05], [0.5, 0, 0]).drum(0.23, 0.2, [0.26, 1.2, 0.05], [0.5, 0, 0]);
  make.drum(0.25, 0.16, [-0.78, 0.82, 0.25]).pole(0.74, [-0.78, 0.37, 0.25]);
  make.drum(0.31, 0.5, [0.82, 0.5, 0.2]);
  make.drum(0.26, 0.03, [-1.15, 1.08, 0.2]).pole(1.06, [-1.15, 0.53, 0.2]);
  make.drum(0.36, 0.02, [-0.72, 1.72, -0.25], [0.3, 0, 0.15]).pole(1.7, [-0.72, 0.85, -0.25]);
  make.drum(0.4, 0.02, [0.78, 1.6, -0.25], [0.3, 0, -0.15]).pole(1.58, [0.78, 0.79, -0.25]);
}

/** A grand piano with its lid up, seen from the side as on a concert stage. */
function piano(make: Builder): void {
  make.box([2.3, 0.34, 1.45], [0, 0.95, 0]);
  make.box([2.2, 0.04, 1.4], [0.05, 1.5, -0.3], [0.62, 0, 0]);
  make.box([0.3, 0.1, 1.3], [-1.28, 0.9, 0]);
  for (const [x, z] of [[-0.95, 0.55], [-0.95, -0.55], [0.95, 0]]) make.box([0.1, 0.78, 0.1], [x, 0.39, z]);
  make.box([0.4, 0.08, 0.9], [-1.75, 0.5, 0]).box([0.06, 0.46, 0.06], [-1.75, 0.23, 0.35]).box([0.06, 0.46, 0.06], [-1.75, 0.23, -0.35]);
}

/** A guitar or bass leaning in front of its amplifier. */
function stringed(make: Builder, body: number, neck: number, amp: [number, number, number]): void {
  make.box(amp, [0.5, amp[1] / 2, -0.35]);
  make.drum(amp[0] * 0.3, 0.02, [0.5, amp[1] * 0.55, -0.35 + amp[2] / 2 + 0.01], [TURN, 0, 0]);
  make.drum(body, 0.09, [-0.4, 0.55, 0.2], [TURN, 0, 0.25], [1, 1, 1.25]);
  make.drum(body * 0.8, 0.09, [-0.47, 0.55 + body * 1.2, 0.2], [TURN, 0, 0.25], [1, 1, 1.1]);
  make.box([0.07, neck, 0.04], [-0.47 - Math.sin(0.25) * (neck / 2 + body * 1.9), 0.55 + Math.cos(0.25) * (neck / 2 + body * 1.9), 0.2], [0, 0, 0.25]);
}

/** A cello on its spike beside a music stand, for the bowed strings. */
function strings(make: Builder): void {
  make.drum(0.36, 0.14, [0, 0.62, 0], [TURN, 0, 0], [1, 1, 1.15]);
  make.drum(0.28, 0.14, [0, 1.12, 0], [TURN, 0, 0]);
  make.box([0.07, 0.75, 0.05], [0, 1.72, 0]).pole(0.3, [0, 0.15, 0]);
  musicStand(make, 0.9);
}

/** A trumpet on a stand, its bell toward the audience. */
function brass(make: Builder): void {
  make.pole(1.2, [0, 0.6, 0]).drum(0.25, 0.03, [0, 0.02, 0]);
  make.drum(0.05, 0.9, [0, 1.3, 0], [TURN, 0, 0]);
  make.add(new THREE.CylinderGeometry(0.06, 0.3, 0.42, 20, 1, true), [0, 1.3, 0.62], [-TURN, 0, 0]);
  for (const z of [-0.2, -0.1, 0]) make.drum(0.035, 0.2, [0, 1.42, z]);
  musicStand(make, -0.9);
}

/** A saxophone and a flute on stands, for the winds. */
function winds(make: Builder): void {
  make.drum(0.07, 1.0, [-0.3, 0.95, 0], [0, 0, 0.3]);
  make.add(new THREE.TorusGeometry(0.16, 0.07, 8, 12, Math.PI), [-0.02, 0.5, 0], [0, 0, Math.PI]);
  make.add(new THREE.CylinderGeometry(0.09, 0.2, 0.3, 16, 1, true), [0.14, 0.68, 0], [0, 0, 0]);
  make.drum(0.035, 1.1, [0.7, 1.15, 0], [0, 0, TURN * 0.92]).pole(1.1, [0.7, 0.55, 0]);
}

/** A keyboard on its stand beside a speaker, for the sounds that have no track of their own. */
function other(make: Builder): void {
  make.box([1.5, 0.12, 0.45], [-0.2, 1.0, 0.1]);
  make.box([0.06, 1.35, 0.06], [-0.2, 0.5, 0.1], [0, 0, 0.75]).box([0.06, 1.35, 0.06], [-0.2, 0.5, 0.1], [0, 0, -0.75]);
  make.box([0.7, 1.3, 0.5], [1.15, 0.65, -0.2]);
  make.drum(0.22, 0.02, [1.15, 0.45, 0.06], [TURN, 0, 0]).drum(0.12, 0.02, [1.15, 0.98, 0.06], [TURN, 0, 0]);
}

function musicStand(make: Builder, x: number): void {
  make.pole(1.1, [x, 0.55, 0.3]).box([0.5, 0.36, 0.03], [x, 1.2, 0.3], [-0.3, 0, 0]);
}

const SHAPES: Record<string, (make: Builder) => void> = {
  vocals,
  drums,
  piano,
  strings,
  brass,
  winds,
  other,
  guitar: (make) => stringed(make, 0.22, 0.7, [0.8, 0.75, 0.4]),
  bass: (make) => stringed(make, 0.26, 0.95, [0.95, 1.35, 0.5]),
};

/** The shape that stands for a kind of instrument on stage. A kind this app has no shape for gets the keyboard and speaker. */
export function buildProp(kind: string, look: Look): THREE.Group {
  const make = new Builder(look);
  (SHAPES[kind] ?? other)(make);
  return make.group;
}
