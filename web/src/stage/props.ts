import * as THREE from 'three';

/** What an instrument is drawn with: a dark glossy body, parts that light up as it plays, and thin outlines. */
export interface Look {
  body: THREE.MeshStandardMaterial;
  glow: THREE.MeshStandardMaterial;
  lines: THREE.LineBasicMaterial;
}

type Triple = [number, number, number];

const TURN = Math.PI / 2;
const STILL: Triple = [0, 0, 0];

const box = (width: number, height: number, depth: number) => new THREE.BoxGeometry(width, height, depth);
const tube = (top: number, bottom: number, height: number, sides = 20) => new THREE.CylinderGeometry(top, bottom, height, sides);
const ring = (radius: number, thick: number) => new THREE.TorusGeometry(radius, thick, 8, 28);
const ball = (radius: number) => new THREE.SphereGeometry(radius, 18, 12);
const slab = (outline: THREE.Shape, thick: number) => new THREE.ExtrudeGeometry(outline, { depth: thick, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 16 });
const turned = (profile: [number, number][]) => new THREE.LatheGeometry(profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 28);

/** Builds an instrument out of shapes. Solid parts are outlined, lit parts glow with the music. */
class Builder {
  private into = new THREE.Group();
  readonly group = this.into;

  constructor(private readonly look: Look) {}

  solid(shape: THREE.BufferGeometry, at: Triple, turn: Triple = STILL, stretch: Triple = [1, 1, 1]): this {
    const part = this.place(new THREE.Mesh(shape, this.look.body), at, turn, stretch);
    part.add(new THREE.LineSegments(new THREE.EdgesGeometry(shape, 32), this.look.lines));
    return this;
  }

  lit(shape: THREE.BufferGeometry, at: Triple, turn: Triple = STILL, stretch: Triple = [1, 1, 1]): this {
    this.place(new THREE.Mesh(shape, this.look.glow), at, turn, stretch);
    return this;
  }

  /** Builds some parts together, so they can be moved, turned and sized as one thing. */
  together(at: Triple, turn: Triple, size: number, build: () => void): this {
    const outer = this.into;
    this.into = new THREE.Group();
    this.into.position.set(...at);
    this.into.rotation.set(...turn);
    this.into.scale.setScalar(size);
    outer.add(this.into);
    build();
    this.into = outer;
    return this;
  }

  private place(part: THREE.Mesh, at: Triple, turn: Triple, stretch: Triple): THREE.Mesh {
    part.position.set(...at);
    part.rotation.set(...turn);
    part.scale.set(...stretch);
    this.into.add(part);
    return part;
  }
}

/** A pole on a round weighted base. */
function stand(make: Builder, x: number, z: number, height: number): void {
  make.solid(tube(0.24, 0.26, 0.04, 24), [x, 0.02, z]).solid(tube(0.02, 0.02, height, 8), [x, height / 2, z]);
}

/** A music stand with its little lamp on. */
function musicStand(make: Builder, x: number, z: number): void {
  make.together([x, 0, z], STILL, 1, () => {
    for (const leg of [0, 1, 2]) make.solid(tube(0.012, 0.012, 0.5, 6), [0, 0.2, 0], [0, (leg * Math.PI * 2) / 3, 1.05]);
    make.solid(tube(0.016, 0.016, 1.05, 8), [0, 0.6, 0]);
    make.solid(box(0.52, 0.34, 0.02), [0, 1.22, 0.02], [-0.32, 0, 0]);
    make.lit(box(0.44, 0.03, 0.05), [0, 1.41, 0.02]);
  });
}

/** A floor monitor: a wedge that points its speaker up at the player. */
function wedge(make: Builder, x: number, z: number, turn: number): void {
  const side = new THREE.Shape([[0, 0], [0.56, 0], [0.56, 0.14], [0.2, 0.36], [0, 0.36]].map(([a, b]) => new THREE.Vector2(a, b)));
  make.together([x, 0, z], [0, turn, 0], 0.7, () => make.solid(slab(side, 0.6).translate(-0.28, 0, -0.3), STILL));
}

/** A singer's place: a classic microphone on its stand, between two floor monitors. */
function vocals(make: Builder): void {
  stand(make, 0, 0, 1.42);
  make.together([0, 1.44, 0], [0.3, 0, 0], 1.7, () => {
    make.solid(tube(0.07, 0.055, 0.2), [0, 0.08, 0]);
    make.lit(ring(0.074, 0.012), [0, 0.19, 0], [TURN, 0, 0]);
    make.lit(ball(0.105), [0, 0.3, 0], STILL, [1, 1.25, 1]);
    for (const rib of [0.24, 0.3, 0.36]) make.solid(ring(0.107, 0.008), [0, rib, 0], [TURN, 0, 0]);
  });
  wedge(make, -0.95, 0.4, 0.5);
  wedge(make, 0.95, 0.4, Math.PI - 0.5);
}

/** A drum with a head that lights up. It stands upright unless it is turned. */
function drum(make: Builder, radius: number, depth: number, at: Triple, turn: Triple = STILL): void {
  make.together(at, turn, 1, () => {
    make.solid(tube(radius, radius, depth, 28), STILL);
    make.lit(tube(radius * 0.93, radius * 0.93, 0.012, 28), [0, depth / 2 + 0.008, 0]);
    make.solid(ring(radius, 0.018), [0, depth / 2, 0], [TURN, 0, 0]).solid(ring(radius, 0.018), [0, -depth / 2, 0], [TURN, 0, 0]);
  });
}

function cymbal(make: Builder, radius: number, at: Triple, tilt: Triple): void {
  make.solid(tube(0.014, 0.014, at[1], 6), [at[0], at[1] / 2, at[2]]);
  make.together(at, tilt, 1, () => {
    make.solid(turned([[0.001, 0.05], [radius * 0.18, 0.05], [radius * 0.26, 0.02], [radius, 0]]), STILL);
    make.lit(ring(radius, 0.008), [0, 0, 0], [TURN, 0, 0]);
  });
}

/** A drum kit seen from the front: the bass drum, toms over it, snare and floor tom at the sides, cymbals above. */
function drums(make: Builder): void {
  drum(make, 0.5, 0.42, [0, 0.52, 0], [TURN, 0, 0]);
  drum(make, 0.2, 0.2, [-0.27, 1.17, 0.02], [0.55, 0, 0]);
  drum(make, 0.23, 0.22, [0.27, 1.17, 0.02], [0.55, 0, 0]);
  drum(make, 0.3, 0.5, [0.86, 0.52, 0.15], [0.12, 0, 0]);
  drum(make, 0.25, 0.15, [-0.78, 0.8, 0.25], [0.2, 0, 0]);
  make.solid(tube(0.014, 0.014, 0.72, 6), [-0.78, 0.36, 0.25]);
  make.solid(tube(0.2, 0.2, 0.08, 20), [0, 0.52, -0.9]).solid(tube(0.02, 0.02, 0.5, 6), [0, 0.25, -0.9]);
  cymbal(make, 0.24, [-1.16, 1.05, 0.15], STILL);
  cymbal(make, 0.24, [-1.16, 1.1, 0.15], [Math.PI, 0, 0]);
  cymbal(make, 0.36, [-0.7, 1.72, -0.3], [0.32, 0, 0.16]);
  cymbal(make, 0.4, [0.8, 1.6, -0.3], [0.32, 0, -0.16]);
}

/** A grand piano from above: straight along the back, curved toward the audience. */
function pianoOutline(): THREE.Shape {
  const line = new THREE.Shape();
  line.moveTo(-1.15, 0.75);
  line.lineTo(1.0, 0.75);
  line.quadraticCurveTo(1.3, 0.75, 1.3, 0.45);
  line.bezierCurveTo(1.3, 0.0, 0.5, 0.15, 0.2, -0.3);
  line.bezierCurveTo(0.0, -0.6, -0.2, -0.75, -0.5, -0.75);
  line.lineTo(-1.15, -0.75);
  return line;
}

/** A grand piano with its lid up, side on as on a concert stage. The strings under the lid light up. */
function piano(make: Builder): void {
  const flat: Triple = [-TURN, 0, 0];
  make.solid(slab(pianoOutline(), 0.3), [0, 0.72, 0], flat);
  make.lit(slab(pianoOutline(), 0.01), [0, 1.03, 0], flat, [0.9, 0.86, 1]);
  make.together([0, 1.05, -0.75], [-0.62, 0, 0], 1, () => make.solid(slab(pianoOutline(), 0.03), [0, 0, 0.75], flat));
  make.solid(tube(0.012, 0.012, 0.95, 6), [0.75, 1.42, 0.12], [-0.2, 0, 0]);
  make.solid(box(0.32, 0.07, 1.42), [-1.27, 0.87, 0]).solid(box(0.05, 0.17, 1.36), [-1.16, 1.02, 0]);
  make.lit(box(0.17, 0.025, 1.3), [-1.3, 0.92, 0]);
  for (const [x, z] of [[-0.95, 0.58], [-0.95, -0.58], [1.0, -0.42]]) make.solid(tube(0.07, 0.045, 0.72, 10), [x, 0.36, z]);
  make.solid(box(0.08, 0.5, 0.3), [-0.95, 0.42, 0]);
  make.solid(box(0.4, 0.07, 0.85), [-1.9, 0.5, 0]);
  for (const z of [-0.36, 0.36]) make.solid(box(0.05, 0.47, 0.05), [-1.9, 0.235, z]);
}

function guitarOutline(): THREE.Shape {
  const line = new THREE.Shape();
  line.moveTo(0, -0.3);
  line.bezierCurveTo(0.26, -0.3, 0.26, -0.02, 0.17, 0.02);
  line.bezierCurveTo(0.12, 0.06, 0.2, 0.16, 0.19, 0.26);
  line.bezierCurveTo(0.12, 0.2, 0.08, 0.14, 0.04, 0.14);
  line.lineTo(-0.04, 0.14);
  line.bezierCurveTo(-0.08, 0.14, -0.14, 0.22, -0.2, 0.3);
  line.bezierCurveTo(-0.22, 0.16, -0.12, 0.06, -0.17, 0.02);
  line.bezierCurveTo(-0.26, -0.02, -0.26, -0.3, 0, -0.3);
  return line;
}

/** An electric guitar or bass leaning on its stand, strings toward the audience. */
function guitar(make: Builder, x: number, size: number, neck: number): void {
  stand(make, x, -0.16, 0.5 * size);
  make.together([x, 0.4 * size, 0], [-0.2, 0, 0.06], size, () => {
    make.solid(slab(guitarOutline(), 0.05), STILL);
    make.solid(box(0.06, neck, 0.03), [0, 0.14 + neck / 2, 0.04]).solid(box(0.09, 0.17, 0.025), [0, 0.22 + neck, 0.035]);
    make.lit(box(0.036, neck + 0.36, 0.008), [0, neck / 2 - 0.02, 0.068]);
    make.lit(box(0.12, 0.03, 0.012), [0, -0.02, 0.07]).lit(box(0.12, 0.03, 0.012), [0, -0.12, 0.07]);
  });
}

/** An amplifier: a cabinet with speakers that light up, and a strip of controls. */
function amp(make: Builder, x: number, width: number, height: number, speakers: [number, number][]): void {
  make.solid(box(width, height, 0.42), [x, height / 2, -0.35]);
  for (const [across, up] of speakers) make.lit(ring(0.15, 0.014), [x + across, up, -0.135]).lit(tube(0.05, 0.05, 0.01, 16), [x + across, up, -0.135], [TURN, 0, 0]);
  make.lit(box(width * 0.8, 0.03, 0.02), [x, height - 0.07, -0.135]);
}

function celloOutline(): THREE.Shape {
  const line = new THREE.Shape();
  line.moveTo(0, -0.38);
  line.bezierCurveTo(0.3, -0.38, 0.3, -0.08, 0.17, -0.02);
  line.bezierCurveTo(0.11, 0.02, 0.11, 0.08, 0.17, 0.12);
  line.bezierCurveTo(0.26, 0.18, 0.22, 0.4, 0, 0.4);
  line.bezierCurveTo(-0.22, 0.4, -0.26, 0.18, -0.17, 0.12);
  line.bezierCurveTo(-0.11, 0.08, -0.11, 0.02, -0.17, -0.02);
  line.bezierCurveTo(-0.3, -0.08, -0.3, -0.38, 0, -0.38);
  return line;
}

/** A cello leaning back on its spike beside a music stand, for the bowed strings. */
function strings(make: Builder): void {
  make.together([0.2, 0.72, 0], [-0.24, 0, 0], 1.25, () => {
    make.solid(slab(celloOutline(), 0.14), STILL);
    make.solid(box(0.05, 0.52, 0.05), [0, 0.64, 0.1]).solid(tube(0.05, 0.05, 0.09, 12), [0, 0.93, 0.1], [0, 0, TURN]);
    make.solid(box(0.07, 0.62, 0.02), [0, 0.42, 0.17]).solid(tube(0.012, 0.012, 0.3, 6), [0, -0.52, 0.07]);
    make.lit(box(0.04, 1.05, 0.008), [0, 0.3, 0.19]);
  });
  make.solid(tube(0.01, 0.01, 1.3, 6), [0.62, 0.9, 0.2], [0, 0, 0.5]);
  musicStand(make, -0.85, 0.3);
}

/** A trumpet on a stand, bell toward the audience, for the brass. */
function brass(make: Builder): void {
  stand(make, 0.25, 0, 1.1);
  make.together([0.25, 1.28, 0.1], [-0.28, 0, 0], 1.7, () => {
    make.solid(turned([[0.03, 0], [0.034, 0.2], [0.055, 0.32], [0.11, 0.4], [0.2, 0.44]]), [0, 0, 0.1], [TURN, 0, 0]);
    make.lit(ring(0.2, 0.012), [0, 0, 0.54]);
    make.solid(tube(0.026, 0.026, 0.62, 12), [0, 0, -0.2], [TURN, 0, 0]);
    make.solid(new THREE.TorusGeometry(0.1, 0.024, 8, 24), [0, -0.1, -0.2], [0, TURN, 0], [2.1, 1, 1]);
    for (const z of [-0.1, -0.2, -0.3]) make.solid(tube(0.03, 0.03, 0.2, 12), [0, 0, z]).lit(ball(0.03), [0, 0.12, z]);
  });
  musicStand(make, -0.8, 0.3);
}

/** A saxophone on a stand, for the winds. */
function winds(make: Builder): void {
  const bend = new THREE.CatmullRomCurve3([[-0.14, 1.72], [0, 1.7], [0.06, 1.1], [0.1, 0.56], [0.26, 0.42], [0.42, 0.56], [0.45, 0.8]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  stand(make, 0.18, -0.2, 0.5);
  make.together([0.1, 0.1, 0], [0, -0.35, 0], 1.15, () => {
    make.solid(new THREE.TubeGeometry(bend, 40, 0.06, 12), STILL);
    make.solid(turned([[0.06, 0], [0.09, 0.12], [0.17, 0.2]]), [0.45, 0.8, 0], [0, 0, -0.08]);
    make.lit(ring(0.17, 0.012), [0.466, 1.0, 0], [TURN, 0, 0]);
    for (const y of [0.7, 0.88, 1.06, 1.24, 1.42]) make.lit(tube(0.035, 0.035, 0.012, 12), [0.09 - (y - 0.7) * 0.05, y, 0.065], [TURN, 0, 0]);
  });
  musicStand(make, -0.8, 0.3);
}

/** Two keyboards on a stand and a speaker on a tripod, for everything that has no track of its own. */
function other(make: Builder): void {
  make.together([-0.25, 0, 0.1], STILL, 1, () => {
    make.solid(box(1.5, 0.09, 0.42), [0, 0.95, 0.04], [0.12, 0, 0]).lit(box(1.38, 0.014, 0.2), [0, 1.0, 0.14], [0.12, 0, 0]);
    make.solid(box(1.3, 0.08, 0.36), [0, 1.2, -0.16], [0.2, 0, 0]).lit(box(1.18, 0.014, 0.17), [0, 1.25, -0.08], [0.2, 0, 0]);
    make.solid(box(0.05, 1.5, 0.05), [0, 0.6, 0], [0, 0, 0.78]).solid(box(0.05, 1.5, 0.05), [0, 0.6, 0], [0, 0, -0.78]);
  });
  make.together([1.2, 0, -0.25], STILL, 1, () => {
    for (const leg of [0, 1, 2]) make.solid(tube(0.014, 0.014, 0.7, 6), [0, 0.3, 0], [0, (leg * Math.PI * 2) / 3 + 0.5, 0.9]);
    make.solid(tube(0.022, 0.022, 1.2, 8), [0, 0.7, 0]).solid(box(0.5, 0.82, 0.42), [0, 1.62, 0]);
    make.lit(ring(0.17, 0.014), [0, 1.48, 0.215]).lit(ring(0.08, 0.012), [0, 1.85, 0.215]);
  });
}

const SHAPES: Record<string, (make: Builder) => void> = {
  vocals,
  drums,
  piano,
  strings,
  brass,
  winds,
  other,
  guitar: (make) => {
    guitar(make, -0.5, 1.45, 0.66);
    amp(make, 0.5, 0.78, 0.7, [[0, 0.31]]);
  },
  bass: (make) => {
    guitar(make, -0.6, 1.5, 0.9);
    amp(make, 0.5, 0.82, 1.35, [[0, 0.32], [0, 0.76]]);
  },
};

/** The shape that stands for a kind of instrument on stage. A kind this app has no shape for gets the keyboards and speaker. */
export function buildProp(kind: string, look: Look): THREE.Group {
  const make = new Builder(look);
  (SHAPES[kind] ?? other)(make);
  return make.group;
}
