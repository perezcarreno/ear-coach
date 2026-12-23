import * as THREE from 'three';
import type { Standing } from '../audio/mix';
import { PAPER, trackColor } from '../theme';
import type { Track } from '../types';
import { beamMaterial } from './beam';
import { type Look, buildProp } from './props';
import { LAMP_HEIGHT } from './set';
import { glowTexture, nameTexture } from './textures';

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
  private readonly flare: THREE.Sprite;
  private readonly beam: THREE.ShaderMaterial;
  private readonly pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  readonly sign: THREE.Sprite; // its name
  private presence = 1; // 1 while it sounds, down to SILENCED while it is muted or cut
  private chosen = 0; // 1 while it is soloed
  private clock = 0;

  constructor(track: Track, place: THREE.Vector3, raised: boolean) {
    this.base = new THREE.Color(trackColor(track.id));
    this.group.position.copy(place);
    this.look = {
      body: new THREE.MeshStandardMaterial({ color: '#100f1f', emissive: this.base, emissiveIntensity: 0.04, roughness: 0.32, metalness: 0.55 }),
      glow: new THREE.MeshStandardMaterial({ color: '#000000', emissive: this.base, emissiveIntensity: 0.3 }),
      lines: new THREE.LineBasicMaterial({ color: this.base }),
    };
    this.prop = buildProp(track.id, this.look);
    this.prop.scale.setScalar(SIZE);
    this.lamp = new THREE.PointLight(this.base, 0, 9, 1.6);
    this.lamp.position.set(0, 2.6, 1.4);
    this.lens = new THREE.MeshBasicMaterial({ color: this.base });
    this.beam = beamMaterial(this.tint);
    const light = { map: glowTexture(), color: this.base, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false };
    this.flare = new THREE.Sprite(new THREE.SpriteMaterial(light));
    this.pool = this.onFloor(new THREE.PlaneGeometry(5.2, 5.2), new THREE.MeshBasicMaterial(light), 0.014);
    this.ring = this.onFloor(new THREE.RingGeometry(1.75, 1.87, 48), new THREE.MeshBasicMaterial({ color: PAPER, transparent: true, opacity: 0, depthWrite: false }), 0.022);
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
    this.clock += seconds;
    const glow = level * this.presence;
    this.tint.copy(GREY).lerp(this.base, (this.presence - SILENCED) / (1 - SILENCED));
    this.look.body.emissive.copy(this.tint);
    this.look.body.emissiveIntensity = 0.03 + 0.3 * glow;
    this.look.glow.emissive.copy(this.tint);
    this.look.glow.emissiveIntensity = (0.22 + 2.4 * level) * this.presence;
    this.look.lines.color.copy(this.tint).multiplyScalar((0.16 + 0.5 * level) * (0.3 + 0.7 * this.presence));
    this.lamp.color.copy(this.tint);
    this.lamp.intensity = 46 * glow;
    this.lens.color.copy(this.tint).multiplyScalar(0.15 + 0.85 * glow);
    this.flare.material.color.copy(this.tint);
    this.flare.material.opacity = 0.9 * glow;
    this.flare.scale.setScalar(0.9 + 1.5 * glow);
    this.beam.uniforms.strength.value = (0.04 + 0.85 * level) * this.presence;
    this.beam.uniforms.time.value = this.clock;
    this.pool.material.color.copy(this.tint);
    this.pool.material.opacity = 0.7 * glow;
    this.pool.scale.setScalar(0.85 + 0.3 * level);
    this.ring.material.opacity = 0.85 * this.chosen;
    this.sign.material.color.copy(this.tint).multiplyScalar(0.55 + 0.45 * level);
    this.sign.material.opacity = 0.3 + 0.7 * this.presence;
    this.prop.scale.set(SIZE, SIZE * (1 + 0.04 * glow), SIZE);
  }

  dispose(): void {
    this.group.traverse((part) => {
      if (part instanceof THREE.Mesh || part instanceof THREE.LineSegments) part.geometry.dispose();
    });
    this.sign.material.map?.dispose();
    for (const material of [this.look.body, this.look.glow, this.look.lines, this.lens, this.beam, this.flare.material, this.pool.material, this.ring.material, this.sign.material]) material.dispose();
  }

  /** The lamp hanging over the instrument: a moving head in its yoke, pointed straight down, and its beam. */
  private buildRig(): THREE.Object3D[] {
    const hang = LAMP_HEIGHT - this.group.position.y; // the lamps hang level, also over an instrument on a platform
    const metal = new THREE.MeshStandardMaterial({ color: '#0d0c18', roughness: 0.45, metalness: 0.6 });
    const part = (shape: THREE.BufferGeometry, x: number, y: number) => {
      const mesh = new THREE.Mesh(shape, metal);
      mesh.position.set(x, hang + y, 0);
      return mesh;
    };
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20).rotateX(Math.PI / 2), this.lens);
    lens.position.set(0, hang - 0.31, 0);
    this.flare.position.set(0, hang - 0.34, 0);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, BEAM_WIDTH, hang - 0.34, 32, 1, true), this.beam);
    beam.position.set(0, (hang - 0.34) / 2, 0);
    beam.renderOrder = 4;
    return [
      part(new THREE.CylinderGeometry(0.22, 0.26, 0.52, 16), 0, -0.05),
      part(new THREE.BoxGeometry(0.06, 0.5, 0.2), -0.3, 0.08),
      part(new THREE.BoxGeometry(0.06, 0.5, 0.2), 0.3, 0.08),
      part(new THREE.BoxGeometry(0.66, 0.08, 0.24), 0, 0.36),
      lens,
      this.flare,
      beam,
    ];
  }

  private onFloor<G extends THREE.BufferGeometry, M extends THREE.Material>(shape: G, material: M, height: number): THREE.Mesh<G, M> {
    const mesh = new THREE.Mesh(shape, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = height;
    mesh.renderOrder = 3;
    return mesh;
  }
}
