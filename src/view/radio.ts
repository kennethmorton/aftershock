// The radio on the counter. It knows a few songs, played on the same oscillators as everything else here.
import { audio, mixer } from './audio.ts';
import { SONGS } from './songs.ts';

/** Times through a song before it goes on to the next. */
const AGAIN = 3;

export class Radio {
  private out: GainNode | null = null;
  private timer = 0;
  private at = 0;
  private step = 0;
  private song = 0;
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
      this.out.connect(small).connect(mixer());
      this.step = 0;
      this.at = context.currentTime + 0.1;
    }
    // After a pause there is no point in catching up.
    if (this.at < context.currentTime) this.at = context.currentTime + 0.05;
    while (this.at < context.currentTime + 0.6) {
      const { pace, bar, chords, tune, bass, strum } = SONGS[this.song];
      const eighth = 30 / pace;
      const n = this.step % tune.length;
      const [root, minor] = chords[Math.floor(n / bar)];
      const beat = n % bar;
      const note = tune[n];
      if (note !== null) this.note(context, 72 + note, eighth * 1.6, 0.24, 'triangle');
      // Up and down between the root and the fifth.
      if (bass.includes(beat)) this.note(context, 36 + root + (bass.indexOf(beat) % 2 ? 7 : 0), eighth * 1.8, 0.42, 'triangle');
      if (strum.includes(beat)) for (const up of [0, minor ? 3 : 4, 7]) this.note(context, 48 + root + up, eighth * 0.6, 0.09, 'sawtooth');
      this.at += eighth;
      if (++this.step < tune.length * AGAIN) continue;
      // A breath, and then something else.
      this.step = 0;
      this.song = (this.song + 1) % SONGS.length;
      this.at += 1.6;
    }
  };
  private note(context: BaseAudioContext, key: number, seconds: number, volume: number, type: OscillatorType) {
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
