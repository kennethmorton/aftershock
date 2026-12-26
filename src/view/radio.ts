// The radio on the counter. It knows one song, played on the same few oscillators as everything else here.
import { audio } from './audio.ts';

const BEAT = 60 / 112;
/** Semitones from C, in eighths. Eight bars, and a dot is a rest. */
const TUNE = [
  '7 . 9 7 . 4 . .', '5 . 7 5 . 2 . .', '4 . 5 7 . 12 . 9', '7 . . . . . 4 5',
  '7 . 9 7 . 4 . .', '5 . 9 12 . 14 . .', '12 . 11 9 . 7 . 5', '4 . 2 0 . . . .',
].flatMap((bar) => bar.split(' ').map((n) => (n === '.' ? null : Number(n))));
const ROOTS = [0, 5, 0, 7, 9, 5, 7, 0];

export class Radio {
  private out: GainNode | null = null;
  private timer = 0;
  private at = 0;
  private step = 0;
  private on = false;

  /** Starts it or stops it. Nothing happens until the browser allows sound. */
  play(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    clearInterval(this.timer);
    if (on) this.timer = window.setInterval(this.ahead, 200);
    else {
      // Whatever was already booked goes with it.
      this.out?.disconnect();
      this.out = null;
    }
  }
  /** How loud it is from this many metres away. */
  from(metres: number) {
    const context = audio();
    if (this.out && context) this.out.gain.setTargetAtTime(0.05 + 0.32 / (1 + (metres / 2.6) ** 2), context.currentTime, 0.15);
  }

  /** Books the next half second or so. */
  private ahead = () => {
    const context = audio();
    if (!context || context.state !== 'running') return;
    if (!this.out) {
      this.out = context.createGain();
      this.out.gain.value = 0;
      // A small speaker.
      const small = context.createBiquadFilter();
      small.type = 'lowpass';
      small.frequency.value = 2600;
      this.out.connect(small).connect(context.destination);
      this.step = 0;
      this.at = context.currentTime + 0.1;
    }
    // After a pause there is no point in catching up.
    if (this.at < context.currentTime) this.at = context.currentTime + 0.05;
    while (this.at < context.currentTime + 0.6) {
      const n = this.step % TUNE.length;
      const root = ROOTS[Math.floor(n / 8)];
      const note = TUNE[n];
      if (note !== null) this.note(context, 72 + note, BEAT * 0.8, 0.24, 'triangle');
      if (n % 4 === 0) this.note(context, 36 + root + (n % 8 ? 7 : 0), BEAT * 0.9, 0.42, 'triangle');
      if (n % 4 === 2) for (const up of [0, root === 9 ? 3 : 4, 7]) this.note(context, 48 + root + up, BEAT * 0.3, 0.09, 'sawtooth');
      this.at += BEAT / 2;
      this.step++;
    }
  };
  private note(context: AudioContext, key: number, seconds: number, volume: number, type: OscillatorType) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.value = 440 * 2 ** ((key - 69) / 12);
    gain.gain.setValueAtTime(0, this.at);
    gain.gain.linearRampToValueAtTime(volume, this.at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, this.at + seconds);
    osc.connect(gain).connect(this.out!);
    osc.start(this.at);
    osc.stop(this.at + seconds);
  }
}
