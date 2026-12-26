// How many pixels to draw. As many as the screen has, up to a limit, and fewer only if that really helps.
import { VIEW } from '../config.ts';

const STEP = 0.85;
/** For when it is not even close. */
const LEAP = 0.7;

/** Told the frame rate a few times a second. Everything is counted in those ticks. */
export class Sharpness {
  /** Pixels drawn per CSS pixel. */
  ratio = 1;
  private best = 1;
  /** Drawing less has just been tried: what it was before, how fast that went, and how long ago. */
  private trial: { ratio: number; fps: number; ticks: number } | null = null;
  private slow = 0;
  private good = 0;
  /** Ticks before trying to go lower again, and before trying to go higher. They double each time it was no use. */
  private lowerIn = 0;
  private higherIn = 0;
  private lowerWait = 150;
  private higherWait = 150;

  /** The size of the picture in CSS pixels, and the pixels that the screen puts in each. Starts again from the best. */
  fit(width: number, height: number, device: number) {
    const room = Math.sqrt(VIEW.maxPixels / Math.max(1, width * height));
    const best = Math.min(device, VIEW.maxPixelRatio, Math.max(VIEW.minPixelRatio, room));
    // A toolbar sliding away should not undo what has been found out. A phone being unfolded should.
    const known = Math.abs(best - this.best) < 0.15 * this.best ? this.ratio / this.best : 1;
    this.best = best;
    this.ratio = Math.min(best, Math.max(Math.min(best, VIEW.minPixelRatio), best * known));
    if (known === 1) this.reset();
  }
  /** Back to the best there is. */
  reset() {
    this.ratio = this.best;
    this.trial = null;
    this.slow = this.good = this.lowerIn = this.higherIn = 0;
    this.lowerWait = this.higherWait = 150;
  }

  /** Returns whether the ratio has changed. */
  tick(fps: number): boolean {
    this.lowerIn--;
    this.higherIn--;
    const { trial } = this;
    if (trial) {
      // Give it time for a second of new frames.
      if (++trial.ticks < 5) return false;
      this.trial = null;
      if (fps >= trial.fps * 1.1) {
        this.higherIn = this.higherWait;
        this.higherWait *= 2;
        return false;
      }
      // Something else is the matter, such as a phone in low power mode, so there is no point in being blurry too.
      this.ratio = trial.ratio;
      this.lowerIn = this.lowerWait;
      this.lowerWait *= 2;
      return true;
    }
    if (fps < VIEW.dropBelowFps) {
      this.good = 0;
      const least = Math.min(this.best, VIEW.minPixelRatio);
      if (++this.slow < 5 || this.lowerIn > 0 || this.ratio <= least) return false;
      this.slow = 0;
      this.trial = { ratio: this.ratio, fps, ticks: 0 };
      this.ratio = Math.max(least, this.ratio * (fps < 35 ? LEAP : STEP));
      return true;
    }
    this.slow = 0;
    if (++this.good < 25 || this.higherIn > 0 || this.ratio >= this.best) return false;
    this.good = 0;
    this.ratio = Math.min(this.best, this.ratio / STEP);
    return true;
  }
}
