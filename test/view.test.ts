import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOVED_STRIDE, type StepMessage } from '../src/sim/protocol.ts';
import { VIEW } from '../src/config.ts';
import { rates } from '../src/view/meter.ts';
import { Playback } from '../src/view/playback.ts';
import { Sharpness } from '../src/view/sharpness.ts';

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

/** Runs a screen for some minutes. `fps` is told how sharp the picture is. Returns the lowest ratio seen, and how many ticks were below the best. */
const watch = (s: Sharpness, minutes: number, fps: (ratio: number) => number) => {
  let least = s.ratio;
  let blurry = 0;
  const best = s.ratio;
  for (let n = 0; n < minutes * 150; n++) {
    s.tick(fps(s.ratio));
    least = Math.min(least, s.ratio);
    if (s.ratio < best) blurry++;
  }
  return { least, blurry };
};

test('the picture is as sharp as the screen, within reason', () => {
  const s = new Sharpness();
  s.fit(390, 844, 3);
  assert.equal(s.ratio, 3);
  // A phone unfolded has more pixels than there is any use for, but only just.
  s.fit(890, 626, 3);
  assert.ok(s.ratio > 2.8 && s.ratio ** 2 * 890 * 626 <= VIEW.maxPixels * 1.001, String(s.ratio));
  s.fit(1280, 720, 1);
  assert.equal(s.ratio, 1);
  s.fit(3840, 2160, 1);
  assert.equal(s.ratio, 1);
});

test('a phone that is only slow because it is saving power stays sharp', () => {
  const s = new Sharpness();
  s.fit(390, 844, 3);
  const { blurry } = watch(s, 10, () => 30);
  assert.equal(s.ratio, 3);
  assert.ok(blurry < 40, `blurry for ${blurry} ticks of 1500`);
});

test('a phone that cannot draw that much draws less, and gets it back when it can', () => {
  const s = new Sharpness();
  s.fit(390, 844, 3);
  watch(s, 5, (ratio) => Math.min(60, 300 / ratio ** 2));
  assert.ok(s.ratio < 2.6 && s.ratio > 1.7, String(s.ratio));
  watch(s, 60, () => 60);
  assert.equal(s.ratio, 3);
  // Never below what it takes to read a wrapper.
  assert.ok(watch(s, 5, (ratio) => 40 / ratio ** 2).least >= VIEW.minPixelRatio);
});
