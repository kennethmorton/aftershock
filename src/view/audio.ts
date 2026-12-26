// Small synthesised noises. Phones allow no sound before the first tap, so nothing is made until then.
let context: AudioContext | null = null;
let muted = false;

/** Null until the first sound, and stopped until the browser says otherwise. */
export const audio = () => context;
export const setMuted = (on: boolean) => void (muted = on);

function tone(from: number, to: number, seconds: number, volume: number, type: OscillatorType = 'sine', delay = 0) {
  if (muted) return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const at = context.currentTime + delay;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(gain).connect(context.destination);
    osc.start(at);
    osc.stop(at + seconds);
  } catch {
    // No audio here. It was only a pop.
  }
}

/** A knock: a very short burst of noise. The solid part of putting something down. */
function knock(pitch: number, volume: number, delay = 0) {
  if (muted || !context) return;
  try {
    const at = context.currentTime + delay;
    const length = Math.round(context.sampleRate * 0.05);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = pitch;
    filter.Q.value = 1.2;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(context.destination);
    source.start(at);
  } catch {
    // Quietly, then.
  }
}

/** Phones only let sound start from inside a touch, and most sounds here come later than that. */
export function unlock() {
  try {
    context ??= new AudioContext();
    if (context.state !== 'running') void context.resume().catch(() => {});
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
    knock(900, 1.1);
    tone(170, 80, 0.07, 0.35, 'triangle');
    tone(note(n), note(n), 0.22, 0.13, 'sine', 0.015);
  },
  lift: () => knock(1900, 0.35),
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
  grab: (held: number) => tone(420 + held * 22, 760 + held * 30, 0.09, 0.16),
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
    tone(pitch, pitch * 0.97, 0.09, 0.07, 'sine');
    knock(3300, 0.16);
  },
  split: () => [0, 1, 2, 3, 4].forEach((n) => tone(380 + n * 110, 360 + n * 110, 0.14, 0.12, 'triangle', n * 0.08)),
};
