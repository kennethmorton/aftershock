import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BUDGET, JARS, PLAYER, REGISTER, REPAIRS, SHELF, SHELVES, SPILLS, STACK, STORE, TAG } from '../src/config.ts';
import { homes, newGame } from '../src/game.ts';
import { HELD, Hands, Nearby, SHELVED } from '../src/sim/hands.ts';
import { PACKED, ROUNDS, STORE_COUNT, isRound, kindOf, slotful, sphereColour, stockOf, varietiesFor } from '../src/sim/items.ts';
import { inJar, jarAt, jarUnder } from '../src/sim/jars.ts';
import { SLOTS, facing, kindAt, slotAt, slotsOf, spot, standing, toLocal, toWorld, widthOf } from '../src/sim/shelf.ts';
import { STRIDE, bakeName } from '../src/sim/stock.ts';
import { insideAny, sees } from '../src/sim/sight.ts';
import { StoreWorld, initPhysics } from '../src/sim/world.ts';

await initPhysics();
const varieties = varietiesFor(STORE_COUNT, 'store');
const baked = new Float32Array(new Uint8Array(readFileSync(new URL(`../public/bake/${bakeName(STORE_COUNT, 'store')}`, import.meta.url))).buffer);
const { halfX, halfZ, fixtures } = STORE;

function setup(options: { dormant?: boolean; where?: Uint8Array; claims?: number[]; counts?: number[]; jars?: number[]; jarred?: number[]; bowl?: boolean } = {}) {
  const { where, claims = newGame().claims, counts = newGame().counts, dormant = true } = options;
  const world = new StoreWorld(varieties, baked, {
    asleep: !where, dormant: dormant && !where, room: STORE, away: where && ((i) => where[i] !== 0),
  });
  const hands = new Hands(world, varieties);
  Object.assign(hands, { cupSize: 40, scoopful: 40, reach: 2.2 });
  const { jars, jarred, bowl } = { ...newGame(), ...options };
  if (where) hands.restore({ where, claims, counts, jars, jarred, bowl });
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

/** The varieties of a kind. */
const allOf = (kind: string) => [...new Set(varieties)].filter((v) => kindOf(v) === kind).sort((a, b) => a - b);

test('the stock fills every slot exactly', () => {
  assert.ok(PACKED > 2500 && PACKED <= 3500, String(PACKED));
  SHELVES.forEach((s, shelf) => assert.equal(slotsOf(shelf).length, s.columns * SHELF.boards.length));
  for (const v of new Set(varieties.slice(0, PACKED))) assert.equal(varieties.filter((x) => x === v).length, stockOf(v));
});

test('no two places on a shelf overlap, and all are inside it', () => {
  for (const [shelf, s] of SHELVES.entries()) {
    const kinds = allOf(s.kind);
    const size = standing(s.kind);
    const all = slotsOf(shelf).flatMap((slot) => Array.from({ length: slotful(s.kind) }, (_, n) => ({ slot, at: spot(slot, n) })));
    const local = all.map(({ at }) => [toLocal(s, at[0], at[2])[0], at[1], toLocal(s, at[0], at[2])[1]]);
    all.forEach(({ slot }, i) => {
      const [x, y, z] = local[i];
      assert.equal(slotAt(shelf, x, y), slot);
      assert.ok(Math.abs(x) + size[0] < widthOf(s) / 2 && z + size[2] < 0 && z - size[2] > -SHELF.depth + 0.03, `${s.kind} ${local[i]}`);
      for (let j = i + 1; j < all.length; j++) {
        assert.ok(size.some((h, k) => Math.abs(local[i][k] - local[j][k]) >= h * 2 - 1e-6), `${s.kind}: ${local[i]} and ${local[j]}`);
      }
      assert.ok(Math.abs(Math.hypot(...facing(kinds[0], slot)) - 1) < 1e-9);
    });
    // The bottom board's stacks fit under the top one.
    const top = Math.max(...local.filter(([, y]) => y < SHELF.boards[0]).map(([, y]) => y)) + size[1];
    assert.ok(top < SHELF.boards[0] - 0.1, `${s.kind} stacks up to ${top}`);
  }
  assert.ok(Object.keys(STACK).every((kind) => SHELVES.some((s) => s.kind === kind)));
});

test('every shelf, price tag and the register can be walked up to, and no two pieces of furniture overlap', () => {
  const step = 0.1;
  const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
  const free = (x: number, z: number) =>
    Math.abs(x) < halfX - PLAYER.radius && Math.abs(z) < halfZ - PLAYER.radius && !insideAny(fixtures, x, z, PLAYER.radius);
  const seen = new Set([key(STORE.start.x, STORE.start.z)]);
  const queue: [number, number][] = [[STORE.start.x, STORE.start.z]];
  for (const [x, z] of queue) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [nx, nz] = [x + dx * step, z + dz * step];
      if (!free(nx, nz) || seen.has(key(nx, nz))) continue;
      seen.add(key(nx, nz));
      queue.push([nx, nz]);
    }
  }
  SHELVES.forEach((s, shelf) => {
    const front = Array.from({ length: 9 }, (_, n) => toWorld(s, [((n - 4) / 8) * widthOf(s), 0, SHELF.dockDistance - 0.15]));
    assert.ok(front.every(([x, , z]) => seen.has(key(x, z))), `shelf ${shelf}, ${s.kind}`);
  });
  assert.ok(seen.has(key(REGISTER.x, REGISTER.z - REGISTER.halfZ - 0.5)));
  for (const { id, x, y, z } of REPAIRS) {
    assert.ok(!insideAny(fixtures.filter((f) => f.height > y), x, z, 0.05), `the tag for ${id} is inside something`);
    const from = [...seen].map((k) => k.split(',').map((n) => Number(n) * step)).filter(([px, pz]) => Math.hypot(px - x, pz - z) < TAG.near - 0.2);
    const good = from.filter(([px, pz]) => sees(fixtures, [px, PLAYER.eye, pz], [x, y, z]));
    assert.ok(good.length > 40, `${id} can only be paid for from ${good.length} places`);
  }
  // No sealed-off corners either. Candy in there could never be put away.
  for (let x = -halfX + 0.4; x < halfX; x += 0.2) for (let z = -halfZ + 0.4; z < halfZ; z += 0.2) {
    if (free(x, z)) assert.ok(seen.has(key(x, z)), `cannot get to ${x} ${z}`);
  }
  assert.ok(new Set(SHELVES.map((s) => `${Math.round(Math.sin(s.yaw))} ${Math.round(Math.cos(s.yaw))}`)).size === 4, 'some facing each way');
});

test('there is room to step back from every rack, for anybody', () => {
  // The first shoes and the best ones.
  for (const speed of [PLAYER.speed, 6]) {
    const { world, run } = setup();
    world.speed = speed;
    SHELVES.forEach((shelf, n) => {
      const [x, , z] = toWorld(shelf, [0, 0, 0.6]);
      Object.assign(world.player, { x, z });
      const out = () => toLocal(shelf, world.player.x, world.player.z)[1];
      for (let i = 0; i < SHELF.leaveSeconds * 60 && out() < SHELF.leaveDistance; i++) {
        Object.assign(world.wish, { x: Math.sin(shelf.yaw), z: Math.cos(shelf.yaw) });
        run(1);
      }
      Object.assign(world.wish, { x: 0, z: 0 });
      assert.ok(out() > 1.2, `${shelf.kind} rack ${n} only lets go to ${out().toFixed(2)}`);
      assert.ok(!insideAny(fixtures, world.player.x, world.player.z, PLAYER.radius - 0.02), `rack ${n} backs into something`);
    });
  }
});

test('the bake is asleep, reachable, and light enough for a phone', () => {
  const { world, run, sound } = setup();
  run(30);
  assert.equal(world.stats.awake, 0);
  sound();
  // The heaviest place to stand.
  let most = 0;
  for (let x = -9; x <= 9; x += 2) for (let z = -7; z <= 7; z += 2) {
    if (insideAny(fixtures, x, z, PLAYER.radius)) continue;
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

test('a slot goes to the first right piece, and nothing wrong ever gets in', () => {
  const { world, hands, run } = setup();
  const bars = SLOTS.flatMap((_, slot) => (kindAt(slot) === 'bar' ? [slot] : []));
  const gum = SLOTS.findIndex((_, slot) => kindAt(slot) === 'gum');
  const [one, two] = allOf('bar').map((v) => Array.from(varieties.keys()).filter((i) => varieties[i] === v));
  const from: [number, number, number] = [0, 1, 0];
  for (const i of [one[0], one[1], two[0], two[1]]) assert.ok(hands.grab(i));
  run(30);
  assert.ok(!hands.shelve(one[0], gum, from), 'a bar in with the gum');
  assert.ok(hands.shelve(one[0], bars[3], from));
  // Before the first has even landed.
  assert.ok(!hands.shelve(two[0], bars[3], from), 'two sorts in one slot');
  assert.ok(hands.shelve(one[1], bars[3], from));
  assert.ok(hands.shelve(two[0], bars[0], from));
  run(30);
  assert.deepEqual(hands.basket, [two[1]]);
  assert.deepEqual(hands.placed.splice(0).map((p) => [p.slot, p.count]).sort(), [[bars[0], 1], [bars[3], 1], [bars[3], 2]].sort());
  // A slot takes no more than it holds, and a variety no more slots than its share.
  hands.capacity = 40;
  for (const i of one.slice(2, 16)) assert.ok(hands.grab(i));
  run(40);
  for (const i of one.slice(2, 10)) assert.ok(hands.shelve(i, bars[3], from));
  assert.ok(!hands.shelve(one[10], bars[3], from), 'eleven in a slot for ten');
  for (const [n, i] of one.slice(10, 13).entries()) assert.ok(hands.shelve(i, bars[4 + n], from));
  assert.ok(!hands.shelve(one[13], bars[7], from), 'five slots for one brand');
  world.free();
});

test('a whole kind can be shelved, forty at a time, and the rest stays sound', () => {
  const { world, hands, run, sound } = setup();
  hands.capacity = 40;
  const slots = SLOTS.flatMap((_, slot) => (kindAt(slot) === 'taffy' ? [slot] : []));
  const kinds = allOf('taffy');
  const used = new Map<number, number>();
  const slotOf = new Map<number, number>();
  const mine = Array.from(varieties.keys()).filter((i) => kindOf(varieties[i]) === 'taffy');
  for (let n = 0; n < mine.length; n += 40) {
    for (const i of mine.slice(n, n + 40)) assert.ok(hands.grab(i));
    run(20);
    for (const i of mine.slice(n, n + 40)) {
      const v = varieties[i];
      const nth = used.get(v) ?? 0;
      used.set(v, nth + 1);
      slotOf.set(i, slots[kinds.indexOf(v) * STACK.taffy.slots + Math.floor(nth / slotful('taffy'))]);
      assert.ok(hands.shelve(i, slotOf.get(i)!, [0, 1, 0]));
    }
    assert.ok(!hands.shelve(mine[n], slotOf.get(mine[n])!, [0, 1, 0]), 'shelved twice');
    run(16);
  }
  assert.equal(hands.placed.length, mine.length);
  for (const slot of slots) assert.ok(hands.placed.some((p) => p.slot === slot && p.count === slotful('taffy')));
  sound();
  world.free();
});

test('a store with pieces gone from it settles with nothing left hanging', () => {
  // As from a save code: two kinds shelved, five pieces held, the rest where the earthquake left it.
  const where = varieties.map((v) => (['bar', 'mint'].includes(kindOf(v)) ? SHELVED : 0));
  Array.from(varieties.keys()).filter((i) => !where[i]).slice(0, 5).forEach((i) => (where[i] = HELD));
  const claims = newGame().claims;
  const counts = newGame().counts;
  for (const v of [...allOf('bar'), ...allOf('mint')]) {
    for (let left = stockOf(v); left; left -= slotful(kindOf(v))) {
      const slot = homes({ ...newGame(), claims, counts }, v).at(-1)!;
      claims[slot] = v;
      counts[slot] = slotful(kindOf(v));
    }
  }
  const { world, hands, run, at, sound } = setup({ where, claims, counts });
  assert.equal(hands.basket.length, 5);
  run(10);
  sound();
  const bar = allOf('bar')[0];
  const first = Array.from(varieties.keys()).find((i) => varieties[i] === bar)!;
  spot(claims.indexOf(bar), 0).forEach((n, k) => assert.ok(Math.abs(at(first)[k] - n) < 1e-5));
  // Held ones go on from where they were.
  hands.capacity = 5;
  assert.ok(!hands.grab(Array.from(varieties.keys()).find((i) => world.lying(i))!));
  const slot = homes({ ...newGame(), claims, counts }, varieties[hands.basket[0]])[0];
  assert.ok(hands.shelve(hands.basket[0], slot, [0, 1, 0]));
  run(20);
  assert.deepEqual(hands.placed, [{ slot, count: 1 }]);
  world.free();
});

test('the magnet does not pull through walls, and takes no more than it was bought for', () => {
  const { world, hands, run, at } = setup();
  hands.capacity = 40;
  hands.reach = 2.2;
  hands.pull = 3;
  const { player } = world;
  // Hard against a wall, looking at it.
  player.x = 6 + 0.07 + PLAYER.radius + 0.02;
  player.z = 4.8;
  run(30);
  assert.equal(hands.magnet(5.2, 4.8), 3);
  hands.pull = 20;
  const before = new Map(Array.from(varieties.keys()).map((i) => [i, [...at(i)] as [number, number, number]]));
  hands.magnet(5.2, 4.8);
  run(60);
  assert.ok(hands.basket.length > 3);
  for (const i of hands.basket.slice(3)) assert.ok(sees(fixtures, [player.x, PLAYER.eye, player.z], before.get(i)!), `piece ${i} came through the wall`);
  world.free();
});

// Jawbreakers

const RADIUS = 0.018;
const middleOf = (jar: number): [number, number, number] => [jarAt(jar)[0], jarAt(jar)[1] + JARS.height / 2, jarAt(jar)[2]];

test('a lollipop can be reached past, but not walked through or dropped into', () => {
  const lollipops = fixtures.filter((f) => f.look === 'lollipop');
  assert.equal(lollipops.length, 3);
  for (const f of lollipops) {
    const { world, hands, run, at } = setup();
    Object.assign(hands, { capacity: 40, pull: 40 });
    const { player } = world;
    // Along the wall that it stands by, with it square in the way.
    const [ax, az] = Math.abs(f.x) > 9 ? [0, 1] : [1, 0];
    const side = insideAny(fixtures, f.x - ax * 0.8, f.z - az * 0.8, PLAYER.radius) ? 1 : -1;
    Object.assign(player, { x: f.x + ax * side * 0.8, z: f.z + az * side * 0.8 });
    run(5);
    const behind = (i: number) => {
      const [x, , z] = at(i);
      return ((x - f.x) * ax + (z - f.z) * az) * -side > f.halfX && Math.abs((x - f.x) * az + (z - f.z) * ax) < f.halfX;
    };
    const there = [...varieties.keys()].filter((i) => behind(i) && !isRound(varieties[i]) && Math.hypot(at(i)[0] - player.x, at(i)[2] - player.z) < 2);
    assert.ok(hands.magnet(f.x - ax * side * 0.6, f.z - az * side * 0.6) > 0);
    run(90);
    if (there.length) assert.ok(there.some((i) => hands.basket.includes(i)), `nothing came past the one at ${f.x}`);
    // Tipping out over it leaves nothing inside.
    hands.tip(f.x, f.z);
    run(240);
    for (let i = 0; i < world.count; i++) {
      const [x, y, z] = at(i);
      if (world.lying(i)) assert.ok(y > f.height || Math.abs(x - f.x) > f.halfX || Math.abs(z - f.z) > f.halfZ, `piece ${i} is in the lollipop`);
    }
    Object.assign(world.wish, { x: -ax * side, z: -az * side });
    run(60);
    assert.ok(!insideAny(fixtures, player.x, player.z, 0), 'walked through it');
    world.free();
  }
});

test('every place in a jar and in the bowl is inside it and clear of the others', () => {
  const pots = [...Array.from({ length: JARS.count }, (_, jar) => Array.from({ length: JARS.holds }, (_, n) => inJar(jar, n))), Array.from({ length: JARS.bowl }, (_, n) => inJar(0, n, true))];
  pots.forEach((all, jar) => {
    if (jar < JARS.count) {
      const [x, y, z] = jarAt(jar);
      for (const at of all) assert.ok(Math.hypot(at[0] - x, at[2] - z) + RADIUS < JARS.radius && at[1] - RADIUS > y && at[1] + RADIUS < y + JARS.height, `${jar}: ${at}`);
      // On the counter, and seen from in front of it over the row in front.
      assert.ok(Math.abs(x - JARS.x) + JARS.radius < 1.1 && Math.abs(z - JARS.z) + JARS.radius < 0.3);
      const eye: [number, number, number] = [x + 0.2, PLAYER.eye, JARS.z - 1.6];
      const dir = middleOf(jar).map((c, k) => c - eye[k]);
      const far = Math.hypot(...dir);
      assert.equal(jarUnder(eye, dir.map((d) => d / far)).jar, jar);
    }
    all.forEach((one, i) => all.slice(i + 1).forEach((two) => assert.ok(Math.hypot(one[0] - two[0], one[1] - two[1], one[2] - two[2]) > RADIUS * 2 - 0.002, `${jar} ${one} ${two}`)));
  });
  assert.ok(fixtures.some((f) => f.look === 'counter' && f.x === JARS.x && f.z === JARS.z && f.height === JARS.counter));
});

/** Numbers of the first few jawbreakers of a sort. */
const some = (v: number, many: number) => Array.from(varieties.keys()).filter((i) => varieties[i] === v).slice(0, many);

test('the bowl is filled by hand, the wrong ones bounce, and then it is emptied into the first jar', () => {
  const { world, hands, run, at, sound } = setup();
  const [red, yellow] = ROUNDS;
  world.player.x = 3;
  world.player.z = 0.4;
  for (const i of [...some(red, 7), ...some(yellow, 5)]) assert.ok(hands.grab(i));
  run(30);
  assert.equal(hands.cup.length, 12);
  assert.equal(hands.basket.length, 0, 'jawbreakers in the basket');
  assert.equal(hands.pour(4, red), -1, 'the lids are on');
  assert.equal(hands.pour(0, red), 7);
  assert.equal(hands.cup.length, 0);
  run(90);
  assert.equal(hands.poured.length, 7);
  // The others are on the floor in front, and no further.
  for (const i of some(yellow, 5)) assert.ok(world.lying(i) && at(i)[1] < 0.3 && Math.hypot(at(i)[0] - 2.4, at(i)[2] - 0.9) < 1, `${at(i)}`);
  assert.equal(hands.pour(0, red), -1, 'nothing to pour');
  for (const i of some(red, 40).slice(7, 27)) hands.grab(i);
  run(40);
  assert.equal(hands.pour(0, yellow), -1, 'the bowl is red');
  assert.equal(hands.pour(0, red), 13, 'the bowl took more than it holds');
  run(260);
  assert.deepEqual(hands.poured.map((p) => p.count), Array.from({ length: JARS.bowl }, (_, n) => n + 1));
  hands.poured.forEach(({ item }, n) => inJar(0, n).forEach((c, k) => assert.ok(Math.abs(at(item)[k] - c) < 1e-5, 'not in the jar')));
  // Now any jar will do, but red has one.
  for (const i of [...some(yellow, 3), ...some(red, 40).slice(27, 30)]) hands.grab(i);
  run(40);
  assert.equal(hands.pour(6, red), -1);
  assert.equal(hands.pour(6, yellow), 3);
  run(120);
  sound();
  world.free();
});

test('the scoop takes what is nearest, up to what it holds, and nothing else', () => {
  const { world, hands, run, sound } = setup();
  const [x, z] = SPILLS.at[0];
  world.player.x = x;
  world.player.z = z + 1.7;
  run(30);
  hands.scoopful = 20;
  assert.equal(hands.scoop(x, z + 0.8), 20);
  run(40);
  assert.ok(hands.cup.length === 20 && hands.cup.every((i) => isRound(varieties[i])) && !hands.basket.length);
  assert.ok(new Set(hands.cup.map((i) => varieties[i])).size > 4, 'it was choosy');
  assert.equal(hands.scoop(x, z + 0.8), 20);
  run(40);
  assert.equal(hands.scoop(x, z + 0.8), 0, 'it overfilled the cup');
  // The magnet leaves them alone.
  Object.assign(hands, { capacity: 40, pull: 20 });
  hands.magnet(x, z + 0.8);
  run(60);
  assert.ok(hands.basket.every((i) => !isRound(varieties[i])));
  hands.spill(x, z + 0.8);
  run(90);
  assert.equal(hands.cup.length, 0);
  sound();
  world.free();
});

for (const finesse of [1, 2]) {
  test(`a whole spill can be split by ${finesse > 1 ? 'colour and candy' : 'colour'} and stays split`, () => {
    SPILLS.at.forEach(([x, z], n) => {
      const { world, hands, run, at, sound } = setup();
      hands.finesse = finesse;
      world.player.x = x;
      world.player.z = z + 1.8;
      run(30);
      assert.equal(hands.split(x, z), SPILLS.size);
      run(100);
      sound();
      const mine = Array.from({ length: SPILLS.size }, (_, i) => PACKED + n * SPILLS.size + i);
      const sort = (i: number) => (finesse > 1 ? varieties[i] : sphereColour(varieties[i]));
      const sorts = [...new Set(mine.map(sort))];
      const middle = sorts.map((s) => [0, 2].map((k) => mine.filter((i) => sort(i) === s).map((i) => at(i)[k]).sort((a, b) => a - b)[20]));
      const wrong = mine.filter((i) => {
        const far = middle.map(([mx, mz]) => Math.hypot(at(i)[0] - mx, at(i)[2] - mz));
        return sorts[far.indexOf(Math.min(...far))] !== sort(i);
      });
      assert.equal(sorts.length, 5 * finesse);
      assert.ok(wrong.length < SPILLS.size * 0.06, `${wrong.length} in the wrong patch of spill ${n}`);
      world.free();
    });
  });
}

test('jars, the bowl and the cup come back from a save', () => {
  const [red, yellow] = ROUNDS;
  const from = (jars: Record<number, [number, number]>, bowl: boolean) => {
    const where = new Uint8Array(varieties.length);
    const p = newGame();
    for (const [jar, [v, many]] of Object.entries(jars)) {
      p.jars[+jar] = v;
      p.jarred[+jar] = many;
      for (const i of some(v, many)) where[i] = SHELVED;
    }
    const cup = some(ROUNDS[5], 4);
    for (const i of cup) where[i] = HELD;
    const made = setup({ where, jars: p.jars, jarred: p.jarred, bowl });
    assert.deepEqual(made.hands.cup, cup);
    return made;
  };
  const open = from({ 0: [red, 50], 6: [yellow, 2] }, true);
  some(red, 50).forEach((i, n) => assert.ok(Math.abs(open.at(i)[1] - inJar(0, n)[1]) < 1e-5));
  open.run(5);
  for (const i of some(yellow, 5).slice(2)) open.hands.grab(i);
  open.run(40);
  assert.equal(open.hands.pour(6, yellow), 3);
  open.run(120);
  assert.deepEqual(open.hands.poured.map((p) => p.count), [3, 4, 5]);
  open.sound();
  open.world.free();
  const shut = from({ 0: [red, 6] }, false);
  some(red, 6).forEach((i, n) => assert.ok(Math.abs(shut.at(i)[0] - inJar(0, n, true)[0]) < 1e-5));
  shut.world.free();
});

test('things tipped out against a wall land on the near side of it', () => {
  const { world, hands, run, at, sound } = setup();
  hands.capacity = 12;
  for (let i = 0; i < 12; i++) hands.grab(i);
  run(20);
  world.player.x = 6.4;
  world.player.z = 4.8;
  hands.tip(5.8, 4.8);
  run(60);
  // They will not lie still under the player's feet.
  world.wish.x = 1;
  run(30);
  world.wish.x = 0;
  for (let i = 0; i < 12; i++) assert.ok(at(i)[0] > 6.07, `piece ${i} landed at ${at(i)}`);
  sound();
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
