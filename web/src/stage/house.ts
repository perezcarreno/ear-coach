import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { OPENING, STAGE, TRIM } from './set';

const RAKE = 0.085; // how much the house floor climbs for every step back from the stage
const ROWS = { first: 42.6, apart: 1.18, count: 12, spread: 0.31 }; // rows are gentle arcs around a point far behind the stage
const CENTER = -40; // where on the floor those arcs are centered
const AISLES = [0, -0.165, 0.165]; // where no seats stand, as an angle along the row
const WALL = { near: 14.2, splay: 0.24 }; // the side walls start this far out and open toward the back

const floorAt = (z: number) => -STAGE.rise + RAKE * Math.max(0, z);

/** Every seat in the house, as a list of where it stands and which way it faces. */
function seatSpots(): THREE.Object3D[] {
  const spots: THREE.Object3D[] = [];
  for (let row = 0; row < ROWS.count; row++) {
    const radius = ROWS.first + row * ROWS.apart;
    const step = 0.78 / radius;
    for (let angle = -ROWS.spread; angle <= ROWS.spread; angle += step) {
      if (AISLES.some((aisle) => Math.abs(angle - aisle) < 0.62 / radius)) continue;
      const spot = new THREE.Object3D();
      spot.position.set(Math.sin(angle) * radius, 0, CENTER + Math.cos(angle) * radius);
      spot.position.y = floorAt(spot.position.z);
      spot.rotation.y = angle + Math.PI;
      spot.updateMatrix();
      spots.push(spot);
    }
  }
  return spots;
}

/** One part of every seat, drawn in a single batch. `at` places the part within a seat. */
function seatPart(spots: THREE.Object3D[], shape: THREE.BufferGeometry, material: THREE.Material, at: THREE.Matrix4): THREE.InstancedMesh {
  const parts = new THREE.InstancedMesh(shape, material, spots.length);
  const place = new THREE.Matrix4();
  spots.forEach((spot, index) => parts.setMatrixAt(index, place.multiplyMatrices(spot.matrix, at)));
  return parts;
}

/** Rows of empty seats, tipped up as they are before the doors open. Seats face the stage, so we see their backs. */
function buildSeats(): THREE.Object3D[] {
  const spots = seatSpots();
  const cloth = new THREE.MeshStandardMaterial({ color: '#2b1a66', emissive: '#0c0828', roughness: 0.75 });
  const frame = new THREE.MeshStandardMaterial({ color: '#0b0a16', roughness: 0.5, metalness: 0.4 });
  const at = (x: number, y: number, z: number, lean = 0) => new THREE.Matrix4().makeRotationX(lean).setPosition(x, y, z);
  return [
    seatPart(spots, new RoundedBoxGeometry(0.62, 0.72, 0.12, 2, 0.05), cloth, at(0, 0.78, -0.2, 0.12)),
    seatPart(spots, new RoundedBoxGeometry(0.56, 0.46, 0.1, 2, 0.04), cloth, at(0, 0.56, -0.06, 0.2)),
    seatPart(spots, new THREE.BoxGeometry(0.07, 0.5, 0.44), frame, at(0.36, 0.42, 0)),
  ];
}

/** Small lights along the aisles, the way a dark theater marks its steps. */
function buildAisleLights(): THREE.InstancedMesh {
  const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.03, 0.1), new THREE.MeshBasicMaterial({ color: '#ffb866' }), ROWS.count * AISLES.length * 2);
  const place = new THREE.Matrix4();
  let index = 0;
  for (let row = 0; row < ROWS.count; row++) {
    const radius = ROWS.first + row * ROWS.apart;
    for (const aisle of AISLES) {
      for (const side of [-1, 1]) {
        const angle = aisle + (side * 0.5) / radius;
        const z = CENTER + Math.cos(angle) * radius;
        lights.setMatrixAt(index++, place.makeTranslation(Math.sin(angle) * radius, floorAt(z) + 0.03, z + 0.45));
      }
    }
  }
  return lights;
}

/** A box seat on the side wall: a curved front with a line of neon under its rail and a dim light inside. */
function buildBox(side: number, z: number, height: number): THREE.Group {
  const box = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: '#15122e', roughness: 0.6, metalness: 0.3 });
  const front = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.1, 1.25, 28, 1, false, 0, Math.PI), dark); // the half that bulges to the right
  const rail = new THREE.Mesh(new THREE.TorusGeometry(2.32, 0.05, 8, 28, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: TRIM }));
  rail.position.y = -0.66;
  box.add(front, rail);
  box.position.set(side * (WALL.near + z * WALL.splay - 0.25), height, z);
  box.rotation.y = side > 0 ? Math.PI + WALL.splay : -WALL.splay; // the curved front faces into the house
  return box;
}

function buildWalls(): THREE.Object3D[] {
  const parts: THREE.Object3D[] = [];
  const paint = new THREE.MeshStandardMaterial({ color: '#0f0d24', roughness: 0.85 });
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(46, 24), paint);
    wall.position.set(side * (WALL.near + 23 * Math.sin(WALL.splay)), 8, 23 * Math.cos(WALL.splay) - 1);
    wall.rotation.y = side * (-Math.PI / 2 + WALL.splay);
    parts.push(wall);
    for (const z of [3.5, 9.5, 15.5]) {
      parts.push(buildBox(side, z, 3.1 + floorAt(z)), buildBox(side, z, 7.2 + floorAt(z)));
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.06, 13, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(TRIM).multiplyScalar(0.45) }));
      pilaster.position.set(side * (WALL.near + (z + 3) * WALL.splay - 0.1), 5.5, z + 3);
      parts.push(pilaster);
    }
  }
  return parts;
}

/** The house: a raked floor, curved rows of seats with lit aisles, and side walls with boxes. */
export function buildHouse(): THREE.Group {
  const house = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 60), new THREE.MeshStandardMaterial({ color: '#0a0818', roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2 - Math.atan(RAKE);
  floor.position.set(0, floorAt(30), 30);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(70, 60), new THREE.MeshStandardMaterial({ color: '#0b0920', roughness: 0.9 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, OPENING + 6.5, 28);
  house.add(floor, ceiling, ...buildSeats(), buildAisleLights(), ...buildWalls());
  return house;
}
