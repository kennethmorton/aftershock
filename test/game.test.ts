import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOALS, MONEY, SHELVES, STACK, SURPRISES, UPGRADES } from '../src/config.ts';
import {
  HELD, SHELVED, TRACKS, allDone, award, buy, fromCode, homes, newGame, pay, read, shelfDone, statOf, toCode, valueOf, write, type Progress,
} from '../src/game.ts';
import { STORE_COUNT, VARIETIES, kindOf, stockOf, varietiesFor } from '../src/sim/items.ts';
import { SLOTS, kindAt, rowOf, slotsOf } from '../src/sim/shelf.ts';
import { STRIDE } from '../src/sim/stock.ts';

const varieties = varietiesFor(STORE_COUNT, 'store');

/** Fills a shelf with whatever it will take. */
function fill(p: Progress, shelf: number) {
  const ends: string[] = [];
  for (const slot of slotsOf(shelf)) {
    const v = VARIETIES.findIndex((_, i) => homes(p, i).includes(slot));
    for (let n = 1; n <= stockOf(v); n++) {
      const paid = pay(p, slot, v, n, 1);
      p = paid.progress;
      ends.push(paid.finished);
    }
  }
  return { p, ends };
}

test('every variety has a slot waiting for it, and none gives itself away', () => {
  const p = newGame();
  for (const kind of Object.keys(STACK)) {
    if (kind === 'sphere') continue;
    const slots = SLOTS.filter((_, slot) => kindAt(slot) === kind).length;
    assert.equal(slots, varieties.filter((v, i) => kindOf(v) === kind && varieties.indexOf(v) === i).length, kind);
  }
  assert.ok(p.claims.every((v) => v === -1));
});

test('the first right piece takes the slot, and that variety goes nowhere else', () => {
  let p = newGame();
  const bar = VARIETIES.findIndex((v) => v.kind.id === 'bar');
  const open = homes(p, bar);
  assert.equal(open.length, 16);
  assert.ok(new Set(open.map((slot) => SLOTS[slot].shelf)).size > 1, 'bars should be on more than one shelf');
  const paid = pay(p, open[5], bar, 1, 1);
  assert.equal(paid.finished, 'claim');
  assert.equal(paid.money, MONEY.piece + MONEY.claim);
  p = paid.progress;
  assert.deepEqual(homes(p, bar), [open[5]]);
  assert.ok(!homes(p, bar + 1).includes(open[5]));
  assert.equal(homes(p, bar + 1).length, 15);
});

test('shelves pay for every piece, claim, row, slot and themselves, and the last one finishes the store', () => {
  let p = newGame();
  SHELVES.forEach((s, shelf) => {
    assert.ok(!allDone(p));
    const before = p.money;
    const { p: after, ends } = fill(p, shelf);
    p = after;
    const slots = slotsOf(shelf).length;
    assert.equal(p.money - before, ends.length * MONEY.piece + (ends.length / rowOf(s.kind)) * MONEY.row + slots * (MONEY.slot + MONEY.claim) + MONEY.shelf);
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
    else if (!['grabbed', 'walked', 'wrong', 'tipped', 'pulled'].includes(stat)) assert.ok(statOf(p, stat) >= count, `${text}: ${statOf(p, stat)}`);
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
for (const v of mine) claims[homes({ ...newGame(), claims }, v)[1]] = v;
const progress: Progress = {
  money: 1234, levels: { speed: 1, reach: 6, capacity: 7, magnet: 2, radar: 0, tidy: 2, compass: 1 }, claims,
  shelf: VARIETIES.map((_, v) => (mine.includes(v) ? stockOf(v) : 0)),
  tally: { grabbed: 300, walked: 4321, tipped: 2, pulled: 60, haul: 12, streak: 44, run: 3, wrong: 89 },
  paid: [0, 1, 2, 8, GOALS.length - 1], seconds: 4567,
};

test('a save comes back as it was', () => {
  const poses = Float32Array.from({ length: STORE_COUNT * STRIDE }, (_, o) => (o % STRIDE < 3 ? Math.sin(o) * 9.9 : Math.cos(o)));
  const text = write({ progress, where, poses, loose: true });
  assert.ok(text.length < 100_000, String(text.length));
  const back = read(text)!;
  assert.deepEqual(back.progress, progress);
  assert.deepEqual(back.claims, claims);
  assert.deepEqual(back.where, where);
  assert.equal(back.loose, true);
  for (let o = 0; o < poses.length; o++) if (!where[Math.floor(o / STRIDE)]) assert.ok(Math.abs(back.poses![o] - poses[o]) < 0.0005);
});

test('a save code comes back, is short, and does not mind being wrapped', () => {
  const code = toCode(progress, where);
  assert.ok(code.length < 760, String(code.length));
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
  assert.deepEqual([...p.claims].filter((v) => v >= 0).sort((a, b) => a - b), mine);
  for (const [slot, v] of p.claims.entries()) if (v >= 0) assert.equal(kindAt(slot), kindOf(v));
  assert.equal(p.levels.speed, UPGRADES.speed.prices.length);
});

test('rubbish is turned away, and so are saves from the old store', () => {
  const code = toCode(progress, where);
  const middle = code.length >> 1;
  const swapped = code.slice(0, middle) + (code[middle] === 'A' ? 'B' : 'A') + code.slice(middle + 1);
  for (const bad of ['', 'hello', code.slice(0, -4), swapped, code.replace('AFTERSHOCK2-', 'AFTERSHOCK1-')]) assert.equal(fromCode(bad), null, bad.slice(0, 20));
  for (const bad of [null, '', '{}', 'null', '{"version":1}', '{"version":2,"where":"AAAA"}', '[1']) assert.equal(read(bad), null);
});
