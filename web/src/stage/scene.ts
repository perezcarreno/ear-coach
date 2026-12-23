import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Standing } from '../audio/mix';
import { INK, trackColor } from '../theme';
import type { Track } from '../types';
import { spots } from './layout';
import { LAMP_HEIGHT, Performer } from './performer';
import { boardsTexture, curtainTexture } from './textures';

const STAGE = { width: 20, depth: 10, rise: 1.3 }; // the stage floor is at height 0, this far above the front of the house
const OPENING = 7.7; // how high the stage opening is
const RAKE = 0.09; // how much the house floor climbs for every step back from the stage
const VIEW = { angle: 34, width: 25.5, height: 12.2, eye: 6.8, aim: 2.3, focus: -3 }; // what the booth must see, and from how high
const TRIM = '#6f66d8'; // the neon lines on the building itself, kept apart from the instrument colors
const BACKGROUND = new THREE.Color(INK);
const RISER = { from: 0.6, height: 1.3 }; // instruments this far back or farther stand on a platform, to be seen over the front row
const DARK = new THREE.MeshStandardMaterial({ color: '#17143a', roughness: 0.8 });

/** The 3D view: an empty theater seen from the mixing booth, with a place on stage for every instrument. */
export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(VIEW.angle, 1, 0.1, 200);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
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
    this.scene.fog = new THREE.Fog(BACKGROUND, 26, 80);
    const work = new THREE.PointLight(TRIM, 34, 40, 1.4); // a dim light that is always on, so a silent stage is not a black one
    work.position.set(0, 6.4, -3);
    this.scene.add(new THREE.HemisphereLight('#9aa0e8', '#05040c', 0.5), this.houseGlow, work);
    this.houseGlow.position.set(0, 6, 2.5);
    this.buildStage();
    this.buildHouse();
    this.colors = tracks.map((track) => new THREE.Color(trackColor(track.id)));
    this.performers = spots(tracks.map((track) => track.id)).map((spot, index) => {
      const riser = spot.depth >= RISER.from ? RISER.height : 0;
      const place = new THREE.Vector3(spot.x * (STAGE.width / 2 - 2.4), riser, -1.2 - spot.depth * (STAGE.depth - 2.6));
      if (riser) this.scene.add(this.box([4.2, riser, 3], [place.x, riser / 2, place.z]));
      return new Performer(tracks[index], place, riser > 0);
    });
    this.scene.add(...this.performers.map((performer) => performer.group));

    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.55, 0.62);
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
    this.houseGlow.color.copy(this.blend).multiplyScalar(1 / Math.max(lit, 0.001));
    this.houseGlow.intensity = 60 * Math.min(1.6, lit);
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

  private buildStage(): void {
    const boards = new THREE.Mesh(new THREE.PlaneGeometry(STAGE.width, STAGE.depth + 0.6), new THREE.MeshStandardMaterial({ map: boardsTexture(), roughness: 0.5, metalness: 0.25 }));
    boards.rotation.x = -Math.PI / 2;
    boards.position.set(0, 0, -STAGE.depth / 2 + 0.3);
    const curtain = new THREE.MeshStandardMaterial({ map: curtainTexture(), roughness: 0.9 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(STAGE.width + 4, OPENING + 3), curtain);
    back.position.set(0, OPENING / 2, -STAGE.depth - 0.2);
    const wings = [-1, 1].map((side) => {
      const wing = new THREE.Mesh(new THREE.PlaneGeometry(STAGE.depth + 1, OPENING + 3), curtain);
      wing.position.set(side * (STAGE.width / 2 + 0.4), OPENING / 2, -STAGE.depth / 2);
      wing.rotation.y = -side * (Math.PI / 2 - 0.12);
      return wing;
    });
    const apron = this.box([STAGE.width + 0.4, STAGE.rise, 0.5], [0, -STAGE.rise / 2, 0.55]);
    const pillars = [-1, 1].map((side) => this.box([2.4, OPENING + STAGE.rise + 2, 1.6], [side * (STAGE.width / 2 + 1.2), (OPENING + 2 - STAGE.rise) / 2, 0.9]));
    const header = this.box([STAGE.width + 4.8, 2, 1.6], [0, OPENING + 1, 0.9]);
    const truss = [-2.2, -6.4].map((z) => this.box([STAGE.width, 0.14, 0.14], [0, LAMP_HEIGHT + 0.32, z]));
    const edge = OPENING + 0.02;
    const trims = [
      this.neon([STAGE.width + 0.4, 0.05, 0.05], [0, 0.02, 0.82]),
      this.neon([STAGE.width, 0.05, 0.05], [0, edge, 1.72]),
      ...[-1, 1].map((side) => this.neon([0.05, edge, 0.05], [side * STAGE.width / 2, edge / 2, 1.72])),
    ];
    this.scene.add(boards, back, ...wings, apron, ...pillars, header, ...truss, ...trims);
  }

  /** The house: a floor that climbs toward the booth, rows of empty seats, and side walls with lines of light. */
  private buildHouse(): void {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: '#08071a', roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2 - Math.atan(RAKE);
    floor.position.set(0, -STAGE.rise + RAKE * 30, 30);
    const walls = [-1, 1].flatMap((side) => {
      const wall = this.box([0.4, 22, 60], [side * 17, 6, 28]);
      const lines = [6, 12, 18, 24].map((z) => this.neon([0.05, 5, 0.05], [side * 16.75, 3.5 + RAKE * z, z], 0.55));
      return [wall, ...lines];
    });
    this.scene.add(floor, ...walls, this.buildSeats());
  }

  private buildSeats(): THREE.InstancedMesh {
    const places: THREE.Vector3[] = [];
    for (let z = 1.9; z <= 14; z += 1.15) {
      for (let x = -13.6; x <= 13.61; x += 0.85) {
        if (Math.abs(x) > 0.8) places.push(new THREE.Vector3(x, -STAGE.rise + RAKE * z + 0.5, z));
      }
    }
    const seats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.68, 0.62, 0.16), new THREE.MeshStandardMaterial({ color: '#2a2560', emissive: '#0d0b26', roughness: 0.5, metalness: 0.1 }), places.length);
    const spot = new THREE.Matrix4();
    places.forEach((place, index) => seats.setMatrixAt(index, spot.makeTranslation(place)));
    return seats;
  }

  private box(size: [number, number, number], at: [number, number, number]): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), DARK);
    mesh.position.set(...at);
    return mesh;
  }

  /** A thin line of light on the building. */
  private neon(size: [number, number, number], at: [number, number, number], strength = 1): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: new THREE.Color(TRIM).multiplyScalar(strength) }));
    mesh.position.set(...at);
    return mesh;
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
