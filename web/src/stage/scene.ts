import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Standing } from '../audio/mix';
import { INK, trackColor } from '../theme';
import type { Track } from '../types';
import { buildHouse } from './house';
import { spots } from './layout';
import { Performer } from './performer';
import { STAGE, StageSet, TRIM } from './set';

const VIEW = { angle: 34, width: 24.5, height: 11.7, eye: 6.3, aim: 2.8, focus: -3 }; // what the booth must see, and from how high
const RISER = { from: 0.6, height: 1.3 }; // instruments this far back or farther stand on a platform, to be seen over the front row
const BACKGROUND = new THREE.Color(INK);

/** The 3D view: an empty theater seen from the mixing booth, with a place on stage for every instrument. */
export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(VIEW.angle, 1, 0.1, 200);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly set = new StageSet();
  private readonly performers: Performer[];
  private readonly houseGlow = new THREE.PointLight('#ffffff', 0, 60, 1.2); // what the stage throws onto the seats
  private readonly colors: THREE.Color[];
  private readonly observer: ResizeObserver;
  private readonly ray = new THREE.Raycaster();
  private readonly blend = new THREE.Color();

  constructor(private readonly host: HTMLElement, tracks: Track[], private readonly pick: (index: number) => void) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);

    this.scene.background = BACKGROUND;
    this.scene.fog = new THREE.Fog(BACKGROUND, 30, 90);
    this.light();
    this.scene.add(this.set.group, buildHouse());
    this.colors = tracks.map((track) => new THREE.Color(trackColor(track.id)));
    this.performers = spots(tracks.map((track) => track.id)).map((spot, index) => {
      const riser = spot.depth >= RISER.from ? RISER.height : 0;
      const place = new THREE.Vector3(spot.x * (STAGE.width / 2 - 2.6), riser, -1.2 - spot.depth * (STAGE.depth - 2.6));
      if (riser) this.scene.add(this.buildRiser(place));
      return new Performer(tracks[index], place, riser > 0);
    });
    this.scene.add(...this.performers.map((performer) => performer.group));
    this.set.hideFromMirror(this.performers.map((performer) => performer.sign));

    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.6, 0.6);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    const canvas = this.renderer.domElement;
    canvas.addEventListener('click', (event) => this.clicked(event));
    canvas.addEventListener('pointermove', (event) => (canvas.style.cursor = this.under(event) >= 0 ? 'pointer' : 'default'));
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  /** Draws the stage. `levels` is how brightly each instrument shows, 0 to 1, and `seconds` the real time since the last frame. */
  frame(levels: number[], standings: Standing[], seconds: number): void {
    this.blend.setScalar(0);
    let lit = 0;
    this.performers.forEach((performer, index) => {
      performer.show(levels[index], standings[index], seconds);
      const sounding = standings[index] === 'on' || standings[index] === 'solo' ? levels[index] : 0;
      this.blend.r += this.colors[index].r * sounding;
      this.blend.g += this.colors[index].g * sounding;
      this.blend.b += this.colors[index].b * sounding;
      lit += sounding;
    });
    this.blend.multiplyScalar(1 / Math.max(lit, 0.001));
    this.houseGlow.color.copy(this.blend);
    this.houseGlow.intensity = 60 * Math.min(1.6, lit);
    this.set.tint(this.blend, Math.min(1, lit / 2));
    this.composer.render();
  }

  resize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloom.resolution.set(width, height);
    this.camera.aspect = width / height;
    this.placeCamera();
  }

  dispose(): void {
    this.observer.disconnect();
    for (const performer of this.performers) performer.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Stands the booth far enough back to see the whole stage opening, whatever the shape of the window. */
  private placeCamera(): void {
    const half = Math.tan(THREE.MathUtils.degToRad(VIEW.angle / 2));
    const back = Math.max(VIEW.width / 2 / (half * this.camera.aspect), VIEW.height / 2 / half);
    this.camera.position.set(0, VIEW.eye, VIEW.focus + back);
    this.camera.lookAt(0, VIEW.aim, VIEW.focus);
    this.camera.updateProjectionMatrix();
  }

  /** A faint room to reflect in the shiny parts, sky and ground light, and one dim lamp that is always on over the stage. */
  private light(): void {
    const room = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.12;
    room.dispose();
    const work = new THREE.PointLight(TRIM, 10, 40, 1.4); // so a silent stage is not a black one
    work.position.set(0, 6.4, -3);
    this.houseGlow.position.set(0, 6, 2.5);
    this.scene.add(new THREE.HemisphereLight('#9aa0e8', '#05040c', 0.45), this.houseGlow, work);
  }

  /** The platform under an instrument in the back row, with a line of light along its front edge. */
  private buildRiser(place: THREE.Vector3): THREE.Group {
    const riser = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.3, place.y, 3), new THREE.MeshStandardMaterial({ color: '#12102a', roughness: 0.5, metalness: 0.3 }));
    deck.position.y = place.y / 2;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.04, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(TRIM).multiplyScalar(0.7) }));
    edge.position.set(0, place.y, 1.5);
    riser.add(deck, edge);
    riser.position.set(place.x, 0, place.z);
    return riser;
  }

  /** Which instrument is under the pointer, or -1 when it is over none. */
  private under(event: MouseEvent): number {
    const box = this.renderer.domElement.getBoundingClientRect();
    const point = new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
    this.ray.setFromCamera(point, this.camera);
    const hit = this.ray.intersectObjects(this.performers.map((performer) => performer.target), false)[0];
    return hit ? this.performers.findIndex((performer) => performer.target === hit.object) : -1;
  }

  private clicked(event: MouseEvent): void {
    const index = this.under(event);
    if (index >= 0) this.pick(index);
  }
}
