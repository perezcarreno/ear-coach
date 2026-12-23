import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { boardsTexture, trussTexture, washTexture } from './textures';

export const STAGE = { width: 20, depth: 10, rise: 1.3 }; // the stage floor is at height 0, this far above the front of the house
export const OPENING = 7.7; // how high the stage opening is
export const LAMP_HEIGHT = 7.2; // how high over the stage floor the lamps hang
export const TRIM = '#6f66d8'; // the neon lines on the building itself, kept apart from the instrument colors

const FRAME = { side: 3.3, top: 3.4, deep: 1.6, corner: 1.3 }; // the wall around the opening
const VELVET = { color: '#12082a', sheenColor: '#5b34c9' };

/** A hanging curtain: a sheet with folds that open out toward the floor. */
function drape(width: number, height: number, folds: number, deep: number, seed: number): THREE.BufferGeometry {
  const sheet = new THREE.PlaneGeometry(width, height, Math.round(folds * 8), 6);
  const at = sheet.attributes.position;
  for (let index = 0; index < at.count; index++) {
    const x = at.getX(index);
    const wave = Math.sin((x / width) * folds * Math.PI * 2 + Math.sin(x * 0.7 + seed) * 0.8);
    at.setZ(index, wave * deep * (0.6 + 0.4 * (0.5 - at.getY(index) / height)));
  }
  sheet.computeVertexNormals();
  return sheet;
}

function velvet(shade = VELVET.color): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color: shade, roughness: 0.9, sheen: 0.6, sheenColor: VELVET.sheenColor, sheenRoughness: 0.5, side: THREE.DoubleSide });
}

/** The way around the stage opening: up one side, across the top with rounded corners, down the other. */
function archPath(inset: number): THREE.CurvePath<THREE.Vector3> {
  const half = STAGE.width / 2 - inset;
  const top = OPENING - inset;
  const corner = FRAME.corner;
  const point = (x: number, y: number) => new THREE.Vector3(x, y, 0);
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(point(-half, 0), point(-half, top - corner)));
  path.add(new THREE.QuadraticBezierCurve3(point(-half, top - corner), point(-half, top), point(-half + corner, top)));
  path.add(new THREE.LineCurve3(point(-half + corner, top), point(half - corner, top)));
  path.add(new THREE.QuadraticBezierCurve3(point(half - corner, top), point(half, top), point(half, top - corner)));
  path.add(new THREE.LineCurve3(point(half, top - corner), point(half, 0)));
  return path;
}

/** The wall with the stage opening cut out of it, as one solid piece. */
function archWall(): THREE.BufferGeometry {
  const half = STAGE.width / 2;
  const wall = new THREE.Shape();
  wall.moveTo(-half - FRAME.side, -STAGE.rise - 0.6);
  wall.lineTo(half + FRAME.side, -STAGE.rise - 0.6);
  wall.lineTo(half + FRAME.side, OPENING + FRAME.top);
  wall.lineTo(-half - FRAME.side, OPENING + FRAME.top);
  const opening = new THREE.Path(archPath(0).getPoints(12).map((point) => new THREE.Vector2(point.x, point.y)));
  opening.lineTo(half, -STAGE.rise - 0.6);
  opening.lineTo(-half, -STAGE.rise - 0.6);
  wall.holes.push(opening);
  return new THREE.ExtrudeGeometry(wall, { depth: FRAME.deep, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 2 });
}

/**
 * Everything on and around the stage that is not an instrument: a black floor that mirrors the lights,
 * velvet curtains, the arch with its neon, the lighting trusses, and a wash of light up the back curtain.
 */
export class StageSet {
  readonly group = new THREE.Group();
  private readonly wash: THREE.MeshBasicMaterial;
  private readonly mirror = new Reflector(new THREE.PlaneGeometry(STAGE.width + 0.6, STAGE.depth + 0.9), { textureWidth: 1024, textureHeight: 512, color: 0x8a8a96, clipBias: 0.003 });

  constructor() {
    this.wash = new THREE.MeshBasicMaterial({ map: washTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.buildFloor();
    this.buildCurtains();
    this.buildArch();
    this.buildRig();
  }

  /** Colors the wash on the back curtain with what is playing now. `strength` runs from 0 to 1. */
  tint(color: THREE.Color, strength: number): void {
    this.wash.color.copy(color);
    this.wash.opacity = 0.03 + 0.28 * strength;
  }

  /** Keeps things out of the floor's reflection, such as the names, which would show upside down. */
  hideFromMirror(things: THREE.Object3D[]): void {
    const reflect = this.mirror.onBeforeRender;
    this.mirror.onBeforeRender = (...view) => {
      for (const thing of things) thing.visible = false;
      reflect.apply(this.mirror, view);
      for (const thing of things) thing.visible = true;
    };
  }

  private buildFloor(): void {
    const size: [number, number] = [STAGE.width + 0.6, STAGE.depth + 0.9];
    const { mirror } = this;
    const boards = new THREE.Mesh(new THREE.PlaneGeometry(...size), new THREE.MeshStandardMaterial({ map: boardsTexture(), transparent: true, opacity: 0.74, roughness: 0.42, metalness: 0.2 }));
    for (const layer of [mirror, boards]) {
      layer.rotation.x = -Math.PI / 2;
      layer.position.set(0, layer === boards ? 0.006 : 0, -STAGE.depth / 2 + 0.4);
    }
    const apron = new THREE.Mesh(new THREE.BoxGeometry(STAGE.width + 0.6, STAGE.rise, 0.5), new THREE.MeshStandardMaterial({ color: '#0d0b1c', roughness: 0.6 }));
    apron.position.set(0, -STAGE.rise / 2, 0.6);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(STAGE.width + 0.6, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: TRIM }));
    edge.position.set(0, 0.02, 0.86);
    this.group.add(mirror, boards, apron, edge);
  }

  private buildCurtains(): void {
    const tall = OPENING + 2.5;
    const back = new THREE.Mesh(drape(STAGE.width + 5, tall, 26, 0.2, 1), velvet());
    back.position.set(0, tall / 2 - 0.3, -STAGE.depth - 0.3);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(STAGE.width + 3, tall * 0.8), this.wash);
    glow.position.set(0, tall * 0.4, -STAGE.depth - 0.02);
    this.group.add(back, glow);
    for (const side of [-1, 1]) {
      for (const [depth, reach] of [[2.6, 1.9], [5.6, 2.3], [8.4, 2.7]]) {
        const leg = new THREE.Mesh(drape(reach + 1.4, tall, 5, 0.16, depth * side), velvet('#0f0724'));
        leg.position.set(side * (STAGE.width / 2 + 0.9 - reach / 2), tall / 2 - 0.3, -depth);
        this.group.add(leg);
      }
      const tab = new THREE.Mesh(drape(1.5, OPENING + 0.4, 3, 0.18, side * 3), velvet('#220b45'));
      tab.position.set(side * (STAGE.width / 2 - 0.5), OPENING / 2, 0.05);
      this.group.add(tab);
    }
    const valance = new THREE.Mesh(drape(STAGE.width + 0.4, 0.9, 22, 0.14, 5), velvet('#220b45'));
    valance.position.set(0, OPENING - 0.4, 0.1);
    this.group.add(valance);
  }

  private buildArch(): void {
    const wall = new THREE.Mesh(archWall(), new THREE.MeshStandardMaterial({ color: '#141130', roughness: 0.55, metalness: 0.35 }));
    wall.position.z = 0.25;
    const front = 0.25 + FRAME.deep + 0.12;
    const neon = (inset: number, thick: number, strength: number) => {
      const line = new THREE.Mesh(new THREE.TubeGeometry(archPath(inset), 120, thick, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(TRIM).multiplyScalar(strength) }));
      line.position.z = front;
      return line;
    };
    this.group.add(wall, neon(-0.16, 0.045, 1.5), neon(-0.75, 0.025, 0.7), neon(-1.25, 0.018, 0.4));
  }

  /** Two lighting trusses over the stage. The lamps themselves hang over each instrument. */
  private buildRig(): void {
    const lattice = trussTexture();
    lattice.wrapS = THREE.RepeatWrapping;
    lattice.repeat.x = 2;
    const metal = new THREE.MeshStandardMaterial({ color: '#7d7f92', alphaMap: lattice, transparent: true, roughness: 0.4, metalness: 0.8, side: THREE.DoubleSide });
    for (const z of [-2.3, -6.5]) {
      const truss = new THREE.Mesh(new THREE.PlaneGeometry(STAGE.width + 1, 0.5), metal);
      truss.position.set(0, LAMP_HEIGHT + 0.55, z);
      this.group.add(truss);
    }
  }
}
