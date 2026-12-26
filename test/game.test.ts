import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOALS, MONEY, SHELVES, STACK, SURPRISES, UPGRADES } from '../src/config.ts';
import {
  HELD, SHELVED, TRACKS, allDone, award, best, buy, fromCode, homes, newGame, pay, read, shelfDone, statOf, toCode, valueOf, write, type Progress,
} from '../src/game.ts';
import { STORE_COUNT, VARIETIES, kindOf, rng, slotful, stockOf, varietiesFor } from '../src/sim/items.ts';
import { fits } from '../src/sim/hands.ts';
import { SLOTS, kindAt, slotsOf } from '../src/sim/shelf.ts';
import { STRIDE } from '../src/sim/stock.ts';

const varieties = varietiesFor(STORE_COUNT, 'store');

/** Fills a shelf with whatever it will take. */
function fill(p: Progress, shelf: number) {
  const ends: string[] = [];
  for (const slot of slotsOf(shelf)) {
    const v = VARIETIES.findIndex((_, i) => homes(p, i).includes(slot));
    for (let n = 1; n <= slotful(kindAt(slot)); n++) {
      const paid = pay(p, slot, v, n, 1);
      p = paid.progress;
      ends.push(paid.finished);
    }
  }
  return { p, ends };
}

test('the racks hold exactly what is on the floor, and none gives anything away', () => {
  const p = newGame();
  for (const kind of Object.keys(STACK)) {
    const slots = SLOTS.filter((_, slot) => kindAt(slot) === kind).length;
    const mine = VARIETIES.flatMap((v, i) => (v.kind.id === kind ? [i] : []));
    assert.equal(slots, mine.length * STACK[kind].slots, kind);
    for (const v of mine) assert.equal(varieties.filter((x) => x === v).length, STACK[kind].slots * slotful(kind));
    assert.ok(slotful(kind) < 16, 'a save code has room for 15 in a slot');
  }
  assert.ok(p.claims.every((v) => v === -1));
});

test('the first right piece takes a slot, and a variety gets its share of them and no more', () => {
  let p = newGame();
  const bar = VARIETIES.findIndex((v) => v.kind.id === 'bar');
  const open = homes(p, bar);
  assert.equal(open.length, 64);
  assert.ok(new Set(open.map((slot) => SLOTS[slot].shelf)).size > 1, 'bars should be on more than one rack');
  const paid = pay(p, open[5], bar, 1, 1);
  assert.equal(paid.finished, 'claim');
  assert.equal(paid.money, MONEY.piece + MONEY.claim);
  p = paid.progress;
  // It can carry on there or start another, but the first is the one to point at.
  assert.deepEqual(homes(p, bar), open);
  assert.deepEqual(best(p, bar), [open[5]]);
  assert.ok(!homes(p, bar + 1).includes(open[5]));
  // The rest of its share.
  for (const slot of open.slice(6, 9)) p = pay(p, slot, bar, 1, 1).progress;
  assert.deepEqual(homes(p, bar), open.slice(5, 9));
  p = pay(p, open[5], bar, slotful('bar'), 1).progress;
  assert.deepEqual(homes(p, bar), open.slice(6, 9));
  assert.equal(homes(p, bar + 1).length, 60);
  for (const v of [bar, bar + 1]) assert.deepEqual(homes(p, v), SLOTS.flatMap((_, slot) => (fits(p.claims, p.counts[slot], slot, v) ? [slot] : [])));
});

test('there is no way to run out of places, however the slots are given out', () => {
  let p = newGame();
  const next = rng(12);
  const left = [...varieties];
  while (left.length) {
    const [v] = left.splice(Math.floor(next() * left.length), 1);
    const open = homes(p, v);
    assert.ok(open.length, `nowhere for ${v} with ${left.length} left`);
    const slot = open[Math.floor(next() * open.length)];
    const claims = p.claims.slice();
    const counts = p.counts.slice();
    claims[slot] = v;
    counts[slot]++;
    p = { ...p, claims, counts };
  }
  assert.ok(allDone(p));
});

test('shelves pay for every piece, claim, slot and themselves, and the last one finishes the store', () => {
  let p = newGame();
  SHELVES.forEach((_, shelf) => {
    assert.ok(!allDone(p));
    const before = p.money;
    const { p: after, ends } = fill(p, shelf);
    p = after;
    const slots = slotsOf(shelf).length;
    assert.equal(p.money - before, ends.length * MONEY.piece + slots * (MONEY.slot + MONEY.claim) + MONEY.shelf);
    assert.equal(ends.at(-1), 'shelf');
    assert.equal(ends.filter((e) => e === 'shelf').length, 1);
    assert.ok(shelfDone(p, shelf));
  });
  assert.ok(allDone(p));
});

test('a goal pays once, when it is reached', () => {
  let p: Progress = { ...newGame(), tally: { ...newGame().tally, grabbed: 1 } };
  const first = award(p);
  assert.deepEqual(first.won, [0]);
  assert.equal(first.progress.money, GOALS[0][3]);
  assert.deepEqual(award(first.progress).won, []);
  // Several at once is fine.
  p = fill(newGame(), 0).p;
  const { won, progress } = award(p);
  assert.ok(won.length > 5);
  assert.equal(progress.money - p.money, won.reduce((sum, g) => sum + GOALS[g][3], 0));
});

test('every goal can be reached, and the hidden ones are the last', () => {
  let p = newGame();
  SHELVES.forEach((_, shelf) => (p = fill(p, shelf).p));
  p = { ...p, levels: Object.fromEntries(TRACKS.map((u) => [u, UPGRADES[u].prices.length])) as Progress['levels'] };
  const most = Math.max(...UPGRADES.capacity.values);
  GOALS.forEach(([text, stat, count, reward], goal) => {
    assert.ok(reward > 0 && text);
    if (stat === 'haul') assert.ok(count <= most, text);
    else if (!['grabbed', 'walked', 'wrong', 'tipped', 'pulled', 'revealed', 'summoned'].includes(stat)) assert.ok(statOf(p, stat) >= count, `${text}: ${statOf(p, stat)}`);
    if (goal >= SURPRISES) assert.ok(stat === 'wrong' || stat === 'tipped');
  });
  assert.ok(GOALS.length <= 128, 'a save code has room for 128');
});

test('there is enough money in the store to buy everything', () => {
  let p = newGame();
  SHELVES.forEach((_, shelf) => (p = award(fill(p, shelf).p).progress));
  const cost = TRACKS.flatMap((u) => UPGRADES[u].prices).reduce((a, b) => a + b, 0);
  assert.ok(p.money > cost, `${p.money} of ${cost}`);
});

test('the first upgrade comes within a few minutes', () => {
  // One basket of five, all new, all right.
  let p: Progress = { ...newGame(), tally: { ...newGame().tally, grabbed: 5 } };
  SLOTS.slice(0, 5).forEach((_, slot) => {
    const v = VARIETIES.findIndex((_, i) => homes(p, i).includes(slot));
    p = award(pay(p, slot, v, 1, slot + 1).progress).progress;
  });
  assert.ok(p.money >= UPGRADES.speed.prices[0] + UPGRADES.reach.prices[0], String(p.money));
});

test('upgrades cost what they say, get better, and stop at the top', () => {
  let p: Progress = { ...newGame(), money: UPGRADES.speed.prices[0] - 1 };
  assert.equal(buy(p, 'speed'), p, 'bought on credit');
  p = { ...p, money: 1e5 };
  for (const u of TRACKS) {
    const { values, prices, unit } = UPGRADES[u];
    assert.equal(values.length, prices.length + 1);
    if (Array.isArray(unit)) assert.equal(unit.length, values.length);
    for (let i = 1; i < values.length; i++) assert.ok(values[i] > values[i - 1] && prices[i - 1] > (prices[i - 2] ?? 0), u);
    const before = p.money;
    for (let i = 0; i < 12; i++) p = buy(p, u);
    assert.equal(before - p.money, prices.reduce((a, b) => a + b, 0));
    assert.equal(valueOf(p, u), values.at(-1));
  }
  assert.equal(Math.min(...TRACKS.flatMap((u) => UPGRADES[u].prices)), UPGRADES.speed.prices[0], 'the first speed upgrade should be the cheapest thing there is');
});

// A game some way in: three varieties put away, a few things held.
const mine = [0, 17, 40];
const where = varieties.map((v, i) => (mine.includes(v) ? SHELVED : i < 12 ? HELD : 0));
const claims = newGame().claims;
const counts = newGame().counts;
for (const v of mine) {
  for (let left = stockOf(v); left; left -= slotful(kindOf(v))) {
    const slot = homes({ ...newGame(), claims, counts }, v).filter((s) => claims[s] < 0)[1];
    claims[slot] = v;
    counts[slot] = slotful(kindOf(v));
  }
}
const progress: Progress = {
  money: 1234, levels: { speed: 1, reach: 6, capacity: 7, magnet: 2, radar: 0, reveal: 1, summon: 3, tidy: 2, compass: 1 }, claims,
  counts,
  tally: { grabbed: 300, walked: 4321, tipped: 2, pulled: 60, revealed: 7, summoned: 41, haul: 12, streak: 44, run: 3, wrong: 89 },
  paid: [0, 1, 2, 8, GOALS.length - 1], seconds: 4567,
};

test('a save comes back as it was', () => {
  const poses = Float32Array.from({ length: STORE_COUNT * STRIDE }, (_, o) => (o % STRIDE < 3 ? Math.sin(o) * 9.9 : Math.cos(o)));
  const text = write({ progress, where, poses, loose: true });
  assert.ok(text.length < 100_000, String(text.length));
  const back = read(text)!;
  assert.deepEqual(back.progress, progress);
  assert.deepEqual(back.claims, claims);
  assert.deepEqual(back.counts, counts);
  assert.deepEqual(back.where, where);
  assert.equal(back.loose, true);
  for (let o = 0; o < poses.length; o++) if (!where[Math.floor(o / STRIDE)]) assert.ok(Math.abs(back.poses![o] - poses[o]) < 0.0005);
});

test('a save code comes back, is short, and does not mind being wrapped', () => {
  const code = toCode(progress, where);
  assert.ok(code.length < 1400, String(code.length));
  const back = fromCode(` ${code.slice(0, 40)}\n${code.slice(40)} `)!;
  assert.deepEqual(back.progress, progress);
  // Held pieces go back on the floor.
  assert.deepEqual(back.where, where.map((w) => (w === SHELVED ? SHELVED : 0)));
});

test('a save that disagrees with itself is put right', () => {
  const s = JSON.parse(write({ progress, where, poses: null, loose: true }));
  // The slots have been lost, and one that is empty claims to belong to something.
  s.claims = s.claims.map(() => -1);
  s.claims[0] = 3;
  s.levels.speed = 99;
  const { progress: p } = read(JSON.stringify(s))!;
  const away = VARIETIES.map((_, v) => p.claims.reduce((n, c, slot) => n + (c === v ? p.counts[slot] : 0), 0));
  assert.deepEqual(away, VARIETIES.map((_, v) => (mine.includes(v) ? stockOf(v) : 0)));
  for (const [slot, v] of p.claims.entries()) if (v >= 0) assert.equal(kindAt(slot), kindOf(v));
  assert.equal(p.levels.speed, UPGRADES.speed.prices.length);
});

test('a save from before there were so many racks keeps the money and the upgrades', () => {
  const old = JSON.stringify({ version: 2, money: 321, levels: { speed: 2, magnet: 99 }, claims: [1, 2], where: 'AAAA', paid: [1] });
  const { progress: p, where: w, poses } = read(old)!;
  assert.deepEqual(p, { ...newGame(), money: 321, levels: { ...newGame().levels, speed: 2, magnet: UPGRADES.magnet.prices.length } });
  assert.ok(w.length === STORE_COUNT && w.every((x) => x === 0) && poses === null);
});

test('rubbish is turned away, and so are saves from the old store', () => {
  const code = toCode(progress, where);
  const middle = code.length >> 1;
  const swapped = code.slice(0, middle) + (code[middle] === 'A' ? 'B' : 'A') + code.slice(middle + 1);
  for (const bad of ['', 'hello', code.slice(0, -4), swapped, code.replace('AFTERSHOCK3-', 'AFTERSHOCK2-')]) assert.equal(fromCode(bad), null, bad.slice(0, 20));
  for (const bad of [null, '', '{}', 'null', '{"version":1}', '{"version":3,"where":"AAAA"}', '[1']) assert.equal(read(bad), null);
});
