// What the store sounds like when nobody is doing anything, and what it sounds like to walk through it.
// A few loops, made once out of noise, which are only ever turned up and down.
import { REPAIRS, type Repair } from '../config.ts';
import { audio, mixer, sounds } from './audio.ts';

const SECONDS = 3;
const at = (id: Repair) => REPAIRS.find((r) => r.id === id)!;

/** Fills a loop with something that starts now and then and dies away, `each` times a second. It wraps round, so there is no seam. */
function grains(data: Float32Array, rate: number, each: number, one: (t: number, seed: number) => number, length: number) {
  const n = Math.round(length * rate);
  for (let k = 0; k < each * SECONDS; k++) {
    const from = Math.floor(Math.random() * data.length);
    const seed = Math.random();
    // Mostly small ones.
    const loud = 0.12 + 0.88 * Math.random() ** 3;
    for (let i = 0; i < n; i++) data[(from + i) % data.length] += one(i / rate, seed) * loud * (1 - i / n) ** 3;
  }
}
const LOOPS = {
  /** Wrappers. */
  rustle: (data: Float32Array, rate: number) => {
    let last = 0;
    grains(data, rate, 130, () => {
      const now = Math.random() * 2 - 1;
      // Only the top of the noise. Paper has no bottom.
      const high = now - last;
      last = now;
      return high * 0.4;
    }, 0.011);
  },
  /** Jawbreakers knocking into each other. */
  clatter: (data: Float32Array, rate: number) =>
    grains(data, rate, 60, (t, seed) => Math.sin(2 * Math.PI * (2300 + seed * 2600) * t) * Math.exp(-t * 260) * 0.6, 0.03),
  /** The lamps. Whole numbers of waves, or it would tick every time round. */
  hum: (data: Float32Array, rate: number) => {
    for (let i = 0; i < data.length; i++) {
      const t = (i / rate) * 2 * Math.PI;
      data[i] = 0.5 * Math.sin(120 * t) + 0.22 * Math.sin(240 * t) + 0.12 * Math.sin(360 * t) + 0.05 * Math.sin(1080 * t);
    }
  },
  /** Coming in where the window was. */
  draught: (data: Float32Array, rate: number) => {
    const n = data.length;
    // Rounded off noise, joined up by fading its end into what came before its start.
    const fade = Math.round(rate * 0.5);
    const raw = new Float32Array(n + fade);
    let slow = 0;
    for (let i = 0; i < raw.length; i++) raw[i] = slow += (Math.random() * 2 - 1 - slow) * 0.045;
    for (let i = 0; i < n; i++) data[i] = (i < fade ? raw[i] * Math.sqrt(i / fade) + raw[n + i] * Math.sqrt(1 - i / fade) : raw[i]) * 3.2;
  },
};
type Loop = keyof typeof LOOPS;

/** How things are for the player just now. */
export interface Around {
  x: number;
  z: number;
  yaw: number;
  /** Pieces that moved in the last step of the physics, and how many of those were round. */
  stirred: number;
  round: number;
  fixed: Repair[];
}

export class Ambience {
  private loops: Partial<Record<Loop, { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }>> = {};
  private on = false;
  private walked = 0;
  private left = false;
  private lastX: number | null = null;
  private lastZ = 0;
  private speed = 0;
  private since = 0;

  play(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    this.lastX = null;
    if (on) return;
    for (const loop of Object.values(this.loops)) loop.source.stop();
    this.loops = {};
  }

  update(dt: number, around: Around) {
    const context = audio();
    if (!this.on || !context || context.state !== 'running') return;
    this.walk(dt, around);
    this.since += dt;
    if (this.since < 0.05) return;
    this.since = 0;
    for (const [name, [volume, pan]] of Object.entries(levels(around, context.currentTime))) this.set(context, name as Loop, volume, pan);
  }

  private walk(dt: number, { x, z }: Around) {
    const far = this.lastX === null ? 0 : Math.hypot(x - this.lastX, z - this.lastZ);
    this.lastX = x;
    this.lastZ = z;
    // Put down somewhere else, not walked there.
    if (far > 1 || !dt) return;
    this.speed += (far / dt - this.speed) * Math.min(1, dt * 8);
    if (this.speed < 0.35) {
      // The next step is heard as soon as they set off.
      this.walked = 0.35;
      return;
    }
    this.walked += far;
    if (this.walked < 0.5 + 0.11 * this.speed) return;
    this.walked = 0;
    this.left = !this.left;
    sounds.step(this.left, Math.min(1, this.speed / 5));
  }

  private set(context: BaseAudioContext, name: Loop, volume: number, pan: number) {
    let loop = this.loops[name];
    if (!loop) {
      if (!volume) return;
      const buffer = context.createBuffer(1, context.sampleRate * SECONDS, context.sampleRate);
      LOOPS[name](buffer.getChannelData(0), context.sampleRate);
      const [source, gain, side] = [context.createBufferSource(), context.createGain(), context.createStereoPanner()];
      source.buffer = buffer;
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain).connect(side).connect(mixer());
      source.start();
      loop = this.loops[name] = { source, gain, pan: side };
    }
    // Quick to start and slower to stop, like anything that has been knocked over.
    loop.gain.gain.setTargetAtTime(volume, context.currentTime, volume > loop.gain.gain.value ? 0.03 : 0.12);
    loop.pan.pan.setTargetAtTime(pan, context.currentTime, 0.08);
  }
}

/** How loud each loop should be, and how far to one side. */
export function levels({ x, z, yaw, stirred, round, fixed }: Around, time: number): Record<Loop, [volume: number, pan: number]> {
  const some = (n: number) => 1 - Math.exp(-n / 28);
  const window = at('window');
  const [dx, dz] = [window.x - x, window.z - z];
  const far = Math.hypot(dx, dz);
  // To the right of somebody looking along -z is +x.
  const side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, far);
  const gust = 0.65 + 0.35 * Math.sin(time * 0.7) * Math.sin(time * 0.31 + 1);
  return {
    rustle: [stirred - round > 0 ? 0.5 * some(stirred - round) : 0, 0],
    clatter: [round > 0 ? 0.34 * some(round) : 0, 0],
    // Half dead lamps are the noisy ones.
    hum: [fixed.includes('lights') ? 0.008 : 0.022, 0],
    draught: [fixed.includes('window') ? 0 : (0.02 + 0.16 / (1 + (far / 3) ** 2)) * gust, side * 0.7],
  };
}
