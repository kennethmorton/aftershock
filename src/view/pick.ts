// Works out what a tap landed on. Plain geometry over the item positions, no scene graph.
import { VARIETIES, extents } from '../sim/items.ts';
import { STRIDE } from '../sim/stock.ts';

export type Vec = [number, number, number];
const EXTENTS = VARIETIES.map(({ kind }) => extents(kind.shape));

/** Distance along a ray to an item, or Infinity. A box round the item stands in for its shape. */
function hitItem(poses: Float32Array, o: number, half: Vec, from: Vec, dir: Vec): number {
  const px = from[0] - poses[o], py = from[1] - poses[o + 1], pz = from[2] - poses[o + 2];
  const x = -poses[o + 3], y = -poses[o + 4], z = -poses[o + 5], w = poses[o + 6];
  // Turn the ray into the item's own frame.
  const turn = (a: number, b: number, c: number): Vec => {
    const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
    return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
  };
  const p = turn(px, py, pz);
  const d = turn(dir[0], dir[1], dir[2]);
  let near = 0;
  let far = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (Math.abs(p[k]) > half[k]) return Infinity;
      continue;
    }
    const a = (-half[k] - p[k]) / d[k];
    const b = (half[k] - p[k]) / d[k];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : Infinity;
}

/** The first item a ray meets within `reach`. */
export function cast(poses: Float32Array, varieties: Uint8Array, from: Vec, dir: Vec, reach: number) {
  let item = -1;
  let distance = reach;
  for (let i = 0; i < varieties.length; i++) {
    const o = i * STRIDE;
    const x = poses[o] - from[0], y = poses[o + 1] - from[1], z = poses[o + 2] - from[2];
    const along = x * dir[0] + y * dir[1] + z * dir[2];
    if (along < -0.1 || along > reach + 0.1 || x * x + y * y + z * z - along * along > 0.01) continue;
    const hit = hitItem(poses, o, EXTENTS[varieties[i]], from, dir);
    if (hit < distance) {
      distance = hit;
      item = i;
    }
  }
  return { item, distance };
}

/**
 * The item a tap meant: the one under it, or else the nearest on screen within `slack`, which is how
 * far off a tap may be as a tangent. Something buried is never picked over what is lying on it.
 *
 * With `wanted`, a piece the player is after beats one they are not, even if the tap was a little off.
 */
export function pick(
  poses: Float32Array, varieties: Uint8Array, from: Vec, dir: Vec, reach: number, slack: number,
  wanted?: (variety: number) => boolean,
): number {
  const direct = cast(poses, varieties, from, dir, reach).item;
  if (direct >= 0 && (!wanted || wanted(varieties[direct]))) return direct;
  const close: { item: number; off: number }[] = [];
  for (let i = 0; i < varieties.length; i++) {
    if (wanted && !wanted(varieties[i])) continue;
    const o = i * STRIDE;
    const x = poses[o] - from[0], y = poses[o + 1] - from[1], z = poses[o + 2] - from[2];
    const along = x * dir[0] + y * dir[1] + z * dir[2];
    if (along <= 0.1 || along > reach) continue;
    const off = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along)) / along;
    if (off < slack) close.push({ item: i, off });
  }
  close.sort((a, b) => a.off - b.off);
  for (const { item } of close.slice(0, 12)) {
    const o = item * STRIDE;
    const to: Vec = [poses[o] - from[0], poses[o + 1] - from[1], poses[o + 2] - from[2]];
    const length = Math.hypot(...to);
    const seen = cast(poses, varieties, from, [to[0] / length, to[1] / length, to[2] / length], reach).item;
    if (seen >= 0 && (!wanted || wanted(varieties[seen]))) return seen;
  }
  return direct;
}
