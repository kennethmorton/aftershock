import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECTIONS, SHELF, TILT } from '../src/config.ts';
import { STRIDE } from '../src/sim/stock.ts';
import { AutoTilt, between, sortingPose } from '../src/view/camera.ts';

/** Where a point lands on the screen, from -1 to 1, for a camera with no yaw. */
function project(pose: ReturnType<typeof sortingPose>, aspect: number, x: number, y: number, z: number) {
  const c = Math.cos(-pose.pitch);
  const s = Math.sin(-pose.pitch);
  const [dx, dy, dz] = [x - pose.x, y - pose.y, z - pose.z];
  const depth = -(dz * c + dy * s);
  const up = dy * c - dz * s;
  const tan = Math.tan((pose.fov * Math.PI) / 360);
  return [dx / (depth * tan * aspect), up / (depth * tan)];
}

test('the whole shelf fits between the buttons and the basket, on any screen', () => {
  const half = SHELF.width / 2;
  const section = SECTIONS[0];
  for (const [w, h] of [[844, 390], [750, 342], [667, 320], [390, 664], [1280, 720], [2560, 1080]]) {
    const top = 10 / h;
    const bottom = 100 / h;
    const side = w > h ? 152 / w : 0;
    const pose = sortingPose(section, w / h, top, bottom, side);
    for (const x of [-half, half]) {
      for (const y of [SHELF.boards[1] - 0.09, SHELF.boards[0] + 0.3]) {
        const [sx, sy] = project(pose, w / h, section.x + x, y, section.z);
        assert.ok(Math.abs(sx) <= 1 - 2 * side + 0.02, `${w}x${h}: ${sx} across`);
        assert.ok(sy < 1 - 2 * top + 0.04 && sy > -1 + 2 * bottom - 0.04, `${w}x${h}: ${sy} up`);
      }
    }
  }
});

test('the swing turns the short way round', () => {
  const pose = { x: 0, y: 0, z: 0, yaw: 3, pitch: 0, fov: 70 };
  assert.ok(Math.abs(between(pose, { ...pose, yaw: -3 }, 0.5).yaw - Math.PI) < 1e-9);
});

test('looks down at a heap, levels out after it, and gives way to a thumb', () => {
  const heap = new Float32Array(10 * STRIDE);
  for (let i = 0; i < 10; i++) heap.set([0.05 * i - 0.25, 0.03, -3, 0, 0, 0, 1], i * STRIDE);
  const tilt = new AutoTilt();
  let pitch = TILT.level;
  const stay = (z: number, walking: boolean, dragged = 0) => {
    for (let i = 0; i < 90; i++) {
      pitch = tilt.update(1 / 60, { x: 0, z }, 0, pitch, heap, walking, dragged);
      if (dragged) pitch += dragged;
    }
  };
  stay(0, true);
  assert.ok(Math.abs(pitch - TILT.level) < 0.02, `${pitch} with nothing near`);
  stay(-2, true);
  assert.ok(pitch < TILT.least, `${pitch} at the heap`);
  // Standing still, whatever happens to the heap, the view does not budge.
  const held = pitch;
  heap[1] = -100;
  stay(-2, false);
  assert.ok(Math.abs(pitch - held) < 0.02);
  // Dragged up by hand. It stays where it was put until this heap is behind.
  stay(-2, true, 0.004);
  const put = pitch;
  stay(-2, true);
  assert.equal(pitch, put);
  stay(-6, true);
  assert.ok(Math.abs(pitch - TILT.level) < 0.02, `${pitch} after walking on`);
});
