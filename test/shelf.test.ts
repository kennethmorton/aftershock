import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BARS, BARS_ROOM, PLAYER, SHELF } from '../src/config.ts';
import { Hands } from '../src/sim/hands.ts';
import { VARIETIES, extents, varietiesFor } from '../src/sim/items.ts';
import { PER_SLOT, SLOTS, slotAt, spot } from '../src/sim/shelf.ts';
import { STRIDE } from '../src/sim/stock.ts';
import { StoreWorld, initPhysics } from '../src/sim/world.ts';

await initPhysics();
const varieties = varietiesFor(BARS.count, 'bars');
const baked = new Float32Array(new Uint8Array(readFileSync(new URL('../public/bake/bars-150.bin', import.meta.url))).buffer);
const { halfX, halfZ, fixtures } = BARS_ROOM;

function setup() {
  const world = new StoreWorld(varieties, baked, { asleep: true, dormant: false, room: BARS_ROOM });
  const hands = new Hands(world, varieties);
  const run = (steps: number) => {
    for (let i = 0; i < steps; i++) {
      hands.step();
      world.step();
    }
  };
  return { world, hands, run };
}
/** Every loose bar is in the room, off the furniture, and somewhere a player can get at. */
function reachable(world: StoreWorld, skip: (i: number) => boolean = () => false) {
  for (let i = 0; i < world.count; i++) {
    if (skip(i)) continue;
    const [x, y, z] = world.transforms.subarray(i * STRIDE, i * STRIDE + 3);
    assert.ok(Math.abs(x) < halfX && Math.abs(z) < halfZ && y > 0 && y < 1.1, `bar ${i} at ${x} ${y} ${z}`);
    for (const f of fixtures) {
      assert.ok(Math.abs(x - f.x) > f.halfX || Math.abs(z - f.z) > f.halfZ || y >= f.height, `bar ${i} is inside the furniture`);
    }
  }
}

test('there are exactly enough bars to fill every slot', () => {
  assert.equal(SLOTS * PER_SLOT, BARS.count);
  for (const v of SHELF.varieties) assert.equal(varieties.filter((x) => x === v).length, PER_SLOT);
});

test('the bake is asleep, on the floor, and reachable', () => {
  const { world, run } = setup();
  run(30);
  assert.equal(world.stats.awake, 0);
  reachable(world);
  world.free();
});

test('no two places on the shelf overlap, and all are in front of the wall', () => {
  const [x, y, z] = extents(VARIETIES[SHELF.varieties[0]].kind.shape);
  const size = [x * 2, z * 2, y * 2]; // Stood up to face out.
  const all = Array.from({ length: SLOTS * PER_SLOT }, (_, i) => ({ slot: Math.floor(i / PER_SLOT), at: spot(Math.floor(i / PER_SLOT), i % PER_SLOT) }));
  for (const [n, a] of all.entries()) {
    assert.equal(slotAt(a.at[0], a.at[1]), a.slot);
    assert.ok(a.at[2] - y > SHELF.front - SHELF.depth && a.at[2] + y < SHELF.front && a.at[1] - z >= SHELF.board - 1e-6);
    for (const b of all.slice(n + 1)) {
      assert.ok(size.some((s, k) => Math.abs(a.at[k] - b.at[k]) >= s - 1e-6), `${a.at} and ${b.at}`);
    }
  }
});

test('the wrong slot takes nothing', () => {
  const { world, hands, run } = setup();
  hands.grab(0);
  run(20);
  const right = SHELF.varieties.indexOf(varieties[0]);
  assert.equal(hands.shelve(0, (right + 1) % SLOTS, [0, 1, -2]), false);
  assert.deepEqual(hands.basket, [0]);
  assert.equal(hands.shelve(0, right, [0, 1, -2]), true);
  assert.equal(hands.shelve(0, right, [0, 1, -2]), false, 'placed twice');
  run(20);
  assert.deepEqual(hands.placed, [{ slot: right, count: 1 }]);
  world.free();
});

test('nobody walks through the furniture, and nothing gets shoved into it', () => {
  const { world, run } = setup();
  const { player, wish } = world;
  // Shoulder everything, everywhere, for a minute and a half.
  let turn = 1;
  for (let leg = 0; leg < 90; leg++) {
    turn = (turn * 48271) % 2147483647;
    const angle = (turn / 2147483647) * Math.PI * 2;
    wish.x = Math.cos(angle);
    wish.z = Math.sin(angle);
    for (let i = 0; i < 60; i++) {
      run(1);
      for (const f of fixtures) {
        const d = Math.hypot(Math.max(0, Math.abs(player.x - f.x) - f.halfX), Math.max(0, Math.abs(player.z - f.z) - f.halfZ));
        assert.ok(d > PLAYER.radius - 0.001, `walked into it at ${player.x} ${player.z}`);
      }
    }
  }
  wish.x = wish.z = 0;
  for (let i = 0; i < 900 && world.stats.awake; i++) run(1);
  assert.equal(world.stats.awake, 0, 'never settled');
  reachable(world);
  world.free();
});

test('the whole room can be tidied, five at a time', () => {
  const { world, hands, run } = setup();
  const shelved = new Set<number>();
  while (shelved.size < world.count) {
    for (let i = 0; hands.room > 0 && i < world.count; i++) if (!shelved.has(i)) hands.grab(i);
    run(20);
    assert.equal(hands.basket.length, 5);
    for (const item of [...hands.basket]) {
      assert.ok(hands.shelve(item, SHELF.varieties.indexOf(varieties[item]), [0, 1, -2]));
      shelved.add(item);
    }
    run(20);
  }
  assert.equal(hands.placed.length, BARS.count);
  assert.equal(hands.placed.filter((p) => p.count === PER_SLOT).length, SLOTS);
  world.free();
});
