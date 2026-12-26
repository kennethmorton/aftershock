import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VARIETIES } from '../src/sim/items.ts';
import { STRIDE } from '../src/sim/stock.ts';
import { cast, pick, type Vec } from '../src/view/pick.ts';

const bar = VARIETIES.findIndex((v) => v.kind.id === 'bar');
const sphere = VARIETIES.findIndex((v) => v.kind.id === 'sphere');
/** Items at places, unturned. */
const lay = (...at: Vec[]) => {
  const poses = new Float32Array(at.length * STRIDE);
  at.forEach((p, i) => poses.set([...p, 0, 0, 0, 1], i * STRIDE));
  return poses;
};
const eye: Vec = [0, 1.6, 0];
const down: Vec = [0, -1, 0];

test('a tap takes the top item, not the one under it', () => {
  assert.equal(pick(lay([0, 0.02, 0], [0, 0.08, 0]), Uint8Array.of(bar, bar), eye, down, 3, 0.05), 1);
});

test('a near miss still counts, a wide one does not', () => {
  const poses = lay([0.06, 0.02, 0]);
  const one = Uint8Array.of(sphere);
  assert.equal(cast(poses, one, eye, down, 3).item, -1);
  assert.equal(pick(poses, one, eye, down, 3, 0.05), 0);
  assert.equal(pick(poses, one, eye, down, 3, 0.02), -1);
});

test('nothing past arm\'s length', () => {
  assert.equal(pick(lay([0, 0.02, 0]), Uint8Array.of(bar), eye, down, 1, 0.05), -1);
});

test('a turned item is hit where it really is', () => {
  // On its end a bar is narrow from above. Lying down it is long.
  const { shape } = VARIETIES[bar].kind;
  assert.ok(shape.kind === 'box');
  const long = Math.max(shape.x, shape.z);
  const poses = lay([0, 0.2, 0]);
  const along: Vec = shape.x > shape.z ? [long * 0.9, 1.6, 0] : [0, 1.6, long * 0.9];
  assert.equal(cast(poses, Uint8Array.of(bar), along, down, 3).item, 0);
  const s = Math.SQRT1_2;
  poses.set(shape.x > shape.z ? [0, 0, s, s] : [s, 0, 0, s], 3);
  assert.equal(cast(poses, Uint8Array.of(bar), along, down, 3).item, -1);
});

test('one buried under something else is not there to be had', () => {
  assert.equal(pick(lay([0, 0.08, 0], [0, 0.02, 0]), Uint8Array.of(bar, sphere), eye, down, 3, 0.05), 0);
});

test('nothing is picked through a wall, dead on or nearly', () => {
  const wall = { x: 0, z: -1, halfX: 2, halfZ: 0.07, height: 3 };
  const poses = lay([0, 0.02, -2]);
  const to: Vec = [0, -1.58, -2];
  const length = Math.hypot(...to);
  for (const off of [0, 0.03]) {
    const dir: Vec = [off, to[1] / length, to[2] / length];
    assert.equal(pick(poses, Uint8Array.of(bar), eye, dir, 4, 0.1), 0);
    assert.equal(pick(poses, Uint8Array.of(bar), eye, dir, 4, 0.1, [wall]), -1);
  }
});
