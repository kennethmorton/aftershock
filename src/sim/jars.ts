// The jar counter: where the ten jars and the bowl stand, and where every jawbreaker in them goes.
// No DOM and no physics in here.
import { JARS } from '../config.ts';
import { rng } from './items.ts';

type Vec = [number, number, number];

/** The middle of the bottom of each jar. A row of five along the front and another on a step behind. The counter faces north. */
export const jarAt = (jar: number): Vec => {
  const back = jar >= 5;
  return [JARS.x - 0.25 + (jar % 5) * JARS.pitch, JARS.counter + (back ? JARS.step : 0), JARS.z + (back ? 0.145 : -0.15)];
};
export const BOWL: Vec = [JARS.x - 0.82, JARS.counter, JARS.z - 0.1];

/** Seven circles in, twelve round them: a layer of nineteen, all just touching. */
const LAYER: [number, number][] = [[0, 0]];
for (const [ring, many] of [[1, 6], [2, 12]]) {
  for (let n = 0; n < many; n++) LAYER.push([ring * 0.0365, (n / many) * Math.PI * 2]);
}

/** Where the nth one in a jar goes. The first jar's go in the bowl until that has been filled once. */
export function inJar(jar: number, n: number, bowl = false): Vec {
  if (bowl) {
    const r = 0.0235 * Math.sqrt(n + 0.2);
    return [BOWL[0] + r * Math.cos(n * 2.39996), BOWL[1] + 0.03 + r * r * 2.6, BOWL[2] + r * Math.sin(n * 2.39996)];
  }
  const [x, y, z] = jarAt(jar);
  const layer = Math.floor(n / LAYER.length);
  const [r, a] = LAYER[n % LAYER.length];
  const turn = a + layer * 0.55 + jar;
  return [x + r * Math.cos(turn), y + 0.026 + layer * 0.0355, z + r * Math.sin(turn)];
}

/** A turn of its own for each, so that the pictures on them face every way. A quaternion. */
export function anyhow(item: number): [number, number, number, number] {
  const random = rng(item + 1);
  const [x, y, z, w] = [random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5];
  const length = Math.hypot(x, y, z, w) || 1;
  return [x / length, y / length, z / length, w / length];
}

/** The jar that a ray meets first, or -1. The bowl is 10. Thumbs are fat, so near enough will do. */
export function jarUnder(from: ArrayLike<number>, dir: ArrayLike<number>): { jar: number; far: number } {
  let best = { jar: -1, far: Infinity };
  let least = Infinity;
  for (let jar = 0; jar <= JARS.count; jar++) {
    const [x, y, z] = jar === JARS.count ? BOWL : jarAt(jar);
    const to = [x - from[0], y + (jar === JARS.count ? 0.05 : JARS.height / 2) - from[1], z - from[2]];
    const far = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
    if (far <= 0) continue;
    // Taller than wide.
    const off = Math.hypot(to[0] - dir[0] * far, (to[1] - dir[1] * far) * 0.75, to[2] - dir[2] * far);
    if (off < 0.16 && off < least) {
      least = off;
      best = { jar, far };
    }
  }
  return best;
}
