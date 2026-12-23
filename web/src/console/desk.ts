import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Standing, type Strip, UNITY } from '../audio/mix';
import { INK, PAPER, VOLT, trackColor } from '../theme';
import type { Track } from '../types';
import { BED, BRIDGE, CENTER, capAt, channelNeedle, needleAt, places, positionAt } from './geometry';
import { type Legend, Readout, type Symbol, VU, bedTexture, brandTexture, bridgeTexture, capTexture, centerTexture, scribbleTexture, symbolTexture, vuTexture } from './textures';

const SLOPE = { bed: 0.12, bridge: -0.8 }; // how each panel leans, in radians
const ARMREST = 0.42;
const SLOT = 0.64; // where the fader slot is across a strip, from its left edge
const KEYS = { x: -0.27, mute: 2.6, solo: 3.02, size: [0.36, 0.32] as [number, number] }; // the two buttons beside the low end of a fader
const METER = { width: 0.9, at: 0.9, name: 0.36 }; // a channel's meter on the bridge: how wide, and how high it and the name under it sit
const OUTPUT = { width: 1.5, at: 0.84, name: 0.2 }; // the two bigger meters for what you hear
const MASTER = 4.36; // where the master fader is across the center section
const WHEEL = { x: 2.95, distance: 2.02, radius: 0.47 };
const TRANSPORT = 3.06; // how far from the hinge the row of transport buttons runs
const SPEEDS = [50, 60, 70, 80, 90, 100];
const MUTE_RED = '#ff3340';
const PLAY_GREEN = '#3dff8a';
const KEY_CAP = '#bdb8ab'; // the warm grey of a button whose light is out
const MUTE_CAP = '#b8454b'; // a mute button is red even when it is out, so it is found at a glance
const LIT = 0.95; // how bright a meter's dial is, and how dim when its instrument is silenced
const DIM = 0.3;
const EYE = { height: 15, back: 8.6 }; // where the engineer's eyes are, from the hinge under the bridge

/** What a control does when it is pressed or moved. */
export interface ConsoleHost {
  fader(index: number, position: number): void;
  master(position: number): void;
  mute(index: number): void;
  solo(index: number): void;
  play(): void;
  stop(): void;
  start(): void; // back to the start of the song, or of the part that repeats
  skip(way: -1 | 1): void;
  cycle(): void; // repeat the section the song is in, or stop repeating
  speed(percent: number): void;
  clear(): void;
}

type Control =
  | { kind: 'fader'; index: number }
  | { kind: 'master' }
  | { kind: 'mute'; index: number }
  | { kind: 'solo'; index: number }
  | { kind: 'play' | 'stop' | 'start' | 'rewind' | 'forward' | 'cycle' | 'clear' }
  | { kind: 'speed'; percent: number };

/** A button with a light under its cap. Only the top of the cap carries its name and lights up. */
interface Button {
  face: THREE.MeshStandardMaterial;
  rest: string; // the color of its cap when the light is out
}

/** A VU meter on the bridge: the needle, where it stands from 0 to 1, and the lamp behind its dial. */
interface Meter {
  needle: THREE.Group;
  at: number;
  dial: THREE.MeshBasicMaterial;
}

interface Channel {
  cap: THREE.Group;
  line: THREE.MeshStandardMaterial; // the colored line across the cap
  mute: Button;
  solo: Button;
  meter: Meter;
  name: THREE.MeshBasicMaterial;
  color: THREE.Color;
}

/**
 * The mixing console, built in 3D after a large studio desk: for every instrument a long fader with a
 * ridged metal cap, its mute and solo buttons beside it, and a VU meter with its name on the bridge
 * above. The center section has the time, the speeds, a tape-machine transport with its wheel and
 * the master fader, under the two meters for what you hear. The desk is as wide as the song needs.
 */
export class Console {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly bed = new THREE.Group(); // the panel with the faders. Things on it are placed by how far they are from the hinge
  private readonly bridge = new THREE.Group(); // the meter bridge. Things on it are placed by how high they are
  private readonly where: ReturnType<typeof places>;
  private readonly width: number; // of everything in use, in strips
  private readonly channels: Channel[] = [];
  private readonly targets: THREE.Object3D[] = [];
  private readonly output: Meter[] = [];
  private readonly readout = new Readout();
  private readonly masterCap = new THREE.Group();
  private readonly wheel = new THREE.Group();
  private readonly cones: THREE.Mesh[] = []; // the woofer of the monitor speaker on each side
  private readonly buttons: Record<'play' | 'stop' | 'cycle' | 'clear', Button>;
  private readonly speedButtons = new Map<number, Button>();
  private readonly signs = { play: symbolTexture('play'), pause: symbolTexture('pause') };
  private readonly dialFace = vuTexture();
  private readonly observer: ResizeObserver;
  private readonly ray = new THREE.Raycaster();
  private drag: { control: Control; offset: number } | null = null;

  constructor(private readonly host: HTMLElement, tracks: Track[], private readonly actions: ConsoleHost) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(INK);

    this.where = places(tracks.length);
    this.width = tracks.length + CENTER;
    this.bed.rotation.x = SLOPE.bed;
    this.bridge.rotation.x = SLOPE.bridge;
    this.scene.add(this.bed, this.bridge);
    this.light();
    this.buildFrame(tracks.length);
    this.buildMonitors();
    const mute = capTexture('MUTE');
    const solo = capTexture('SOLO');
    tracks.forEach((track, index) => this.channels.push(this.buildChannel(track, index, mute, solo)));
    this.buttons = this.buildCenter();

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
      channel.line.emissive.copy(channel.color).multiplyScalar(sounding ? 1 : 0.15);
      channel.meter.dial.color.setScalar(sounding ? LIT : DIM);
      channel.name.color.setScalar(sounding ? 1 : DIM);
      this.glow(channel.mute, strip.muted ? MUTE_RED : null);
      this.glow(channel.solo, strip.soloed ? VOLT : null);
    });
    this.masterCap.position.z = capAt(master);
    this.glow(this.buttons.clear, strips.some((strip) => strip.muted || strip.soloed) ? VOLT : null);
    this.mark();
  }

  setPlaying(playing: boolean): void {
    const { play, stop } = this.buttons;
    play.face.map = play.face.emissiveMap = playing ? this.signs.pause : this.signs.play;
    this.glow(play, playing ? PLAY_GREEN : null);
    this.glow(stop, playing ? null : PAPER);
  }

  /** Lights the cycle button while a part of the song repeats. */
  setLooping(looping: boolean): void {
    this.glow(this.buttons.cycle, looping ? VOLT : null);
  }

  setSpeed(percent: number): void {
    this.speedButtons.forEach((button, each) => this.glow(button, each === percent ? PAPER : null));
  }

  /** Shows the time in the counter and turns the wheel with the song, as a tape machine's would. */
  setTime(text: string, seconds: number): void {
    this.readout.say(text);
    this.wheel.rotation.y = -seconds * 1.6;
  }

  /** Draws the console. `levels` is how brightly each instrument shows, 0 to 1, and `output` the left and right level where 1 is full scale. */
  frame(levels: number[], output: [number, number], seconds: number): void {
    const pull = 1 - Math.exp(-seconds * 9); // a VU needle takes about a third of a second to get there
    this.channels.forEach((channel, index) => swing(channel.meter, channelNeedle(levels[index]), pull));
    this.output.forEach((meter, side) => swing(meter, needleAt(output[side]), pull));
    this.cones.forEach((cone, side) => (cone.position.z = CONE + Math.min(output[side], 1) * 0.05)); // the woofers push out with the sound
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
   * Looks down from the engineer's chair so the view runs from the armrest to the hood of the meter bridge.
   * In a narrow window the view widens until the whole desk still fits.
   */
  private placeCamera(): void {
    const eye = new THREE.Vector3(this.where.middle, EYE.height, EYE.back);
    const sight = (point: THREE.Vector3) => Math.atan2(point.y - eye.y, eye.z - point.z);
    const top = sight(this.bridge.localToWorld(new THREE.Vector3(0, BRIDGE + HOOD + 0.06, 0)));
    const bottom = sight(this.bed.localToWorld(new THREE.Vector3(0, 0, BED + ARMREST + 0.12)));
    const pitch = (top + bottom) / 2;
    const tall = Math.tan((top - bottom) / 2 / 0.97);
    const wide = (this.width / 2 + CHEEK + 0.15) / eye.distanceTo(new THREE.Vector3(eye.x, 0, BED * 0.8));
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
    this.scene.environmentIntensity = 0.42; // enough of a room for the metal fader caps to mirror
    room.dispose();
    const lamp = new THREE.SpotLight('#ffe7c4', 2.1, 0, 0.55, 0.8, 0);
    lamp.position.set(this.where.middle - 4, 16, 9);
    lamp.target.position.set(this.where.middle + 0.5, 0, 1.4);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    lamp.shadow.bias = -0.0004;
    lamp.shadow.radius = 5;
    const stage = new THREE.DirectionalLight('#6f66d8', 0.6);
    stage.position.set(this.where.middle, 5, -9);
    stage.target.position.set(this.where.middle, 0, 2);
    this.scene.add(lamp, lamp.target, stage, stage.target, new THREE.HemisphereLight('#8f95d8', '#0b0914', 0.3));
  }

  /** The desk itself: the fader panel, the bridge with its hood, the armrest, and a rounded cheek at each end. */
  private buildFrame(instruments: number): void {
    const middle = this.where.middle;
    const shell = new THREE.MeshStandardMaterial({ color: '#16171c', roughness: 0.42, metalness: 0.5 });
    if (instruments) {
      const tiles = bedTexture(SLOT);
      tiles.repeat.x = instruments;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(instruments, BED).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.52, metalness: 0.4 }));
      panel.position.set(this.where.center - instruments / 2, 0, BED / 2);
      panel.receiveShadow = true;
      this.bed.add(panel);
    }
    const screens = bridgeTexture();
    screens.repeat.x = this.width;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(this.width, BRIDGE), new THREE.MeshStandardMaterial({ map: screens, roughness: 0.25, metalness: 0.6 }));
    glass.position.set(middle, BRIDGE / 2, 0);
    const hood = new THREE.Mesh(new RoundedBoxGeometry(this.width + CHEEK * 2, HOOD, 0.7, 4, 0.08), shell);
    hood.position.set(middle, BRIDGE + HOOD / 2, -0.26);
    const brand = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4 * (96 / 1024)), new THREE.MeshBasicMaterial({ map: brandTexture(), transparent: true }));
    brand.position.set(this.where.center + CENTER / 2, BRIDGE + HOOD / 2, 0.095);
    const back = new THREE.Mesh(new THREE.BoxGeometry(this.width, BRIDGE, 0.5), shell);
    back.position.set(middle, BRIDGE / 2, -0.26);
    this.bridge.add(glass, hood, brand, back);

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(ARMREST / 2, ARMREST / 2, this.width, 24, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#131316', roughness: 0.62 }));
    pad.scale.set(1, 0.55, 1);
    pad.position.set(middle, -0.02, BED + ARMREST / 2);
    pad.receiveShadow = true;
    const front = new THREE.Mesh(new THREE.BoxGeometry(this.width, 0.7, 0.16), shell);
    front.position.set(middle, -0.37, BED + ARMREST + 0.04);
    const under = new THREE.Mesh(new THREE.BoxGeometry(this.width, 0.6, BED + ARMREST), shell);
    under.position.set(middle, -0.32, (BED + ARMREST) / 2);
    this.bed.add(pad, front, under);
    for (const side of [-1, 1]) {
      const x = middle + side * (this.width / 2 + CHEEK / 2);
      const low = new THREE.Mesh(new RoundedBoxGeometry(CHEEK, 0.9, BED + ARMREST + 0.5, 4, 0.12), shell);
      low.position.set(x, -0.3, (BED + ARMREST) / 2 + 0.02);
      low.castShadow = true;
      const high = new THREE.Mesh(new RoundedBoxGeometry(CHEEK, BRIDGE + 0.3, 0.8, 4, 0.12), shell);
      high.position.set(x, BRIDGE / 2 + 0.02, -0.2);
      this.bed.add(low);
      this.bridge.add(high);
    }
  }

  private buildChannel(track: Track, index: number, mute: THREE.Texture, solo: THREE.Texture): Channel {
    const x = this.where.strips[index];
    const color = new THREE.Color(trackColor(track.id));
    const line = new THREE.MeshStandardMaterial({ color: '#0c0c10', emissive: color, emissiveIntensity: 1.2 });
    const name = new THREE.MeshBasicMaterial({ map: scribbleTexture(track.name, trackColor(track.id)) });
    const label = new THREE.Mesh(new THREE.PlaneGeometry(METER.width, METER.width * NAME), name);
    label.position.set(x, METER.name, 0.006);
    this.bridge.add(label);
    return {
      cap: this.faderCap({ kind: 'fader', index }, x - 0.5 + SLOT, line, new THREE.Group()),
      line,
      name,
      color,
      meter: this.buildMeter(x, METER.width, METER.at),
      mute: this.button({ kind: 'mute', index }, mute, KEYS.size, x + KEYS.x, KEYS.mute, MUTE_CAP),
      solo: this.button({ kind: 'solo', index }, solo, KEYS.size, x + KEYS.x, KEYS.solo),
    };
  }

  /** A fader: an unseen pad over its slot to catch a press anywhere along it, and the cap that slides. */
  private faderCap(control: Control, x: number, line: THREE.MeshStandardMaterial, cap: THREE.Group): THREE.Group {
    const body = new THREE.Mesh(CAP, CHROME);
    body.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(CAP_SIZE.width + 0.004, 0.012, 0.045), line);
    stripe.position.y = CAP_SIZE.base + CAP_SIZE.dip + 0.006;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(CAP_SIZE.width, CAP_SIZE.base, CAP_SIZE.length), new THREE.MeshStandardMaterial({ color: '#1b1c21', roughness: 0.4, metalness: 0.4 }));
    foot.position.y = CAP_SIZE.base / 2;
    cap.add(body, stripe, foot);
    cap.position.set(x, 0.02, capAt(UNITY));
    const slot = new THREE.Mesh(new THREE.PlaneGeometry(0.5, capAt(0) - capAt(1) + CAP_SIZE.length).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false }));
    slot.position.set(x, 0.02, (capAt(0) + capAt(1)) / 2);
    body.userData.control = slot.userData.control = control;
    body.userData.grip = true;
    this.targets.push(body, slot);
    this.bed.add(cap, slot);
    return cap;
  }

  private button(control: Control, label: THREE.Texture, [width, depth]: [number, number], x: number, distance: number, rest = KEY_CAP): Button {
    const face = new THREE.MeshStandardMaterial({ map: label, emissiveMap: label, emissive: '#ffffff', emissiveIntensity: BACKLIGHT, color: rest, roughness: 0.45 });
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(width, 0.11, depth, 2, 0.03), [SIDE, SIDE, face, SIDE, SIDE, SIDE]);
    mesh.position.set(x, 0.055, distance);
    mesh.castShadow = true;
    mesh.userData.control = control;
    this.targets.push(mesh);
    this.bed.add(mesh);
    return { face, rest };
  }

  /** Lights a button in a color, or puts its light out. */
  private glow(button: Button, color: string | null): void {
    button.face.emissive.set(color ?? '#ffffff');
    button.face.emissiveIntensity = color ? 1 : BACKLIGHT;
    button.face.color.set(color ? '#1c1c22' : button.rest); // a lit cap shows its own light, not the room's
  }

  /** The center section: the counter, the speeds, the transport with its wheel, and the master fader under the two output meters. */
  private buildCenter(): Console['buttons'] {
    const left = this.where.center;
    const legends: Legend[] = [
      { text: 'SPEED  %', x: 0.36, distance: 0.86 },
      { text: 'SOLO  AND  MUTE', x: 0.36, distance: 1.62 },
      { text: 'TRANSPORT', x: 0.36, distance: 2.7 },
      { text: 'MAIN  FADER', x: MASTER - 0.52, distance: 0.22 },
    ];
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(CENTER, BED).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: centerTexture(MASTER, legends, WHEEL), roughness: 0.52, metalness: 0.4 }));
    plate.position.set(left + CENTER / 2, 0, BED / 2);
    plate.receiveShadow = true;
    const counter = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.readout.texture }));
    counter.position.set(left + 1.76, 0.03, 0.42);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.05, 0.64), new THREE.MeshStandardMaterial({ color: '#0b0b0f', roughness: 0.3, metalness: 0.6 }));
    frame.position.set(left + 1.76, 0.0, 0.42);
    this.bed.add(plate, frame, counter);
    SPEEDS.forEach((percent, index) => {
      this.speedButtons.set(percent, this.button({ kind: 'speed', percent }, capTexture(String(percent)), [0.44, 0.34], left + 0.58 + index * 0.48, 1.16));
    });
    this.buildWheel(left + WHEEL.x);
    const keys: [Control['kind'] & Symbol, number][] = [['start', 0.6], ['rewind', 1.14], ['forward', 1.68], ['stop', 2.22], ['play', 2.76], ['cycle', 3.3]];
    const made = new Map(keys.map(([kind, x]) => [kind, this.button({ kind } as Control, kind === 'play' ? this.signs.play : symbolTexture(kind), [0.48, 0.42], left + x, TRANSPORT)]));
    const clear = this.button({ kind: 'clear' }, capTexture('CLEAR'), [1.0, 0.42], left + 0.86, 2.02);

    const red = new THREE.MeshStandardMaterial({ color: '#0c0c10', emissive: '#ff2d2d', emissiveIntensity: 1.2 });
    this.faderCap({ kind: 'master' }, left + MASTER, red, this.masterCap);
    this.output.push(this.buildMeter(left + 1.02, OUTPUT.width, OUTPUT.at), this.buildMeter(left + 2.64, OUTPUT.width, OUTPUT.at));
    const names: [string, number, number][] = [['Left', 1.02, 0.6], ['Right', 2.64, 0.6], ['Master', MASTER, METER.width]];
    for (const [text, x, width] of names) {
      const label = new THREE.Mesh(new THREE.PlaneGeometry(width, width * NAME), new THREE.MeshBasicMaterial({ map: scribbleTexture(text, PAPER) }));
      label.position.set(left + x, text === 'Master' ? METER.name : OUTPUT.name, 0.006);
      this.bridge.add(label);
    }
    return { play: made.get('play')!, stop: made.get('stop')!, cycle: made.get('cycle')!, clear };
  }

  /** The jog wheel of the transport: a heavy black disc with a dimple for a fingertip. It turns as the song plays. */
  private buildWheel(x: number): void {
    const rubber = new THREE.MeshStandardMaterial({ color: '#0e0e11', roughness: 0.55, metalness: 0.2 });
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL.radius, WHEEL.radius + 0.03, 0.16, 48), rubber);
    rim.position.y = 0.08;
    rim.castShadow = true;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL.radius - 0.06, WHEEL.radius - 0.02, 0.03, 48), new THREE.MeshStandardMaterial({ color: '#18181d', roughness: 0.35, metalness: 0.5 }));
    top.position.y = 0.17;
    const dimple = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 24), new THREE.MeshStandardMaterial({ color: '#3a3c46', roughness: 0.3, metalness: 0.7 }));
    dimple.position.set(0, 0.19, -WHEEL.radius * 0.6);
    this.wheel.add(rim, top, dimple);
    this.wheel.position.set(x, 0.01, WHEEL.distance);
    this.bed.add(this.wheel);
  }

  /**
   * A monitor speaker on a stand at each end of the desk, turned toward the engineer. They fill the room
   * beside a small console and are out of sight beside a wide one.
   */
  private buildMonitors(): void {
    const cabinet = new THREE.MeshStandardMaterial({ color: '#121317', roughness: 0.55, metalness: 0.2 });
    const paper = new THREE.MeshStandardMaterial({ color: '#2b2d35', roughness: 0.7 });
    for (const side of [-1, 1]) {
      const speaker = new THREE.Group();
      const box = new THREE.Mesh(new RoundedBoxGeometry(1.7, 2.5, 1.3, 4, 0.08), cabinet);
      box.castShadow = true;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.04, 48).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#07070a', roughness: 0.35, metalness: 0.6 }));
      ring.position.set(0, -0.42, 0.66);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.16, 48, 1, true).rotateX(-Math.PI / 2), paper);
      cone.material.side = THREE.DoubleSide;
      cone.position.set(0, -0.42, CONE);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), paper);
      cap.position.z = -0.08;
      cone.add(cap);
      const tweeter = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3a3c46', roughness: 0.3, metalness: 0.7 }));
      tweeter.position.set(0, 0.72, 0.62);
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.035, 12), new THREE.MeshBasicMaterial({ color: '#7dffb0' }));
      lamp.position.set(0.64, -1.08, 0.656);
      speaker.add(box, ring, cone, tweeter, lamp);
      speaker.position.set(this.where.middle + side * (this.width / 2 + CHEEK + 1.75), 1.0, -0.7);
      speaker.rotation.set(-0.62, -side * 0.38, 0, 'YXZ');
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 3, 16), cabinet);
      stand.position.set(speaker.position.x, -1.3, -0.5);
      this.scene.add(speaker, stand);
      this.cones.push(cone);
    }
  }

  /** A VU meter on the bridge, `width` wide with the middle of its dial at `height`. Its needle turns about a point below the dial. */
  private buildMeter(x: number, width: number, height: number): Meter {
    const tall = (width * VU.height) / VU.width;
    const pixel = width / VU.width;
    const dial = new THREE.MeshBasicMaterial({ map: this.dialFace }); // lit from behind, so the room's lamp does not wash it out
    dial.color.setScalar(LIT);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width, tall), dial);
    face.position.set(x, height, 0.008);
    const needle = new THREE.Group();
    needle.position.set(x, height + tall / 2 - VU.pivot * pixel, 0.014);
    const hand = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.012, width * 0.012), VU.reach * pixel), new THREE.MeshBasicMaterial({ color: '#0d0b08' }));
    hand.position.y = (VU.reach * pixel) / 2;
    needle.add(hand);
    needle.rotation.z = VU.swing;
    const rim = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.04, tall * 0.2), new THREE.MeshBasicMaterial({ color: '#050507' }));
    rim.position.set(x, height - tall / 2 - tall * 0.02, 0.02); // hides the needle's pivot, as the dial's lower edge does
    this.bridge.add(face, needle, rim);
    return { needle, at: 0, dial };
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
    if (control.kind === 'stop') this.actions.stop();
    if (control.kind === 'start') this.actions.start();
    if (control.kind === 'rewind') this.actions.skip(-1);
    if (control.kind === 'forward') this.actions.skip(1);
    if (control.kind === 'cycle') this.actions.cycle();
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

const SIDE = new THREE.MeshStandardMaterial({ color: '#33353f', roughness: 0.5 }); // the sides of every button cap
const CHROME = new THREE.MeshStandardMaterial({ color: '#d3d7de', roughness: 0.27, metalness: 1 });
const BACKLIGHT = 0.08; // the faint glow that keeps a dark button's name readable
const NAME = 0.3; // how tall a name display is for its width
const CONE = 0.71; // how far out of its cabinet a monitor's woofer sits at rest
const HOOD = 0.3; // how tall the hood over the meter bridge is
const CHEEK = 0.34; // how thick the cheek at each end of the desk is
const CAP_SIZE = { width: 0.36, length: 0.58, base: 0.07, dip: 0.07, lip: 0.12, ridges: 9 };
const CAP = capShape();

/** Moves a needle part of the way to where it should stand. */
function swing(meter: Meter, to: number, pull: number): void {
  meter.at += (to - meter.at) * pull;
  meter.needle.rotation.z = (1 - meter.at * 2) * VU.swing;
}

/**
 * The metal top of a fader cap: a row of ridges across it that dips in the middle, where the fingertip
 * rests, and rises to a lip at each end.
 */
function capShape(): THREE.BufferGeometry {
  const { width, length, base, dip, lip, ridges } = CAP_SIZE;
  const pitch = length / ridges;
  const parts = Array.from({ length: ridges }, (_, ridge) => {
    const along = (ridge / (ridges - 1)) * 2 - 1; // from -1 at the far end to 1 at the near end
    const height = dip + lip * along * along;
    return new THREE.BoxGeometry(width, height, pitch * 0.66).translate(0, base + height / 2, along * (length / 2 - pitch / 2));
  });
  return mergeGeometries(parts);
}
