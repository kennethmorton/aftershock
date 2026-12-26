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

test('a piece the player is after beats the one next to it', () => {
  const poses = lay([0, 0.02, 0], [0.06, 0.02, 0], [0.3, 0.02, 0]);
  const wanted = (v: number) => v === sphere;
  assert.equal(pick(poses, Uint8Array.of(bar, sphere, sphere), eye, down, 3, 0.05, wanted), 1);
  // With none about, the tap means what it hit.
  assert.equal(pick(poses, Uint8Array.of(bar, bar, sphere), eye, down, 3, 0.05, wanted), 0);
  // One buried under something else is not there to be had.
  const buried = lay([0, 0.08, 0], [0, 0.02, 0]);
  assert.equal(pick(buried, Uint8Array.of(bar, sphere), eye, down, 3, 0.05, wanted), 0);
});
