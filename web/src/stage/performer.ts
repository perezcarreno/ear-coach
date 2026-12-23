import * as THREE from 'three';
import type { Standing } from '../audio/mix';
import { PAPER, trackColor } from '../theme';
import type { Track } from '../types';
import { type Look, buildProp } from './props';
import { beamTexture, nameTexture, poolTexture } from './textures';

export const LAMP_HEIGHT = 7.2; // how high over the stage floor the lamps hang
const SIZE = 1.45; // instruments are drawn larger than life, to read from the back of the house
const SILENCED = 0.2; // how much of its light an instrument keeps while it is muted or cut by a solo
const FADE = 9; // how fast that light changes when a button is pressed
const GREY = new THREE.Color('#5a5d82');
const BEAM_WIDTH = 1.9;

/**
 * One instrument on stage: its shape, a lamp over it with a beam in the haze, a pool of light on the
 * floor and its name. All of them follow how loud the instrument is right now.
 */
export class Performer {
  readonly group = new THREE.Group();
  readonly target: THREE.Mesh; // an unseen box around the instrument, for telling a click on it

  private readonly base: THREE.Color;
  private readonly tint = new THREE.Color();
  private readonly look: Look;
  private readonly prop: THREE.Group;
  private readonly lamp: THREE.PointLight;
  private readonly lens: THREE.MeshBasicMaterial;
  private readonly beam: THREE.MeshBasicMaterial;
  private readonly pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly sign: THREE.Sprite;
  private presence = 1; // 1 while it sounds, down to SILENCED while it is muted or cut
  private chosen = 0; // 1 while it is soloed

  constructor(track: Track, place: THREE.Vector3, raised: boolean) {
    this.base = new THREE.Color(trackColor(track.id));
    this.group.position.copy(place);
    this.look = {
      body: new THREE.MeshStandardMaterial({ color: '#12102a', emissive: this.base, emissiveIntensity: 0.05, roughness: 0.45, metalness: 0.3 }),
      lines: new THREE.LineBasicMaterial({ color: this.base }),
    };
    this.prop = buildProp(track.id, this.look);
    this.prop.scale.setScalar(SIZE);
    this.lamp = new THREE.PointLight(this.base, 0, 9, 1.6);
    this.lamp.position.set(0, 2.6, 1.4);
    this.lens = new THREE.MeshBasicMaterial({ color: this.base });
    this.beam = new THREE.MeshBasicMaterial({ map: beamTexture(), color: this.base, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.pool = this.onFloor(new THREE.PlaneGeometry(5.2, 5.2), new THREE.MeshBasicMaterial({ map: poolTexture(), color: this.base, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), 0.012);
    this.ring = this.onFloor(new THREE.RingGeometry(1.75, 1.87, 48), new THREE.MeshBasicMaterial({ color: PAPER, transparent: true, opacity: 0, depthWrite: false }), 0.02);
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTexture(track.name), color: this.base, transparent: true, depthWrite: false }));
    this.sign.scale.set(2.4, 0.6, 1);
    // The name floats over an instrument in the back row, and stands on the floor in front of one nearer the
    // audience, where it cannot cover the instruments behind.
    if (raised) this.sign.position.set(0, new THREE.Box3().setFromObject(this.prop).max.y + 0.6, 0);
    else this.sign.position.set(0, 0.42, 1.8);
    this.target = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 2.4), new THREE.MeshBasicMaterial({ visible: false }));
    this.target.position.y = 1.8;
    this.group.add(this.prop, this.lamp, this.pool, this.ring, this.sign, this.target, ...this.buildRig());
  }

  /** Shows the instrument at a level from 0 to 1. A silenced one keeps a faint grey trace of what it plays. */
  show(level: number, standing: Standing, seconds: number): void {
    const pull = 1 - Math.exp(-seconds * FADE);
    this.presence += ((standing === 'on' || standing === 'solo' ? 1 : SILENCED) - this.presence) * pull;
    this.chosen += ((standing === 'solo' ? 1 : 0) - this.chosen) * pull;
    const glow = level * this.presence;
    this.tint.copy(GREY).lerp(this.base, (this.presence - SILENCED) / (1 - SILENCED));
    this.look.body.emissive.copy(this.tint);
    this.look.body.emissiveIntensity = 0.03 + 0.9 * glow;
    this.look.lines.color.copy(this.tint).multiplyScalar((0.25 + 0.75 * level) * (0.3 + 0.7 * this.presence));
    this.lamp.color.copy(this.tint);
    this.lamp.intensity = 46 * glow;
    this.lens.color.copy(this.tint).multiplyScalar(0.15 + 0.85 * glow);
    this.beam.color.copy(this.tint);
    this.beam.opacity = (0.02 + 0.42 * level) * this.presence;
    this.pool.material.color.copy(this.tint);
    this.pool.material.opacity = 0.75 * glow;
    this.pool.scale.setScalar(0.85 + 0.3 * level);
    this.ring.material.opacity = 0.85 * this.chosen;
    this.sign.material.color.copy(this.tint).multiplyScalar(0.55 + 0.45 * level);
    this.sign.material.opacity = 0.3 + 0.7 * this.presence;
    this.prop.scale.set(SIZE, SIZE * (1 + 0.05 * glow), SIZE);
  }

  dispose(): void {
    this.group.traverse((part) => {
      if (part instanceof THREE.Mesh || part instanceof THREE.LineSegments) part.geometry.dispose();
    });
    this.sign.material.map?.dispose();
    for (const material of [this.look.body, this.look.lines, this.lens, this.beam, this.pool.material, this.ring.material, this.sign.material]) material.dispose();
  }

  /** The lamp hanging over the instrument, and its beam down to the floor. */
  private buildRig(): THREE.Object3D[] {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 12), new THREE.MeshStandardMaterial({ color: '#0b0a18', roughness: 0.6 }));
    const hang = LAMP_HEIGHT - this.group.position.y; // the lamps hang level, also over an instrument on a platform
    can.position.set(0, hang, 0);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.24, 16).rotateX(Math.PI / 2), this.lens);
    lens.position.set(0, hang - 0.26, 0);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, BEAM_WIDTH, hang - 0.3, 28, 1, true), this.beam);
    beam.position.set(0, (hang - 0.3) / 2, 0);
    beam.renderOrder = 4;
    return [can, lens, beam];
  }

  private onFloor<G extends THREE.BufferGeometry, M extends THREE.Material>(shape: G, material: M, height: number): THREE.Mesh<G, M> {
    const mesh = new THREE.Mesh(shape, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = height;
    mesh.renderOrder = 3;
    return mesh;
  }
}
