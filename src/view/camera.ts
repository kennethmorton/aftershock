// Where the camera goes when it is not simply on the player's shoulders: the sorting view, the swing
// in and out of it, and the look down at a heap. Numbers in, numbers out.
import { PLAYER, SHELF, TILT, VIEW, type Fixture, type Shelf } from '../config.ts';
import { toWorld, widthOf } from '../sim/shelf.ts';
import { sees } from '../sim/sight.ts';
import { STRIDE } from '../sim/stock.ts';

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  fov: number;
  /** Nothing nearer than this is drawn. */
  near: number;
}
const EYE_NEAR = 0.05;

export const eyePose = (player: { x: number; z: number }, yaw: number, pitch: number): Pose =>
  ({ x: player.x, y: PLAYER.eye, z: player.z, yaw, pitch, fov: VIEW.fov, near: EYE_NEAR });

/**
 * Square on to the shelf, as close as fits every slot into the screen. `top` and `bottom` are the
 * shares of the screen's height that the buttons and the basket cover, and `side` the share of its
 * width that is kept clear on each side.
 */
export function sortingPose(shelf: Shelf, aspect: number, top: number, bottom: number, side = 0): Pose {
  const fov = aspect > 1 ? 40 : 60;
  const tan = Math.tan((fov * Math.PI) / 360);
  const pitch = -0.14;
  const low = SHELF.boards[1] - 0.11;
  const high = SHELF.boards[0] + 0.32;
  const width = widthOf(shelf) + 0.06;
  const back = Math.max(width / (2 * tan * aspect * (1 - 2 * side)), (high - low) / (2 * tan * (1 - top - bottom)));
  // Slides the view down so the shelf sits in the part of the screen that is not covered.
  const middle = (low + high) / 2 - (bottom - top) * back * tan;
  const [x, y, z] = toWorld(shelf, [0, middle - back * Math.sin(pitch), back * Math.cos(pitch)]);
  // The camera may well be standing inside the shelf across the aisle, so it does not draw what is close.
  return { x, y, z, yaw: shelf.yaw, pitch, fov, near: Math.max(EYE_NEAR, back - 0.55) };
}

/** Looking up at Gary from the disco floor. `shake` is in metres. */
export function garyPose(bear: Fixture, aspect: number, now: number, shake: number): Pose {
  const wobble = (speed: number) => Math.sin(now / speed) * Math.sin(now / (speed * 2.7) + speed) * shake;
  return {
    x: bear.x + 0.25 + wobble(19), y: 1.5 + wobble(23), z: bear.z + (aspect > 1 ? 2.9 : 3.8), yaw: 0.08 + wobble(29) * 0.4, pitch: 0.04 + wobble(17) * 0.4, fov: 50, near: 0.1,
  };
}

/** Part way from one pose to another, turning the short way round. */
export function between(a: Pose, b: Pose, t: number): Pose {
  const mix = (p: number, q: number) => p + (q - p) * t;
  const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return {
    x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), yaw: a.yaw + turn * t, pitch: mix(a.pitch, b.pitch), fov: mix(a.fov, b.fov), near: mix(a.near, b.near),
  };
}

/** Looks down by itself at a heap the player walks up to, and levels out once they have walked on. */
export class AutoTilt {
  near = false;
  private aim: number | null = null;
  private yielded = false;

  /** Starts over, as if nothing had been looked at yet. */
  reset() {
    this.near = this.yielded = false;
    this.aim = null;
  }

  /** `dragged` is how far the player has turned the view up or down by hand since the last call. */
  update(
    dt: number, player: { x: number; z: number }, yaw: number, pitch: number,
    poses: Float32Array, walking: boolean, dragged: number, fixtures: Fixture[] = [],
  ): number {
    this.drag = Math.max(0, this.drag + dragged - dt * 0.02);
    if (this.drag > TILT.takeOver) this.yielded = true;
    if (walking) this.look(player, yaw, poses, fixtures);
    if (this.yielded || this.aim === null) return pitch;
    return pitch + (this.aim - pitch) * Math.min(1, dt * TILT.rate);
  }
  private drag = 0;

  /** Only while walking, so the view holds still for somebody picking a heap apart. */
  private look(player: { x: number; z: number }, yaw: number, poses: Float32Array, fixtures: Fixture[]) {
    const cx = player.x - Math.sin(yaw) * TILT.ahead;
    const cz = player.z - Math.cos(yaw) * TILT.ahead;
    let count = 0;
    let sum = 0;
    for (let o = 0; o < poses.length; o += STRIDE) {
      // Not the ones in the basket, or up on a shelf.
      if (poses[o + 1] < 0 || poses[o + 1] > 0.6 || Math.hypot(poses[o] - cx, poses[o + 2] - cz) > TILT.radius) continue;
      if (!sees(fixtures, [player.x, PLAYER.eye, player.z], [poses[o], poses[o + 1], poses[o + 2]])) continue;
      count++;
      sum += Math.hypot(poses[o] - player.x, poses[o + 2] - player.z);
    }
    const near = count >= (this.near ? TILT.leave : TILT.enter);
    if (near !== this.near) {
      // A new heap, or the end of this one. Either way the thumb's say in it is over.
      this.near = near;
      this.yielded = false;
      this.drag = 0;
    }
    this.aim = near
      ? Math.min(TILT.least, Math.max(TILT.most, -Math.atan2(PLAYER.eye, sum / count) * 0.9))
      : TILT.level;
  }
}
