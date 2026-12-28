// What the furniture gets in the way of. The candy does not know about walls, so anything that reaches
// for it has to ask here first.
import type { Fixture } from '../config.ts';

/**
 * How far along a ray the first piece of furniture is, or Infinity. Not a lollipop: it takes up a good half metre
 * of floor, but what can be seen of it is a stick, and nobody expects a stick to stop a magnet.
 */
export function furnitureAt(fixtures: Fixture[], from: ArrayLike<number>, dir: ArrayLike<number>): number {
  let first = Infinity;
  for (const f of fixtures) {
    if (f.look === 'lollipop') continue;
    let near = 0;
    let far = Infinity;
    const low = [f.x - f.halfX, 0, f.z - f.halfZ];
    const high = [f.x + f.halfX, f.height, f.z + f.halfZ];
    for (let k = 0; k < 3 && near <= far; k++) {
      if (Math.abs(dir[k]) < 1e-9) {
        if (from[k] < low[k] || from[k] > high[k]) far = -1;
        continue;
      }
      const a = (low[k] - from[k]) / dir[k];
      const b = (high[k] - from[k]) / dir[k];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near <= far) first = Math.min(first, near);
  }
  return first;
}

/** Whether nothing stands between two places. */
export function sees(fixtures: Fixture[], from: [number, number, number], to: [number, number, number]): boolean {
  // The ray is as long as the gap, so 1 is all the way there.
  return furnitureAt(fixtures, from, [to[0] - from[0], to[1] - from[1], to[2] - from[2]]) >= 1;
}

export const insideAny = (fixtures: Fixture[], x: number, z: number, margin: number) =>
  fixtures.some((f) => Math.abs(x - f.x) < f.halfX + margin && Math.abs(z - f.z) < f.halfZ + margin);
