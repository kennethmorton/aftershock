import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOVED_STRIDE, type StepMessage } from '../src/sim/protocol.ts';
import { rates } from '../src/view/meter.ts';
import { Playback } from '../src/view/playback.ts';

test('1% low is the slowest hundredth of frames, not the average', () => {
  const frames = [...Array(198).fill(10), 100, 100];
  const { fps, low } = rates(frames);
  assert.equal(low, 10);
  assert.ok(Math.abs(fps - 200 / 2.18) < 0.01);
  assert.deepEqual(rates([]), { fps: 0, low: 0 });
});

const step = (n: number, x: number | null): StepMessage => {
  const buffer = new Float32Array(MOVED_STRIDE * 2);
  if (x !== null) buffer.set([1, x, 0, 0, 0, 0, 0, 1]);
  return { type: 'step', run: 1, step: n, buffer: buffer.buffer, moved: x === null ? 0 : 1, x: n, z: 0, ms: 1, bodies: 2, awake: 1, walkDone: false };
};

test('playback moves items smoothly, never backwards, and finishes at rest', () => {
  let returned = 0;
  const start = new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
  const playback = new Playback(start, { x: 0, z: 0 }, () => returned++);
  let x = 0;
  let biggest = 0;
  let draws = 0;
  // Item 1 slides for 60 steps and stops. The screen runs at 120 Hz.
  for (let frame = 0; frame < 300; frame++) {
    if (frame % 2 === 0) playback.push(step(frame / 2 + 1, frame / 2 < 60 ? (frame / 2 + 1) * 0.1 : null));
    playback.advance(1 / 120, (item, pose) => {
      assert.equal(item, 1);
      assert.ok(pose[0] >= x - 1e-6, `went back from ${x} to ${pose[0]}`);
      biggest = Math.max(biggest, pose[0] - x);
      x = pose[0];
      draws++;
    });
  }
  assert.ok(Math.abs(x - 6) < 1e-5, `stopped at ${x}`);
  assert.ok(biggest < 0.12, `jumped ${biggest}`);
  assert.ok(draws < 140, `still redrawing a resting item: ${draws}`);
  assert.ok(returned > 140);
});
