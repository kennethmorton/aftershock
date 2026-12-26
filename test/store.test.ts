import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BUDGET, PLAYER, SECTIONS, SHELF, STORE } from '../src/config.ts';
import { HELD, Hands, Nearby, SHELVED } from '../src/sim/hands.ts';
import { STORE_COUNT, sectionOf, stockOf, varietiesFor } from '../src/sim/items.ts';
import { facing, rowOf, slotAt, slotsOf, spot, standing, toLocal } from '../src/sim/shelf.ts';
import { STRIDE, bakeName } from '../src/sim/stock.ts';
import { StoreWorld, initPhysics } from '../src/sim/world.ts';

await initPhysics();
const varieties = varietiesFor(STORE_COUNT, 'store');
const baked = new Float32Array(new Uint8Array(readFileSync(new URL(`../public/bake/${bakeName(STORE_COUNT, 'store')}`, import.meta.url))).buffer);
const { halfX, halfZ, fixtures } = STORE;

function setup(options: { dormant?: boolean; where?: Uint8Array } = {}) {
  const { where, dormant = true } = options;
  const world = new StoreWorld(varieties, baked, {
    asleep: !where, dormant: dormant && !where, room: STORE, away: where && ((i) => where[i] !== 0),
  });
  const hands = new Hands(world, varieties);
  if (where) hands.restore(where);
  const run = (steps: number) => {
    for (let i = 0; i < steps; i++) {
      hands.step();
      world.step();
    }
  };
  const at = (i: number) => world.transforms.subarray(i * STRIDE, i * STRIDE + 3);
  /** Every loose piece is in the room, off the furniture, resting on something, and can be got at. */
  const sound = () => {
    for (let i = 0; i < 900 && world.stats.awake; i++) run(1);
    assert.equal(world.stats.awake, 0, 'never settled');
    for (let i = 0; i < world.count; i++) {
      if (!world.lying(i)) continue;
      const [x, y, z] = at(i);
      assert.ok(Math.abs(x) < halfX && Math.abs(z) < halfZ && y > 0 && y < 1.2, `piece ${i} at ${x} ${y} ${z}`);
      for (const f of fixtures) {
        assert.ok(Math.abs(x - f.x) > f.halfX || Math.abs(z - f.z) > f.halfZ || y >= f.height, `piece ${i} is inside the furniture`);
      }
    }
    // One grid for the lot. Asking for a new one per piece would take all day.
    const all = new Nearby(world, 0, 0, 99);
    for (const i of all.items) {
      const [x, y, z] = at(i);
      if (y > 0.09 && y < 0.8) assert.ok(all.surface(x, z, 0.1, new Set([i])) > 0, `piece ${i} is floating at ${y}`);
    }
  };
  return { world, hands, run, at, sound };
}

test('the stock fills every slot exactly, and there is about as much as the design asks for', () => {
  assert.ok(STORE_COUNT > 2500 && STORE_COUNT <= 2600, String(STORE_COUNT));
  SECTIONS.forEach((s, section) => {
    const slots = slotsOf(section);
    assert.equal(slots.length, s.columns * SHELF.boards.length);
    for (const v of slots) assert.equal(varieties.filter((x) => x === v).length, stockOf(v));
  });
});

test('no two places on a shelf overlap, and all are inside it', () => {
  for (const [section, s] of SECTIONS.entries()) {
    const all = slotsOf(section).flatMap((v) => Array.from({ length: stockOf(v) }, (_, n) => ({ v, at: spot(v, n) })));
    const size = standing(all[0].v);
    const local = all.map(({ at }) => [toLocal(s, at[0], at[2])[0], at[1], toLocal(s, at[0], at[2])[1]]);
    all.forEach(({ v }, i) => {
      const [x, y, z] = local[i];
      assert.equal(slotAt(section, x, y), v);
      assert.ok(Math.abs(x) + size[0] < SHELF.width / 2 && z + size[2] < 0 && z - size[2] > -SHELF.depth + 0.03, `${s.name} ${local[i]}`);
      for (let j = i + 1; j < all.length; j++) {
        assert.ok(size.some((h, k) => Math.abs(local[i][k] - local[j][k]) >= h * 2 - 1e-6), `${s.name}: ${local[i]} and ${local[j]}`);
      }
      const q = facing(v);
      assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-9);
    });
    // The bottom board's stacks fit under the top one.
    const top = Math.max(...local.filter(([, y]) => y < SHELF.boards[0]).map(([, y]) => y)) + size[1];
    assert.ok(top < SHELF.boards[0] - 0.1, `${s.name} stacks up to ${top}`);
    assert.ok(rowOf(s) >= 9 && rowOf(s) <= 16);
  }
});

test('the bake is asleep, reachable, and light enough for a phone', () => {
  const { world, run, sound } = setup();
  run(30);
  assert.equal(world.stats.awake, 0);
  sound();
  // The heaviest place to stand.
  let most = 0;
  for (let x = -7; x <= 7; x += 2) for (let z = -4; z <= 4; z += 2) {
    world.player.x = x;
    world.player.z = z;
    run(24);
    most = Math.max(most, world.stats.bodies);
  }
  assert.ok(most < BUDGET.phone.bodies, `${most} bodies`);
  world.free();
});

for (const dormant of [true, false]) {
  test(`nobody walks through the furniture, and nothing gets shoved into it (zones ${dormant ? 'on' : 'off'})`, () => {
    const { world, run, sound } = setup({ dormant });
    const { player, wish } = world;
    world.speed = 6;
    let turn = 1;
    for (let leg = 0; leg < 60; leg++) {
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
    sound();
    world.free();
  });
}

test('a whole section can be shelved, forty at a time, and the rest stays sound', () => {
  const { world, hands, run, sound } = setup();
  hands.capacity = 40;
  const mine = Array.from(varieties.keys()).filter((i) => sectionOf(varieties[i]) === 3);
  for (let n = 0; n < mine.length; n += 40) {
    for (const i of mine.slice(n, n + 40)) assert.ok(hands.grab(i));
    run(20);
    for (const i of mine.slice(n, n + 40)) assert.ok(hands.shelve(i, [0, 1, 0]));
    assert.ok(!hands.shelve(mine[n], [0, 1, 0]), 'shelved twice');
    run(16);
  }
  assert.equal(hands.placed.length, mine.length);
  for (const v of slotsOf(3)) assert.ok(hands.placed.some((p) => p.slot === v && p.count === stockOf(v)));
  sound();
  world.free();
});

test('a store with pieces gone from it settles with nothing left hanging', () => {
  // As from a save code: two sections shelved, five pieces held, the rest where the earthquake left it.
  const where = varieties.map((v) => (sectionOf(v) === 0 || sectionOf(v) === 2 ? SHELVED : 0));
  Array.from(varieties.keys()).filter((i) => !where[i]).slice(0, 5).forEach((i) => (where[i] = HELD));
  const { world, hands, run, at, sound } = setup({ where });
  assert.equal(hands.basket.length, 5);
  run(10);
  sound();
  const first = Array.from(varieties.keys()).find((i) => varieties[i] === 0)!;
  spot(0, 0).forEach((n, k) => assert.ok(Math.abs(at(first)[k] - n) < 1e-5));
  // Held ones go on from where they were.
  hands.capacity = 5;
  assert.ok(!hands.grab(Array.from(varieties.keys()).find((i) => world.lying(i))!));
  assert.ok(hands.shelve(hands.basket[0], [0, 1, 0]));
  run(20);
  assert.equal(hands.placed[0].count, 1);
  world.free();
});

test('only the unwanted pieces are tipped out when asked', () => {
  const { world, hands, run, sound } = setup();
  for (let i = 0; i < 5; i++) hands.grab(i);
  run(20);
  assert.equal(hands.tip(0, 2, [1, 3]), 2);
  assert.deepEqual(hands.basket, [0, 2, 4]);
  run(60);
  sound();
  world.free();
});
