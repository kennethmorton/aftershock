// Small synthesised noises. Phones allow no sound before the first tap, so nothing is made until then.
import type { Shape } from '../sim/items.ts';

let context: BaseAudioContext | null = null;
let master: GainNode | null = null;
let muted = false;
const LOUD = 1.5;

/** Null until the first sound, and stopped until the browser says otherwise. */
export const audio = () => context;

/** Where everything goes in: a volume, and then something to stop a lot of it at once from crackling. */
export function mixer(): GainNode {
  if (master && context) return master;
  return plug(context ?? new AudioContext());
}
/** Sends all sound to `to` from here on. Only the tests bring one of their own. */
export function plug(to: BaseAudioContext): GainNode {
  context = to;
  const limit = context.createDynamicsCompressor();
  limit.threshold.value = -9;
  limit.knee.value = 6;
  limit.ratio.value = 14;
  limit.attack.value = 0.002;
  limit.release.value = 0.16;
  master = context.createGain();
  master.gain.value = muted ? 0 : LOUD;
  master.connect(limit).connect(context.destination);
  knocks = [];
  return master;
}
export function setMuted(on: boolean) {
  muted = on;
  if (master && context) master.gain.setTargetAtTime(on ? 0 : LOUD, context.currentTime, 0.02);
}
/** Stops the clock while nobody is looking, so that nothing hums in a pocket. */
export function rest(on: boolean) {
  if (!(context instanceof AudioContext)) return;
  void (on ? context.suspend() : context.resume()).catch(() => {});
}

function tone(from: number, to: number, seconds: number, volume: number, type: OscillatorType = 'sine', delay = 0) {
  if (muted) return;
  try {
    const out = mixer();
    if (context instanceof AudioContext && context.state === 'suspended') void context.resume();
    const at = context!.currentTime + delay;
    const osc = context!.createOscillator();
    const gain = context!.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
    // From nothing, very quickly, or it starts with a click.
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + seconds);
  } catch {
    // No audio here. It was only a pop.
  }
}

/** A few bursts of noise, made once and used for every knock. */
let knocks: AudioBuffer[] = [];
/** A knock: a very short burst of noise. The solid part of putting something down. */
function knock(pitch: number, volume: number, delay = 0, narrow = 1.2) {
  if (muted || !context || !master) return;
  try {
    if (!knocks.length) {
      const length = Math.round(context.sampleRate * 0.05);
      knocks = Array.from({ length: 5 }, () => {
        const buffer = context!.createBuffer(1, length, context!.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
        return buffer;
      });
    }
    const at = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = knocks[Math.floor(Math.random() * knocks.length)];
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = pitch;
    filter.Q.value = narrow;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(master);
    source.start(at);
  } catch {
    // Quietly, then.
  }
}

/** Phones only let sound start from inside a touch, and most sounds here come later than that. */
export function unlock() {
  try {
    mixer();
    if (context instanceof AudioContext && context.state !== 'running') void context.resume().catch(() => {});
  } catch {
    // No audio on this one.
  }
}

/** Five notes that sound right in any order. */
const SCALE = [1, 1.125, 1.25, 1.5, 1.6875];
const note = (n: number) => 392 * SCALE[n % 5] * 2 ** Math.floor(n / 5);

export const sounds = {
  /** Climbs as a row fills, so the last few pull. `n` is 0 for the first in the row. */
  place(n: number) {
    // Heard more than everything else put together, so it is the one that has to be right.
    knock(900, 1.8);
    tone(170, 80, 0.11, 0.5, 'triangle');
    tone(note(n), note(n), 0.3, 0.17, 'sine', 0.015);
  },
  lift: () => knock(1900, 0.9),
  /**
   * What it is made of, going by its shape and size and nothing else, so that it gives nothing away: paper,
   * more of it the bigger it is, the twist of a wrapper, or a click for something round and hard.
   */
  handle(shape: Shape) {
    if (shape.kind === 'sphere') {
      knock(3600, 1, 0, 4);
      return tone(2500, 2350, 0.07, 0.09);
    }
    if (shape.kind === 'capsule') return [0, 0.022, 0.05].forEach((at, i) => knock(4200 + i * 900 + Math.random() * 500, 0.32, at, 2.4));
    const size = shape.x * shape.z * 1000;
    for (let n = 0; n < 2 + size; n++) knock(2300 + Math.random() * 3200, 0.2 + Math.random() * 0.25, n * 0.021 + Math.random() * 0.012, 1.6);
  },
  /** One foot, then the other. The rustling is somebody else's job. See ambience.ts. */
  step(left: boolean, fast: number) {
    tone(left ? 104 : 116, 58, 0.1, 0.16 + 0.08 * fast);
    knock(left ? 1150 : 1320, 0.22 + 0.12 * fast, 0.012);
  },
  /** A latch, then something pleased with itself. */
  claim: () => {
    knock(1500, 0.7);
    knock(2300, 0.6, 0.06);
    [5, 9].forEach((n, i) => tone(note(n), note(n), 0.28, 0.12, 'triangle', 0.08 + i * 0.08));
  },
  goal: () => [7, 9, 12].forEach((n, i) => tone(note(n), note(n), 0.35, 0.1, 'triangle', 0.18 + i * 0.09)),
  shelf: () => [5, 7, 8, 10, 8, 10, 12].forEach((n, i) => tone(note(n), note(n), 0.6, 0.14, 'triangle', 0.1 + i * 0.1)),
  slot: () => [5, 7, 8, 10, 12].forEach((n, i) => tone(note(n), note(n), 0.55, 0.14, 'triangle', 0.06 + i * 0.085)),
  finished: () => [0, 2, 3, 5, 7, 8, 10, 10, 12, 15].forEach((n, i) => tone(note(n), note(n), 0.7, 0.14, 'triangle', 0.3 + i * 0.12)),
  wrong() {
    knock(420, 0.9);
    tone(300, 150, 0.13, 0.22, 'triangle');
    tone(230, 330, 0.12, 0.12, 'triangle', 0.13);
  },
  /** Rises as the basket fills. */
  grab: (held: number) => tone(420 + held * 22, 760 + held * 30, 0.13, 0.2),
  put: () => tone(240, 90, 0.12, 0.3, 'triangle'),
  refuse: () => tone(170, 120, 0.16, 0.14, 'square'),
  reveal: () => [0, 1, 2].forEach((n) => tone(660 * 1.26 ** n, 670 * 1.26 ** n, 0.35, 0.09, 'sine', n * 0.07)),
  magnet: () => {
    tone(70, 190, 0.5, 0.3, 'triangle');
    [0, 1, 2, 3, 4, 5].forEach((n) => knock(700 + n * 130, 0.5, 0.18 + n * 0.05));
  },
  buy: () => {
    knock(2600, 0.6);
    [7, 10, 12].forEach((n, i) => tone(note(n), note(n), 0.3, 0.13, 'triangle', i * 0.07));
  },
  /** Three goes with a hammer, and then it works. */
  fix: () => {
    tone(150, 110, 0.05, 0.2, 'triangle');
    [0, 0.13, 0.26].forEach((at) => knock(1300, 1.1, at));
    [5, 7, 9, 12].forEach((n, i) => tone(note(n), note(n), 0.5, 0.13, 'triangle', 0.4 + i * 0.08));
  },
  star: () => [10, 12, 14, 15, 17].forEach((n, i) => tone(note(n), note(n), 0.5, 0.1, 'triangle', 0.8 + i * 0.09)),
  /** Not again. */
  quake: () => {
    [0, 0.35, 0.7, 1].forEach((at, i) => tone(52 - i * 4, 34, 0.6, 0.55, 'triangle', at));
    for (let i = 0; i < 22; i++) knock(180 + Math.random() * 900, 0.8, i * 0.065);
  },
  hat: () => [12, 14, 17, 19].forEach((n, i) => tone(note(n), note(n), 0.8, 0.1, 'sine', i * 0.11)),
  summon: () => tone(1100, 180, 0.45, 0.13),
  /** A rattle, longer the more there are. */
  scoop: (many: number) => {
    for (let n = 0; n < Math.min(9, 2 + many / 4); n++) knock(2400 + Math.random() * 1600, 0.4, n * 0.028);
    tone(300, 620, 0.12, 0.1);
  },
  /** One landing on glass. They come quickly, so it is short, and climbs as the jar fills. */
  plink: (full: number) => {
    const pitch = 1150 * 2 ** (full * 1.1) * (1 + Math.random() * 0.03);
    tone(pitch, pitch * 0.97, 0.14, 0.09, 'sine');
    knock(3300, 0.5);
  },
  split: () => [0, 1, 2, 3, 4].forEach((n) => tone(380 + n * 110, 360 + n * 110, 0.14, 0.12, 'triangle', n * 0.08)),
};
