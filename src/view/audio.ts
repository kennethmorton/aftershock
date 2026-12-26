// Small synthesised noises. Phones allow no sound before the first tap, so nothing is made until then.
let context: AudioContext | null = null;
let muted = false;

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

export const sounds = {
  /** Rises as the basket fills. */
  grab: (held: number) => tone(420 + held * 22, 760 + held * 30, 0.09, 0.16),
  put: () => tone(240, 90, 0.12, 0.3, 'triangle'),
  refuse: () => tone(170, 120, 0.16, 0.14, 'square'),
  reveal: () => [0, 1, 2].forEach((n) => tone(660 * 1.26 ** n, 670 * 1.26 ** n, 0.35, 0.09, 'sine', n * 0.07)),
  levitate: () => tone(90, 420, 0.8, 0.2, 'triangle'),
  summon: () => tone(1100, 180, 0.45, 0.13),
  split: () => [0, 1, 2, 3, 4].forEach((n) => tone(380 + n * 110, 360 + n * 110, 0.14, 0.12, 'triangle', n * 0.08)),
};
