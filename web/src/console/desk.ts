import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { type Standing, type Strip, UNITY } from '../audio/mix';
import { INK, PAPER, VOLT, trackColor } from '../theme';
import type { Track } from '../types';
import { BED, BRIDGE, CENTER, RISE, SEGMENTS, capAt, litSegments, needleAt, places, positionAt } from './geometry';
import { Readout, VU, bedTexture, bridgeTexture, capTexture, centerTexture, riseTexture, scatter, tapeTexture, vuTexture } from './textures';

const SPARE = 20; // unused strips built on each side of the ones in use, so the console runs off both edges of the view
const SLOPE = { bed: 0.1, rise: 0.8, bridge: -0.62 }; // how each panel leans, in radians
const ARMREST = 0.4;
const KNOBS = [0.33, 0.78]; // how far up the sloping panel each row of knobs sits
const KNOB_COLORS = ['#c9493f', '#3d74cf']; // red caps on the near row, blue on the far one
const NAMES = 0.32; // how far from the hinge the strip of names runs
const BUTTONS = 0.85; // and the row of mute and solo buttons
const SLOT = 0.62; // where the fader slot is across a strip, from its left edge
const SPEEDS = [50, 60, 70, 80, 90, 100];
const MUTE_RED = '#ff4d6d';
const PLAY_GREEN = '#3dff8a';
const SILENT = new THREE.Color('#5a5d82');
const EYE = { height: 15, back: 8 }; // where the engineer's eyes are, from the hinge of the two panels

/** What a control does when it is pressed or moved. */
export interface ConsoleHost {
  fader(index: number, position: number): void;
  master(position: number): void;
  mute(index: number): void;
  solo(index: number): void;
  play(): void;
  speed(percent: number): void;
  clear(): void;
}

type Control =
  | { kind: 'fader'; index: number }
  | { kind: 'master' }
  | { kind: 'mute'; index: number }
  | { kind: 'solo'; index: number }
  | { kind: 'play' }
  | { kind: 'clear' }
  | { kind: 'speed'; percent: number };

/** A button with a light under its cap. Only the top of the cap carries its name and lights up. */
interface Button {
  face: THREE.MeshStandardMaterial;
}

interface Channel {
  cap: THREE.Group;
  line: THREE.MeshStandardMaterial; // the colored line across the cap
  mute: Button;
  solo: Button;
  tape: THREE.MeshStandardMaterial;
  color: THREE.Color;
  lit: number; // how many lights of its meter are on
  standing: Standing;
}

/**
 * The mixing console, built in 3D like a large studio desk: a fader with its mute and solo buttons for
 * every instrument, rows of knobs behind them, a meter bridge on top, and a center section with the
 * transport and the master fader. Unused strips run off both sides, as on a console with room to spare.
 */
export class Console {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly bed = new THREE.Group(); // the flat panel with the faders. Things on it are placed by how far they are from the hinge
  private readonly rise = new THREE.Group(); // the sloping panel with the knobs
  private readonly bridge = new THREE.Group(); // the meter bridge
  private readonly where: ReturnType<typeof places>;
  private readonly channels: Channel[] = [];
  private readonly targets: THREE.Object3D[] = [];
  private readonly lights: THREE.InstancedMesh; // every light of every channel meter
  private readonly needles: THREE.Group[] = [];
  private readonly needleAt = [0, 0];
  private readonly readout = new Readout();
  private readonly masterCap = new THREE.Group();
  private readonly playButton: Button;
  private readonly clearButton: Button;
  private readonly speedButtons = new Map<number, Button>();
  private readonly labels = { play: capTexture('PLAY'), pause: capTexture('PAUSE'), mute: capTexture('MUTE'), solo: capTexture('SOLO') };
  private readonly observer: ResizeObserver;
  private readonly ray = new THREE.Raycaster();
  private readonly shade = new THREE.Color();
  private drag: { control: Control; offset: number } | null = null;

  constructor(private readonly host: HTMLElement, tracks: Track[], private readonly actions: ConsoleHost) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(INK);

    this.where = places(tracks.length);
    this.bed.rotation.x = SLOPE.bed;
    this.rise.rotation.x = SLOPE.rise;
    this.bridge.position.set(0, Math.sin(SLOPE.rise) * RISE, -Math.cos(SLOPE.rise) * RISE);
    this.bridge.rotation.x = SLOPE.bridge;
    this.scene.add(this.bed, this.rise, this.bridge);
    this.light();
    this.buildFrame();
    this.buildSpares();
    tracks.forEach((track, index) => this.channels.push(this.buildChannel(track, index)));
    this.lights = this.buildLights(tracks.length);
    this.buildKnobs();
    this.playButton = this.button({ kind: 'play' }, this.labels.play, [1.5, 0.72], this.where.center + 1.05, 2.2);
    this.clearButton = this.button({ kind: 'clear' }, capTexture('CLEAR'), [1.3, 0.72], this.where.center + 2.65, 2.2);
    this.buildCenter();

    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.13, 0.4, 0.95);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', (event) => this.press(event));
    canvas.addEventListener('pointermove', (event) => this.move(event));
    canvas.addEventListener('pointerup', (event) => this.release(event));
    canvas.addEventListener('pointercancel', (event) => this.release(event));
    canvas.addEventListener('dblclick', (event) => this.reset(event));
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  /** Puts every fader and button where the mixer says it is. */
  setStrips(strips: Strip[], standings: Standing[], master: number): void {
    this.channels.forEach((channel, index) => {
      const strip = strips[index];
      const sounding = standings[index] === 'on' || standings[index] === 'solo';
      channel.cap.position.z = capAt(strip.fader);
      channel.standing = standings[index];
      channel.lit = -1; // its meter is redrawn in its new color
      channel.line.emissive.copy(sounding ? channel.color : SILENT);
      channel.tape.emissiveIntensity = sounding ? 0.2 : 0.05;
      this.glow(channel.mute, strip.muted ? MUTE_RED : null);
      this.glow(channel.solo, strip.soloed ? VOLT : null);
    });
    this.masterCap.position.z = capAt(master);
    this.glow(this.clearButton, strips.some((strip) => strip.muted || strip.soloed) ? VOLT : null);
    this.mark();
  }

  setPlaying(playing: boolean): void {
    this.playButton.face.map = this.playButton.face.emissiveMap = playing ? this.labels.pause : this.labels.play;
    this.glow(this.playButton, playing ? PLAY_GREEN : null);
  }

  setSpeed(percent: number): void {
    this.speedButtons.forEach((button, each) => this.glow(button, each === percent ? PAPER : null));
  }

  setTime(text: string): void {
    this.readout.say(text);
  }

  /** Draws the console. `levels` is how brightly each instrument shows, 0 to 1, and `output` the left and right level where 1 is full scale. */
  frame(levels: number[], output: [number, number], seconds: number): void {
    this.channels.forEach((channel, index) => this.showMeter(channel, index, levels[index]));
    const pull = 1 - Math.exp(-seconds * 9); // a VU needle takes about a third of a second to get there
    this.needles.forEach((needle, side) => {
      this.needleAt[side] += (needleAt(output[side]) - this.needleAt[side]) * pull;
      needle.rotation.z = (1 - this.needleAt[side] * 2) * VU.swing;
    });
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
    this.mark();
  }

  dispose(): void {
    this.observer.disconnect();
    this.scene.traverse((part) => {
      if (part instanceof THREE.Mesh) part.geometry.dispose();
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /**
   * Looks down from the engineer's chair so the view runs from the armrest to the top of the meter bridge.
   * In a narrow window the view widens until every strip in use still fits.
   */
  private placeCamera(): void {
    const eye = new THREE.Vector3(this.where.middle, EYE.height, EYE.back);
    const sight = (point: THREE.Vector3) => Math.atan2(point.y - eye.y, eye.z - point.z);
    const top = sight(this.bridge.localToWorld(new THREE.Vector3(0, BRIDGE + 0.12, 0)));
    const bottom = sight(this.bed.localToWorld(new THREE.Vector3(0, 0, BED + ARMREST + 0.1)));
    const pitch = (top + bottom) / 2;
    const tall = Math.tan((top - bottom) / 2 / 0.97);
    const wide = ((this.channels.length + CENTER) / 2 + 0.25) / eye.distanceTo(new THREE.Vector3(eye.x, 0, BUTTONS));
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(tall, wide / this.camera.aspect)));
    this.camera.position.copy(eye);
    this.camera.lookAt(eye.x, eye.y + Math.sin(pitch), eye.z - Math.cos(pitch));
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** A dim control room: one warm lamp over the engineer's shoulder, and a cool glow from the stage beyond. */
  private light(): void {
    const room = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    room.dispose();
    const lamp = new THREE.SpotLight('#ffe2b8', 2.4, 0, 0.5, 0.8, 0);
    lamp.position.set(this.where.middle - 4, 16, 9);
    lamp.target.position.set(this.where.middle + 0.5, 0, 1.4);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    lamp.shadow.bias = -0.0004;
    lamp.shadow.radius = 5;
    const stage = new THREE.DirectionalLight('#6f66d8', 0.7);
    stage.position.set(this.where.middle, 5, -9);
    stage.target.position.set(this.where.middle, 0, 2);
    this.scene.add(lamp, lamp.target, stage, stage.target, new THREE.HemisphereLight('#8f95d8', '#0b0914', 0.35));
  }

  /** The panels themselves, the long white strip for names, the padded armrest and the wood in front of it. */
  private buildFrame(): void {
    const width = (SPARE + CENTER) * 2 + 40;
    const sheet = (texture: THREE.Texture, depth: number) => {
      texture.repeat.x = width;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.5, metalness: 0.45 }));
      mesh.receiveShadow = true;
      return mesh;
    };
    const bed = sheet(bedTexture(), BED);
    bed.position.z = BED / 2;
    const rise = sheet(riseTexture(KNOBS), RISE);
    rise.position.z = -RISE / 2;
    const bridgeTiles = bridgeTexture();
    bridgeTiles.repeat.x = width;
    const bridge = new THREE.Mesh(new THREE.PlaneGeometry(width, BRIDGE), new THREE.MeshStandardMaterial({ map: bridgeTiles, roughness: 0.45, metalness: 0.5 }));
    bridge.position.y = BRIDGE / 2;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.5), new THREE.MeshStandardMaterial({ color: '#15161e', roughness: 0.4, metalness: 0.6 }));
    lid.position.set(0, BRIDGE + 0.06, -0.24);
    const names = new THREE.Mesh(new THREE.BoxGeometry(width, 0.03, 0.46), new THREE.MeshStandardMaterial({ color: '#8b8d9c', roughness: 0.6 }));
    names.position.set(0, 0.015, NAMES);
    names.receiveShadow = true;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(ARMREST / 2, ARMREST / 2, width, 24, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2a2325', roughness: 0.55 }));
    pad.scale.set(1, 0.5, 1);
    pad.position.set(0, -0.02, BED + ARMREST / 2);
    pad.receiveShadow = true;
    const wood = new THREE.Mesh(new THREE.BoxGeometry(width, 0.5, 0.2), new THREE.MeshStandardMaterial({ color: '#5a2f1b', roughness: 0.45 }));
    wood.position.set(0, -0.26, BED + ARMREST + 0.06);
    this.bed.add(bed, names, pad, wood);
    this.rise.add(rise);
    this.bridge.add(bridge, lid);
  }

  /** The strips nobody is using: faders down, buttons dark. They are drawn in a few big batches. */
  private buildSpares(): void {
    const spots: number[] = [];
    for (let slot = 0; slot < SPARE; slot++) {
      spots.push(this.where.strips[0] - 1 - slot, this.where.center + CENTER + 0.5 + slot);
    }
    const plastic = new THREE.MeshStandardMaterial({ color: '#26272f', roughness: 0.34, metalness: 0.25 });
    const caps = new THREE.InstancedMesh(capShape(), plastic, spots.length);
    const keys = new THREE.InstancedMesh(new RoundedBoxGeometry(0.42, 0.1, 0.38, 2, 0.03), new THREE.MeshStandardMaterial({ color: '#6c6f82', roughness: 0.5 }), spots.length * 2);
    const place = new THREE.Matrix4();
    spots.forEach((x, index) => {
      caps.setMatrixAt(index, place.makeTranslation(x - 0.5 + SLOT, 0.1, capAt(0) - scatter(x) * 0.08));
      keys.setMatrixAt(index * 2, place.makeTranslation(x - 0.23, 0.05, BUTTONS));
      keys.setMatrixAt(index * 2 + 1, place.makeTranslation(x + 0.23, 0.05, BUTTONS));
    });
    caps.castShadow = keys.castShadow = true;
    this.bed.add(caps, keys);
  }

  private buildChannel(track: Track, index: number): Channel {
    const x = this.where.strips[index];
    const color = new THREE.Color(trackColor(track.id));
    const line = new THREE.MeshStandardMaterial({ color: '#101014', emissive: color, emissiveIntensity: 1.1 });
    const cap = this.faderCap({ kind: 'fader', index }, x - 0.5 + SLOT, line, new THREE.Group());
    const tape = new THREE.MeshStandardMaterial({ map: tapeTexture(track.name, trackColor(track.id)), emissive: '#ffffff', emissiveIntensity: 0.2, roughness: 0.8 });
    tape.emissiveMap = tape.map;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.4).rotateX(-Math.PI / 2), tape);
    label.position.set(x, 0.034, NAMES);
    this.bed.add(label);
    return {
      cap,
      line,
      tape,
      color,
      lit: -1,
      standing: 'on',
      mute: this.button({ kind: 'mute', index }, this.labels.mute, [0.42, 0.38], x - 0.23, BUTTONS),
      solo: this.button({ kind: 'solo', index }, this.labels.solo, [0.42, 0.38], x + 0.23, BUTTONS),
    };
  }

  /** A fader: an unseen pad over its slot to catch a press anywhere along it, and the cap that slides. */
  private faderCap(control: Control, x: number, line: THREE.MeshStandardMaterial, cap: THREE.Group): THREE.Group {
    const body = new THREE.Mesh(capShape(), new THREE.MeshStandardMaterial({ color: '#34353f', roughness: 0.3, metalness: 0.3 }));
    body.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.03, 0.07), line);
    stripe.position.y = 0.085;
    cap.add(body, stripe);
    cap.position.set(x, 0.1, capAt(UNITY));
    const slot = new THREE.Mesh(new THREE.PlaneGeometry(0.62, capAt(0) - capAt(1) + 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false }));
    slot.position.set(x, 0.02, (capAt(0) + capAt(1)) / 2);
    body.userData.control = slot.userData.control = control;
    body.userData.grip = true;
    this.targets.push(body, slot);
    this.bed.add(cap, slot);
    return cap;
  }

  private button(control: Control, label: THREE.Texture, [width, depth]: [number, number], x: number, distance: number): Button {
    const face = new THREE.MeshStandardMaterial({ map: label, emissiveMap: label, emissive: '#ffffff', emissiveIntensity: BACKLIGHT, color: UNLIT, roughness: 0.45 });
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(width, 0.12, depth, 2, 0.035), [SIDE, SIDE, face, SIDE, SIDE, SIDE]);
    mesh.position.set(x, 0.06, distance);
    mesh.castShadow = true;
    mesh.userData.control = control;
    this.targets.push(mesh);
    this.bed.add(mesh);
    return { face };
  }

  /** Lights a button in a color, or puts its light out. */
  private glow(button: Button, color: string | null): void {
    button.face.emissive.set(color ?? '#ffffff');
    button.face.emissiveIntensity = color ? 1 : BACKLIGHT;
    button.face.color.set(color ? '#1c1c22' : UNLIT); // a lit cap shows its own light, not the room's
  }

  /** The center section: its own panel, the time, the speed buttons, the master fader and the two VU meters above. */
  private buildCenter(): void {
    const left = this.where.center;
    const legends = [
      { text: 'SPEED  %', x: 0.4, distance: 0.92 },
      { text: 'TRANSPORT', x: 0.4, distance: 1.66 },
    ];
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(CENTER, BED).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: centerTexture(4.3, legends), roughness: 0.5, metalness: 0.45 }));
    plate.position.set(left + CENTER / 2, 0.004, BED / 2);
    plate.receiveShadow = true;
    const window = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.52).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.readout.texture }));
    window.position.set(left + 1.75, 0.04, 0.4);
    this.bed.add(plate, window);
    SPEEDS.forEach((percent, index) => {
      this.speedButtons.set(percent, this.button({ kind: 'speed', percent }, capTexture(String(percent)), [0.48, 0.4], left + 0.62 + index * 0.52, 1.26));
    });
    const red = new THREE.MeshStandardMaterial({ color: '#101014', emissive: '#ff3b30', emissiveIntensity: 1.1 });
    this.faderCap({ kind: 'master' }, left + 4.3, red, this.masterCap);
    const tape = new THREE.MeshStandardMaterial({ map: tapeTexture('Master', '#e9ecff'), emissive: '#ffffff', emissiveIntensity: 0.18, roughness: 0.8 });
    tape.emissiveMap = tape.map;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.4).rotateX(-Math.PI / 2), tape);
    label.position.set(left + 4.3, 0.034, NAMES);
    this.bed.add(label);
    const cover = new THREE.Mesh(new THREE.PlaneGeometry(CENTER, RISE).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#20222c', roughness: 0.5, metalness: 0.45 }));
    cover.position.set(left + CENTER / 2, 0.004, -RISE / 2);
    cover.receiveShadow = true;
    this.rise.add(cover);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(CENTER, BRIDGE), new THREE.MeshStandardMaterial({ color: '#15161d', roughness: 0.45, metalness: 0.5 }));
    face.position.set(left + CENTER / 2, BRIDGE / 2, 0.004);
    this.bridge.add(face);
    for (const side of [0, 1]) this.needles.push(this.buildMeter(left + 1.4 + side * 2.2));
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.26, 32), new THREE.MeshStandardMaterial({ color: '#8d909c', roughness: 0.25, metalness: 0.9 }));
    dial.position.set(left + 4.3, 0.13, -RISE / 2);
    dial.castShadow = true;
    this.rise.add(dial); // the big monitor knob every large console has. Here it is for show
  }

  /** A VU meter on the bridge. Returns its needle, which turns about a point below the dial. */
  private buildMeter(x: number): THREE.Group {
    const width = 1.5;
    const height = (width * VU.height) / VU.width;
    const pixel = width / VU.width;
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: vuTexture(), emissive: '#ffd9a0', emissiveIntensity: 0.3, roughness: 0.6 }));
    dial.material.emissiveMap = dial.material.map;
    dial.position.set(x, BRIDGE / 2 + 0.02, 0.012);
    const needle = new THREE.Group();
    needle.position.set(x, dial.position.y + height / 2 - VU.pivot * pixel, 0.02);
    const hand = new THREE.Mesh(new THREE.PlaneGeometry(0.014, VU.reach * pixel), new THREE.MeshBasicMaterial({ color: '#0d0b08' }));
    hand.position.y = (VU.reach * pixel) / 2;
    needle.add(hand);
    const rim = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.12, 0.22), new THREE.MeshStandardMaterial({ color: '#0b0b10', roughness: 0.4 }));
    rim.position.set(x, dial.position.y - height / 2 + 0.05, 0.028); // hides the needle's pivot, as the dial's lower edge does
    this.bridge.add(dial, needle, rim);
    return needle;
  }

  /** Three knobs on every strip of the console, with a pointer on each at a different turn. */
  private buildKnobs(): void {
    const slots: number[] = [];
    for (let slot = -SPARE; slot < this.channels.length + SPARE + CENTER; slot++) {
      const x = this.where.strips[0] + slot;
      if (x < this.where.center || x > this.where.center + CENTER) slots.push(x);
    }
    const count = slots.length * KNOBS.length;
    const skirts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.19, 0.24, 0.2, 24), new THREE.MeshStandardMaterial({ color: '#141419', roughness: 0.4, metalness: 0.3 }), count);
    const tops = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.17, 0.1, 24), new THREE.MeshStandardMaterial({ roughness: 0.35 }), count);
    const marks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.02, 0.15), new THREE.MeshBasicMaterial({ color: '#f2f2f7' }), count);
    const place = new THREE.Object3D();
    let index = 0;
    for (const x of slots) {
      KNOBS.forEach((distance, row) => {
        const turn = (scatter(x * 3.7 + row) - 0.5) * 4.4;
        place.rotation.set(0, turn, 0);
        place.position.set(x, 0.1, -distance);
        place.updateMatrix();
        skirts.setMatrixAt(index, place.matrix);
        place.position.y = 0.25;
        place.updateMatrix();
        tops.setMatrixAt(index, place.matrix);
        tops.setColorAt(index, this.shade.set(KNOB_COLORS[row]));
        place.position.set(x - Math.sin(turn) * 0.09, 0.305, -distance - Math.cos(turn) * 0.09);
        place.updateMatrix();
        marks.setMatrixAt(index, place.matrix);
        index++;
      });
    }
    skirts.castShadow = tops.castShadow = true;
    this.rise.add(skirts, tops, marks);
  }

  /** The column of lights over every instrument's strip. Each light is recolored when its meter moves. */
  private buildLights(instruments: number): THREE.InstancedMesh {
    const lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.34, 0.044), new THREE.MeshBasicMaterial(), Math.max(1, instruments * SEGMENTS));
    const place = new THREE.Matrix4();
    for (let index = 0; index < instruments; index++) {
      for (let light = 0; light < SEGMENTS; light++) {
        lights.setMatrixAt(index * SEGMENTS + light, place.makeTranslation(this.where.strips[index], 0.16 + light * 0.063, 0.006));
        lights.setColorAt(index * SEGMENTS + light, this.shade.set('#000000'));
      }
    }
    this.bridge.add(lights);
    return lights;
  }

  /** Lights a channel's meter up to its level: in the instrument's color, with the top two lights white hot. */
  private showMeter(channel: Channel, index: number, level: number): void {
    const lit = litSegments(level);
    if (lit === channel.lit) return;
    channel.lit = lit;
    const sounding = channel.standing === 'on' || channel.standing === 'solo';
    for (let light = 0; light < SEGMENTS; light++) {
      this.shade.copy(sounding ? channel.color : SILENT);
      if (light >= lit) this.shade.multiplyScalar(0.06);
      else if (sounding && light >= SEGMENTS - 2) this.shade.set('#fff4d6').multiplyScalar(1.3);
      else this.shade.multiplyScalar(sounding ? 1.25 : 0.7);
      this.lights.setColorAt(index * SEGMENTS + light, this.shade);
    }
    this.lights.instanceColor!.needsUpdate = true;
  }

  /** The control under the pointer, with the point of the fader panel the pointer is over. */
  private under(event: MouseEvent): { control: Control; grip: boolean; distance: number } | null {
    this.aim(event);
    const hit = this.ray.intersectObjects(this.targets, false)[0];
    if (!hit) return null;
    return { control: hit.object.userData.control as Control, grip: Boolean(hit.object.userData.grip), distance: this.bed.worldToLocal(hit.point.clone()).z };
  }

  private aim(event: MouseEvent): void {
    const box = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1), this.camera);
  }

  /** How far from the hinge the pointer is, measured on the fader panel, wherever on screen it has wandered. */
  private reach(event: MouseEvent): number | null {
    this.aim(event);
    const panel = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0).applyQuaternion(this.bed.quaternion), this.bed.localToWorld(new THREE.Vector3(0, 0.1, 0)));
    const point = this.ray.ray.intersectPlane(panel, new THREE.Vector3());
    return point ? this.bed.worldToLocal(point).z : null;
  }

  private press(event: PointerEvent): void {
    const found = this.under(event);
    if (!found) return;
    const { control } = found;
    if (control.kind === 'fader' || control.kind === 'master') {
      const cap = control.kind === 'master' ? this.masterCap : this.channels[control.index].cap;
      const reach = this.reach(event) ?? cap.position.z;
      this.drag = { control, offset: found.grip ? cap.position.z - reach : 0 }; // a press beside the cap brings the cap there
      this.renderer.domElement.setPointerCapture(event.pointerId);
      this.renderer.domElement.style.cursor = 'grabbing';
      this.slide(event);
      return;
    }
    this.act(control);
  }

  private move(event: PointerEvent): void {
    if (this.drag) {
      this.slide(event);
      return;
    }
    const found = this.under(event);
    this.renderer.domElement.style.cursor = !found ? 'default' : found.control.kind === 'fader' || found.control.kind === 'master' ? 'grab' : 'pointer';
  }

  private release(event: PointerEvent): void {
    if (!this.drag) return;
    this.drag = null;
    this.renderer.domElement.releasePointerCapture(event.pointerId);
    this.renderer.domElement.style.cursor = 'grab';
  }

  /** A double click on a fader puts it back at 0 dB. */
  private reset(event: MouseEvent): void {
    const control = this.under(event)?.control;
    if (control?.kind === 'fader') this.actions.fader(control.index, UNITY);
    if (control?.kind === 'master') this.actions.master(UNITY);
  }

  private slide(event: MouseEvent): void {
    const reach = this.reach(event);
    if (!this.drag || reach === null) return;
    const position = positionAt(reach + this.drag.offset);
    if (this.drag.control.kind === 'master') this.actions.master(position);
    else if (this.drag.control.kind === 'fader') this.actions.fader(this.drag.control.index, position);
  }

  private act(control: Control): void {
    if (control.kind === 'mute') this.actions.mute(control.index);
    if (control.kind === 'solo') this.actions.solo(control.index);
    if (control.kind === 'play') this.actions.play();
    if (control.kind === 'clear') this.actions.clear();
    if (control.kind === 'speed') this.actions.speed(control.percent);
  }

  /**
   * Writes down where each control is on screen, as `data-controls` on the canvas. Nothing in the app
   * reads it: it lets a test press the same spots a person would.
   */
  private mark(): void {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const spots: Record<string, [number, number]> = {};
    const point = new THREE.Vector3();
    for (const target of this.targets) {
      const control = target.userData.control as Control;
      if ((control.kind === 'fader' || control.kind === 'master') && !target.userData.grip) continue;
      target.getWorldPosition(point).project(this.camera);
      const name = 'index' in control ? `${control.kind}:${control.index}` : 'percent' in control ? `speed:${control.percent}` : control.kind;
      spots[name] = [Math.round(((point.x + 1) / 2) * width), Math.round(((1 - point.y) / 2) * height)];
    }
    this.renderer.domElement.dataset.controls = JSON.stringify(spots);
  }
}

const SIDE = new THREE.MeshStandardMaterial({ color: '#3a3c48', roughness: 0.5 }); // the sides of every button cap
const UNLIT = '#b9bccb'; // the top of a button whose light is out
const BACKLIGHT = 0.1; // the faint glow that keeps a dark button's name readable

/** The shape of a fader cap: wide, low and rounded, to fit under a fingertip. */
function capShape(): THREE.BufferGeometry {
  return new RoundedBoxGeometry(0.5, 0.16, 0.36, 3, 0.05);
}
