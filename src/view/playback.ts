// Turns 60 Hz physics steps into smooth motion at whatever rate the screen runs. Holds the last two
// known places of every moving item and blends between them, a step and a half behind the worker.
import { PHYSICS, VIEW } from '../config.ts';
import { MOVED_STRIDE, type StepMessage } from '../sim/protocol.ts';
import { STRIDE } from '../sim/stock.ts';

export class Playback {
  private from: Float32Array;
  private to: Float32Array;
  /** The step each item last moved in. */
  private movedAt: Int32Array;
  private queue: StepMessage[] = [];
  /** Items to redraw this frame. An item that stops is drawn once more, at rest, then dropped. */
  private dirty: Uint16Array;
  private isDirty: Uint8Array;
  private dirtyCount = 0;
  private current = 0;
  private clock = 0;
  private latest = 0;
  private playerFrom: { x: number; z: number };
  private playerTo: { x: number; z: number };
  readonly player: { x: number; z: number };
  private recycle: (buffer: ArrayBuffer) => void;

  constructor(transforms: Float32Array, player: { x: number; z: number }, recycle: (buffer: ArrayBuffer) => void) {
    const count = transforms.length / STRIDE;
    this.from = transforms.slice();
    this.to = transforms.slice();
    this.movedAt = new Int32Array(count).fill(-1);
    this.dirty = new Uint16Array(count);
    this.isDirty = new Uint8Array(count);
    this.playerFrom = { ...player };
    this.playerTo = { ...player };
    this.player = { ...player };
    this.recycle = recycle;
  }

  /** Where everything is, as of the step on screen. */
  get poses() {
    return this.to;
  }

  push(message: StepMessage) {
    this.queue.push(message);
    this.latest = message.step;
  }

  /** Moves time on by `dt` seconds and hands every item that needs redrawing to `draw`. */
  advance(dt: number, draw: (item: number, pose: Float32Array) => void) {
    const target = this.latest - VIEW.delaySteps;
    this.clock += dt * PHYSICS.hz;
    const off = target - this.clock;
    // Far out (a stall, a hidden tab): jump. Otherwise lean gently, so worker jitter never shows.
    this.clock = Math.abs(off) > 12 ? target : this.clock + off * Math.min(1, dt * 4);
    this.clock = Math.min(this.latest, Math.max(this.current - 1, this.clock));

    let used = 0;
    while (used < this.queue.length && this.current < this.clock) this.apply(this.queue[used++]);
    if (used) this.queue.splice(0, used);

    const blend = Math.min(1, Math.max(0, this.clock - (this.current - 1)));
    let keep = 0;
    for (let k = 0; k < this.dirtyCount; k++) {
      const i = this.dirty[k];
      const moving = this.movedAt[i] === this.current;
      this.pose(i, moving ? blend : 1);
      draw(i, POSE);
      if (moving) this.dirty[keep++] = i;
      else this.isDirty[i] = 0;
    }
    this.dirtyCount = keep;
    this.player.x = this.playerFrom.x + (this.playerTo.x - this.playerFrom.x) * blend;
    this.player.z = this.playerFrom.z + (this.playerTo.z - this.playerFrom.z) * blend;
  }

  private apply(message: StepMessage) {
    const { from, to } = this;
    const data = new Float32Array(message.buffer, 0, message.moved * MOVED_STRIDE);
    for (let o = 0; o < data.length; o += MOVED_STRIDE) {
      const i = data[o];
      const t = i * STRIDE;
      for (let j = 0; j < STRIDE; j++) {
        from[t + j] = to[t + j];
        to[t + j] = data[o + 1 + j];
      }
      this.movedAt[i] = message.step;
      if (!this.isDirty[i]) {
        this.isDirty[i] = 1;
        this.dirty[this.dirtyCount++] = i;
      }
    }
    this.current = message.step;
    this.playerFrom.x = this.playerTo.x;
    this.playerFrom.z = this.playerTo.z;
    this.playerTo.x = message.x;
    this.playerTo.z = message.z;
    this.recycle(message.buffer);
  }

  private pose(i: number, blend: number) {
    const { from, to } = this;
    const t = i * STRIDE;
    for (let j = 0; j < 3; j++) POSE[j] = from[t + j] + (to[t + j] - from[t + j]) * blend;
    // Straight-line rotation blend, the short way round. At 60 steps a second nobody can tell.
    const dot = from[t + 3] * to[t + 3] + from[t + 4] * to[t + 4] + from[t + 5] * to[t + 5] + from[t + 6] * to[t + 6];
    const sign = dot < 0 ? -1 : 1;
    let length = 0;
    for (let j = 3; j < 7; j++) {
      POSE[j] = from[t + j] * (1 - blend) + to[t + j] * sign * blend;
      length += POSE[j] * POSE[j];
    }
    length = Math.sqrt(length) || 1;
    for (let j = 3; j < 7; j++) POSE[j] /= length;
  }
}

const POSE = new Float32Array(STRIDE);
