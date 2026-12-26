import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COUNTS, LAYOUTS, ROOM } from '../src/config.ts';
import { KINDS, VARIETIES, varietiesFor } from '../src/sim/items.ts';
import { STRIDE, bakeName, heapCentres } from '../src/sim/stock.ts';
import { StoreWorld, initPhysics } from '../src/sim/world.ts';

const baked = (count: number, layout: (typeof LAYOUTS)[number]) =>
  new Float32Array(new Uint8Array(readFileSync(new URL(`../public/bake/${bakeName(count, layout)}`, import.meta.url))).buffer);

test('every load is the full mix', () => {
  for (const count of COUNTS) {
    const varieties = varietiesFor(count);
    assert.equal(varieties.length, count);
    assert.equal(new Set(varieties).size, VARIETIES.filter((v) => v.kind.weight).length);
    const total = KINDS.reduce((sum, k) => sum + k.weight, 0);
    for (const kind of KINDS) {
      const n = varieties.filter((v) => VARIETIES[v].kind === kind).length;
      assert.ok(Math.abs(n - (count * kind.weight) / total) <= 1, `${kind.id}: ${n}`);
    }
  }
});

test('heaps fit in the room', () => {
  for (const [x, z] of heapCentres(80)) assert.ok(Math.abs(x) < ROOM.halfX - 0.5 && Math.abs(z) < ROOM.halfZ - 0.5);
});

test('every bake is there, the right size, and inside the walls', () => {
  for (const layout of LAYOUTS) {
    for (const count of COUNTS) {
      const t = baked(count, layout);
      assert.equal(t.length, count * STRIDE);
      for (let o = 0; o < t.length; o += STRIDE) {
        assert.ok(Math.abs(t[o]) < ROOM.halfX && t[o + 1] > 0 && t[o + 1] < 1 && Math.abs(t[o + 2]) < ROOM.halfZ);
      }
    }
  }
});

test('a baked store loads asleep and stays asleep', async () => {
  await initPhysics();
  for (const dormant of [false, true]) {
    const world = new StoreWorld(varietiesFor(1000), baked(1000, 'heaps'), { asleep: true, dormant });
    world.step();
    let moved = 0;
    for (let i = 0; i < 60; i++) {
      world.step();
      moved += world.stats.awake;
    }
    assert.equal(moved, 0);
    world.free();
  }
});

test('walking through it moves things, keeps them in the room, and it all goes quiet again', async () => {
  await initPhysics();
  for (const dormant of [false, true]) {
    const start = baked(1000, 'heaps');
    const world = new StoreWorld(varietiesFor(1000), start, { asleep: true, dormant });
    world.startWalk();
    let most = 0;
    while (!world.walkDone) {
      world.step();
      most = Math.max(most, world.stats.awake);
    }
    assert.ok(most > 50, `only ${most} awake`);
    for (let i = 0; i < 600 && world.stats.awake; i++) world.step();
    assert.equal(world.stats.awake, 0);
    let shifted = 0;
    for (let o = 0; o < world.transforms.length; o += STRIDE) {
      const [x, y, z] = world.transforms.subarray(o, o + 3);
      assert.ok(y >= 0 && y < 1 && Math.abs(x) <= ROOM.halfX && Math.abs(z) <= ROOM.halfZ, `${x} ${y} ${z}`);
      if (Math.hypot(x - start[o], z - start[o + 2]) > 0.1) shifted++;
    }
    assert.ok(shifted > 100, `only ${shifted} shifted`);
    world.free();
  }
});

test('dormant zones take most of the store out of physics', async () => {
  await initPhysics();
  const world = new StoreWorld(varietiesFor(8000), baked(8000, 'heaps'), { asleep: true, dormant: true });
  for (let i = 0; i < 30; i++) world.step();
  assert.ok(world.stats.bodies > 100 && world.stats.bodies < 2000, String(world.stats.bodies));
  world.dormant = false;
  for (let i = 0; i < 30; i++) world.step();
  assert.equal(world.stats.bodies, 8000);
  world.free();
});
