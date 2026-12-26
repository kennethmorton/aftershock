import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HANDS, POWERS, ROOM } from '../src/config.ts';
import { Hands, Nearby } from '../src/sim/hands.ts';
import { VARIETIES, sphereColour, varietiesFor } from '../src/sim/items.ts';
import { STRIDE, heapCentres } from '../src/sim/stock.ts';
import { StoreWorld, initPhysics } from '../src/sim/world.ts';

await initPhysics();
const varieties = varietiesFor(1000);
const baked = new Float32Array(new Uint8Array(readFileSync(new URL('../public/bake/heaps-1000.bin', import.meta.url))).buffer);

/** A thousand items, with the player standing a step back from the middle heap. */
function setup(dormant = true) {
  const world = new StoreWorld(varieties, baked, { asleep: true, dormant });
  const [hx, hz] = heapCentres(1)[0];
  world.player.x = hx - 1.5;
  world.player.z = hz;
  const hands = new Hands(world, varieties);
  const run = (steps: number) => {
    for (let i = 0; i < steps; i++) {
      hands.step();
      world.step();
    }
  };
  run(30);
  const at = (i: number) => world.transforms.subarray(i * STRIDE, i * STRIDE + 3);
  /** Nothing lost, nothing under the floor, nothing hanging in the air. */
  const tidy = () => {
    for (let i = 0; i < 900 && world.stats.awake; i++) run(1);
    assert.equal(world.stats.awake, 0, 'never settled');
    let lying = 0;
    for (let i = 0; i < world.count; i++) {
      if (!world.lying(i)) continue;
      lying++;
      const [x, y, z] = at(i);
      assert.ok(y > 0 && y < 0.5 && Math.abs(x) < ROOM.halfX && Math.abs(z) < ROOM.halfZ, `item ${i} at ${x} ${y} ${z}`);
      if (y > 0.075) {
        const under = new Nearby(world, x, z, 0.2).items.some((j) => j !== i && at(j)[1] < y);
        assert.ok(under, `item ${i} is floating at ${y}`);
      }
    }
    assert.equal(lying + hands.basket.length, world.count);
  };
  return { world, hands, run, at, tidy, hx, hz };
}

for (const dormant of [false, true]) {
  test(`grab, then put down somewhere else (zones ${dormant ? 'on' : 'off'})`, () => {
    const { world, hands, run, at, tidy, hx, hz } = setup(dormant);
    // The lowest item in the heap, so the rest has to come down.
    const item = new Nearby(world, hx, hz, 0.2).items.sort((a, b) => at(a)[1] - at(b)[1])[0];
    assert.ok(hands.grab(item));
    assert.ok(!hands.grab(item), 'grabbed twice');
    run(HANDS.grabSteps + 2);
    assert.deepEqual(hands.basket, [item]);
    assert.ok(at(item)[1] < -10, 'still on show');
    tidy();
    assert.ok(hands.put(item, hx - 1, 0, hz + 0.9));
    run(HANDS.putSteps + 2);
    tidy();
    const [x, , z] = at(item);
    assert.ok(Math.hypot(x - (hx - 1), z - (hz + 0.9)) < 0.1, `landed at ${x} ${z}`);
    world.free();
  });
}

test('emptying a heap by hand never leaves pieces hanging', () => {
  const { world, hands, run, at, tidy, hx, hz } = setup();
  for (let round = 0; round < 3; round++) {
    const low = new Nearby(world, hx, hz, 0.5).items.sort((a, b) => at(a)[1] - at(b)[1]);
    while (hands.room > 0) assert.ok(hands.grab(low.shift()!));
    assert.ok(!hands.grab(low[0]), 'took more than the basket holds');
    run(40);
    assert.equal(hands.basket.length, HANDS.capacity);
    tidy();
    assert.equal(hands.tip(hx - 0.8, hz - 1), HANDS.capacity);
    run(80);
    assert.equal(hands.basket.length, 0);
    tidy();
  }
  world.free();
});

test('summon takes the nearest uncovered targets and nothing else', () => {
  const { world, hands, run, tidy } = setup();
  const target = varieties[0];
  const n = hands.summon(target);
  assert.ok(n > 3 && n <= POWERS.summon.most, String(n));
  run(150);
  assert.equal(hands.basket.length, n);
  assert.ok(hands.basket.every((i) => varieties[i] === target));
  tidy();
  world.free();
});

test('levitate clears everything but the target, then gives it all back', () => {
  const { world, hands, run, at, tidy, hx, hz } = setup();
  const inside = new Nearby(world, hx, hz, 0.6).items;
  const target = varieties[inside[0]];
  const n = hands.levitate(target, hx, hz);
  assert.ok(n > 60, String(n));
  run(120);
  const heights = inside.map((i) => [varieties[i] === target, at(i)[1]] as const);
  assert.ok(heights.every(([isTarget, y]) => (isTarget ? y < 0.1 : y > 1.4)), JSON.stringify(heights));
  // One can be snatched out of the air.
  const flying = inside.find((i) => varieties[i] !== target)!;
  assert.ok(hands.grab(flying));
  run(POWERS.levitate.seconds * 60);
  assert.deepEqual(hands.basket, [flying]);
  tidy();
  world.free();
});

test('walking off in the middle of a levitate still lands it properly', () => {
  const { world, hands, run, tidy, hx, hz } = setup();
  hands.levitate(null, hx, hz);
  world.wish.x = -1;
  run(500);
  world.wish.x = 0;
  tidy();
  world.free();
});

test('split sorts the spheres by colour', () => {
  const { world, hands, run, at, tidy, hx, hz } = setup();
  const spheres = new Nearby(world, hx, hz, POWERS.split.radius).items.filter((i) => VARIETIES[varieties[i]].kind.id === 'sphere');
  assert.equal(hands.split(hx, hz), spheres.length);
  run(120);
  tidy();
  // Each one is nearer its own colour's middle than any other's.
  const middle = [0, 1, 2, 3, 4].map((c) => {
    const own = spheres.filter((i) => sphereColour(varieties[i]) === c);
    const mid = (k: number) => own.map((i) => at(i)[k]).sort((a, b) => a - b)[own.length >> 1];
    return [mid(0), mid(2)];
  });
  const right = spheres.filter((i) => {
    const d = middle.map(([x, z]) => Math.hypot(at(i)[0] - x, at(i)[2] - z));
    return d.indexOf(Math.min(...d)) === sphereColour(varieties[i]);
  }).length;
  assert.ok(right / spheres.length > 0.95, `${right} of ${spheres.length}`);
  world.free();
});
