import { api } from '../api';
import { type Loop, positionAfter } from './clock';
import { loudness } from './meter';

const METER_SAMPLES = 2048; // what a meter looks at: about a twentieth of a second
const GLIDE = 0.015; // seconds a fader takes to reach a new level, so a change never clicks
const LEAD = 0.02; // seconds between asking for sound and its start, so every instrument starts on the same sample

/** One instrument's way to the speakers: its recording, a meter on the sound as recorded, then its fader. */
interface Channel {
  recording: AudioBuffer | null;
  meter: AnalyserNode;
  fader: GainNode;
}

/**
 * Plays one song as a mixing console does: a recording per instrument, each through its own fader into
 * a master fader. The recordings arrive already slowed to the chosen speed and start together, so they
 * stay lined up. All times this class takes and returns are song time, whatever the speed.
 */
export class Engine {
  readonly context = new AudioContext();
  playing = false;
  speed = 100;
  loop: Loop | null = null;
  duration = 0;
  onStop: () => void = () => {};

  private readonly channels = new Map<string, Channel>();
  private readonly master: GainNode;
  private readonly outputMeters: [AnalyserNode, AnalyserNode]; // what reaches the left speaker, and the right
  private readonly heard = new Float32Array(METER_SAMPLES);
  private sources: AudioBufferSourceNode[] = [];
  private startedAt = 0;
  private offset = 0;

  constructor(tracks: string[]) {
    const { context } = this;
    this.master = context.createGain();
    this.outputMeters = [this.buildMeter(), this.buildMeter()];
    const sides = context.createChannelSplitter(2);
    this.master.connect(context.destination);
    this.master.connect(sides);
    this.outputMeters.forEach((meter, side) => sides.connect(meter, side));
    for (const track of tracks) {
      const channel = { recording: null, meter: this.buildMeter(), fader: context.createGain() };
      channel.meter.connect(channel.fader).connect(this.master);
      this.channels.set(track, channel);
    }
  }

  /** Loads every instrument's recording at a speed (percent). Keeps the position; playback resumes if it was on. */
  async load(songId: string, speed: number, duration: number): Promise<void> {
    const tracks = [...this.channels.keys()];
    const first = await this.fetchTrack(songId, tracks[0], speed); // the first request makes the slowed copies of them all
    const rest = await Promise.all(tracks.slice(1).map((track) => this.fetchTrack(songId, track, speed)));
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    [first, ...rest].forEach((recording, index) => (this.channels.get(tracks[index])!.recording = recording));
    this.speed = speed;
    this.duration = duration;
    if (wasPlaying) this.play();
  }

  /** How loud a track plays, as a multiplier: 0 is silent, 1 is as recorded. */
  setGain(track: string, gain: number): void {
    this.channels.get(track)?.fader.gain.setTargetAtTime(gain, this.context.currentTime, GLIDE);
  }

  setMaster(gain: number): void {
    this.master.gain.setTargetAtTime(gain, this.context.currentTime, GLIDE);
  }

  /** How loud a track is right now as recorded, before its fader. Zero while nothing plays. */
  level(track: string): number {
    const channel = this.channels.get(track);
    return channel && this.playing ? this.read(channel.meter) : 0;
  }

  /** How loud what reaches the left and the right speaker is right now. */
  masterLevels(): [number, number] {
    return this.playing ? [this.read(this.outputMeters[0]), this.read(this.outputMeters[1])] : [0, 0];
  }

  time(): number {
    if (!this.playing) return this.offset;
    const real = this.context.currentTime - this.startedAt - (this.context.outputLatency || 0);
    return positionAfter(this.offset, (real * this.speed) / 100, this.loop, this.duration);
  }

  play(): void {
    if (this.playing || !this.loaded()) return;
    void this.context.resume();
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    if (this.loop && (this.offset < this.loop.start || this.offset >= this.loop.end)) {
      this.offset = this.loop.start;
    }
    this.startedAt = this.context.currentTime + LEAD;
    this.sources = [...this.channels.values()].map((channel) => this.start(channel));
    this.sources[0].onended = () => this.finished();
    this.playing = true;
  }

  pause(): void {
    if (!this.playing) return;
    this.offset = this.time();
    this.silence();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(seconds: number): void {
    const wasPlaying = this.playing;
    if (wasPlaying) this.silence();
    this.offset = Math.max(0, Math.min(this.duration - 0.05, seconds));
    if (wasPlaying) this.play();
  }

  setLoop(loop: Loop | null): void {
    const at = this.time();
    this.loop = loop;
    this.seek(loop && (at < loop.start || at >= loop.end) ? loop.start : at);
  }

  dispose(): void {
    this.silence();
    void this.context.close();
  }

  private buildMeter(): AnalyserNode {
    const meter = this.context.createAnalyser();
    meter.fftSize = METER_SAMPLES;
    return meter;
  }

  private read(meter: AnalyserNode): number {
    meter.getFloatTimeDomainData(this.heard);
    return loudness(this.heard);
  }

  private async fetchTrack(songId: string, track: string, speed: number): Promise<AudioBuffer> {
    return this.context.decodeAudioData(await api.audio(songId, track, speed));
  }

  private loaded(): boolean {
    return this.channels.size > 0 && [...this.channels.values()].every((channel) => channel.recording);
  }

  private start(channel: Channel): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    const stretch = 100 / this.speed; // buffer seconds per song second
    source.buffer = channel.recording;
    if (this.loop) {
      source.loop = true;
      source.loopStart = this.loop.start * stretch;
      source.loopEnd = this.loop.end * stretch;
    }
    source.connect(channel.meter);
    source.start(this.startedAt, this.offset * stretch);
    return source;
  }

  private silence(): void {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources = [];
    this.playing = false;
  }

  private finished(): void {
    this.silence();
    this.offset = 0;
    this.onStop();
  }
}
