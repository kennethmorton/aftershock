import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOALS, HAT, JARS, LOCKED, MONEY, ORDER, REPAIRS, SECRET, SHELVES, STACK, UPGRADES } from '../src/config.ts';
import {
  HELD, SHELVED, TRACKS, allDone, award, best, buy, buyHat, canBuy, canBuyHat, inJars, jarFor, jarRoom, payJar, fix, fromCode, homes, insured, newGame, pay, priceOf, rates, read, repairsLeft, shelfDone, statOf, toCode, valueOf, write, type Progress,
} from '../src/game.ts';
import { PACKED, ROUND, ROUNDS, STORE_COUNT, VARIETIES, isRound, kindOf, rng, slotful, stockOf, varietiesFor } from '../src/sim/items.ts';
import { fits } from '../src/sim/hands.ts';
import { SLOTS, kindAt, slotsOf } from '../src/sim/shelf.ts';
import { STRIDE } from '../src/sim/stock.ts';

const varieties = varietiesFor(STORE_COUNT, 'store');
/** What goes on the racks. */
const packed = varieties.slice(0, PACKED);

/** Puts some of a sort of jawbreaker in a jar, one after another. */
function jarUp(p: Progress, jar: number, v: number, many: number) {
  const ends: string[] = [];
  for (let n = 0; n < many; n++) {
    const paid = payJar(p, jar, v, p.jarred[jar] + 1);
    p = paid.progress;
    ends.push(paid.finished);
  }
  return { p, ends };
}
const jarsDone = (p: Progress) => ROUNDS.reduce((q, v, jar) => jarUp(q, jar, v, JARS.holds).p, p);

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
  const left = [...packed];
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
  assert.ok(!allDone(p), 'the jars are still empty');
  assert.ok(allDone(jarsDone(p)));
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
  assert.ok(allDone(jarsDone(p)));
});

test('nothing goes in the jars until the bowl is full, and then it goes in the first one', () => {
  let p: Progress = { ...newGame(), money: 1e4 };
  const [red, yellow] = ROUNDS;
  assert.equal(jarFor(p, 3, [red]), null, 'the lids are on');
  // Whatever there is most of. The rest bounces.
  assert.equal(jarFor(p, 0, [yellow, red, red, yellow, red]), red);
  for (const u of LOCKED) assert.ok(!canBuy(p, u) && buy(p, u) === p, u);
  const { p: after, ends } = jarUp(p, 0, red, JARS.bowl);
  p = after;
  assert.equal(ends.at(-1), 'bowl');
  assert.equal(ends.filter((e) => e !== 'one').length, 1);
  assert.ok(p.bowl && p.jars[0] === red && p.jarred[0] === JARS.bowl);
  for (const u of LOCKED) assert.ok(canBuy(p, u), u);
  // One jar each, and one sort each.
  assert.equal(jarFor(p, 3, [red, red]), null, 'red has a jar');
  assert.equal(jarFor(p, 3, [red, red, yellow]), yellow);
  assert.equal(jarFor(p, 0, [yellow]), null);
  assert.equal(jarFor(p, 0, [yellow, red]), red);
  assert.equal(jarRoom(p, 0), JARS.holds - JARS.bowl);
  const rest = jarUp(p, 0, red, JARS.holds - JARS.bowl);
  assert.equal(rest.ends.at(-1), 'jar');
  assert.equal(jarRoom(rest.p, 0), 0);
  assert.equal(jarFor(rest.p, 0, [red]), null, 'it is full');
  assert.equal(rest.p.money - p.money, (JARS.holds - JARS.bowl) / JARS.each * MONEY.piece + MONEY.slot * 5 + MONEY.jar);
});

test('the jars hold exactly what was spilled', () => {
  assert.equal(ROUNDS.length, JARS.count);
  assert.equal(STORE_COUNT - PACKED, ROUND);
  assert.ok(!packed.some(isRound));
  for (const v of ROUNDS) assert.equal(varieties.slice(PACKED).filter((x) => x === v).length, JARS.holds);
});

test('goals of the same sort are suggested smallest first', () => {
  const reached = new Map<string, number>();
  for (const goal of ORDER) {
    const [text, stat, count] = GOALS[goal];
    assert.ok(count > (reached.get(stat) ?? 0), `${text} comes after ${reached.get(stat)}`);
    reached.set(stat, count);
  }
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

test('every goal can be reached, and is suggested once unless it is a secret', () => {
  let p = newGame();
  SHELVES.forEach((_, shelf) => (p = fill(p, shelf).p));
  p = { ...p, levels: Object.fromEntries(TRACKS.map((u) => [u, UPGRADES[u].prices.length])) as Progress['levels'], fixed: REPAIRS.map((r) => r.id), hat: true };
  p = jarsDone(p);
  const most = Math.max(...UPGRADES.capacity.values);
  GOALS.forEach(([text, stat, count, reward], goal) => {
    assert.ok(reward > 0 && text);
    if (stat === 'haul') assert.ok(count <= most, text);
    else if (!['grabbed', 'walked', 'wrong', 'tipped', 'pulled', 'revealed', 'summoned', 'splits'].includes(stat)) assert.ok(statOf(p, stat) >= count, `${text}: ${statOf(p, stat)}`);
    assert.equal(ORDER.filter((g) => g === goal).length, 1, text);
    assert.ok(goal < 68 || GOALS[goal][4], `${text} should say what it comes after`);
  });
  assert.ok(GOALS.length <= 112, 'a save code has room for 112, and then come the repairs');
  assert.ok(REPAIRS.length <= 15 && [...SECRET].length === 2);
  assert.equal(GOALS[ORDER[4]][0], 'Fix something');
});

test('there is enough money in the store to buy everything', () => {
  let p = newGame();
  SHELVES.forEach((_, shelf) => (p = award(fill(p, shelf).p).progress));
  p = award(jarsDone(p)).progress;
  const cost = TRACKS.flatMap((u) => UPGRADES[u].prices).reduce((a, b) => a + b, 0);
  assert.ok(p.money > cost, `${p.money} of ${cost}`);
});

// Repairs

/** Puts everything away in a jumbled order, buying the cheapest thing there is at the end of each trip. */
function playThrough(shop: (p: Progress) => Progress) {
  const next = rng(3);
  const left = varieties.length;
  const order = [...varieties].map((v) => [next(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  let p = newGame();
  let hatAt = 1;
  let held = 0;
  order.forEach((v, n) => {
    if (isRound(v)) {
      // Never mind which one it was. They get put away one jar after another.
      const nth = inJars(p);
      const jar = Math.floor(nth / JARS.holds);
      p = award(payJar(p, jar, ROUNDS[jar], (nth % JARS.holds) + 1).progress).progress;
    } else {
      const [slot] = best(p, v);
      p = award(pay(p, slot, v, p.counts[slot] + 1, 1).progress).progress;
    }
    if (++held < valueOf(p, 'capacity') && n < left - 1) return;
    held = 0;
    for (let was = null as Progress | null; was !== p;) [was, p] = [p, shop(p)];
    if (p.hat) hatAt = Math.min(hatAt, n / left);
  });
  return { p, hatAt };
}
const cheapest = (p: Progress): Progress => {
  const track = TRACKS.filter((u) => priceOf(p, u) !== null && !(LOCKED.has(u) && !p.bowl)).sort((a, b) => priceOf(p, a)! - priceOf(p, b)!)[0];
  const job = [...repairsLeft(p)].sort((a, b) => a.price - b.price)[0];
  if (!track && !job) return buyHat(p);
  return !job || (track && priceOf(p, track)! <= job.price) ? buy(p, track) : fix(p, job.id);
};

test('repairs are paid for once, make everything pay more, and Gary comes back in order', () => {
  let p: Progress = { ...newGame(), money: REPAIRS[0].price - 1 };
  assert.equal(fix(p, REPAIRS[0].id), p, 'fixed on credit');
  p = { ...p, money: 1e5 };
  assert.equal(fix(p, 'gary3'), p, 'a head with nothing under it');
  assert.equal(buyHat(p), p, 'a hat with no head under it');
  assert.equal(repairsLeft(p).filter((job) => job.id.startsWith('gary')).length, 1);
  let last = rates(p);
  assert.deepEqual(last, { piece: MONEY.piece, slot: MONEY.slot });
  while (repairsLeft(p).length) {
    const [job] = repairsLeft(p);
    const before = p.money;
    p = fix(p, job.id);
    assert.equal(before - p.money, job.price);
    assert.equal(fix(p, job.id), p, 'paid for twice');
    const now = rates(p);
    assert.ok(now.slot > last.slot && now.piece >= last.piece, job.id);
    last = now;
  }
  assert.equal(p.fixed.length, REPAIRS.length);
  assert.equal(last.piece, MONEY.piece + 5, 'five stars');
  const bar = VARIETIES.findIndex((v) => v.kind.id === 'bar');
  assert.equal(pay(p, homes(p, bar)[0], bar, 1, 1).money, last.piece + MONEY.claim);
  // The hat does nothing.
  assert.ok(canBuyHat(p));
  const hatted = buyHat(p);
  assert.equal(p.money - hatted.money, HAT.price);
  assert.deepEqual(rates(hatted), last);
  assert.equal(buyHat(hatted), hatted);
});

test('there is money for the hat before the end, but not much before', () => {
  const { p, hatAt } = playThrough(cheapest);
  assert.ok(p.hat && allDone(p));
  assert.ok(hatAt > 0.85 && hatAt < 0.99, `the hat came ${Math.round(hatAt * 100)}% of the way in`);
});

test('nobody is left with half a bear, whatever they spent their money on', () => {
  const { p } = playThrough((q) => TRACKS.reduce(buy, q));
  assert.equal(p.fixed.length, 0);
  let paid = insured(p);
  assert.ok(paid.money > p.money);
  assert.equal(insured(paid), paid, 'it only pays what is missing');
  while (repairsLeft(paid).length) paid = insured(fix(paid, repairsLeft(paid)[0].id));
  paid = buyHat(paid);
  assert.ok(paid.hat && paid.money === 0);
  const early = { ...newGame(), money: 5 };
  assert.equal(insured(early), early, 'not before the store is full');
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
  let p: Progress = { ...newGame(), money: UPGRADES.speed.prices[0] - 1, bowl: true };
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
const jars = newGame().jars;
const jarred = newGame().jarred;
[jars[0], jars[4], jars[7]] = [ROUNDS[8], ROUNDS[1], ROUNDS[3]];
[jarred[0], jarred[4], jarred[7]] = [120, 41, 3];
const toJar = [...jarred];
const where = varieties.map((v, i) => {
  if (!isRound(v)) return mine.includes(v) ? SHELVED : i < 12 ? HELD : 0;
  const jar = jars.indexOf(v);
  return jar >= 0 && toJar[jar]-- > 0 ? SHELVED : i > STORE_COUNT - 9 ? HELD : 0;
});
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
  money: 1234, levels: { speed: 1, reach: 6, capacity: 7, magnet: 2, radar: 0, reveal: 1, summon: 3, tidy: 2, compass: 1, scoop: 2, split: 1 }, fixed: ['floor', 'gary1', 'door', 'mural', 'gary2', 'gary3'], hat: true, claims,
  counts, jars, jarred, bowl: true,
  tally: { grabbed: 300, walked: 4321, tipped: 2, pulled: 60, revealed: 7, summoned: 41, haul: 12, streak: 44, run: 3, wrong: 89, splits: 5 },
  paid: [0, 1, 2, 8, 67], seconds: 4567,
};

/** The same game before there were jars or repairs, when all there was went on the racks. */
const before: Progress = {
  ...progress, fixed: [], hat: false, levels: { ...progress.levels, scoop: 0, split: 0 }, tally: { ...progress.tally, splits: 0 },
  jars: newGame().jars, jarred: newGame().jarred, bowl: false,
};
/** That, as a code from back then. */
const OLD_CODE = 'AFTERSHOCK3-9xgAAATSAAAR1wAAASwAABDhAAAAAgAAADwAAAAHAAAAKQAAAAwAAAAsAAAAAwAAAFkBBgcCAAEDAgH/////////////////////////////////KCgoKCj/////////////////EREREf//////////////////////////////////////////////////AAAAAP//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////AAAAAAAAAAAAAAAAYGZmAAAAAAAAwMwMAAAAAAAAAAAAAAAAAAAAAAAAoKoKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAQAAAAAAAAgAAAAAAAAAAAAIAiAAAAAAgAAAAgAEAAAgAAAAAABAAAAAAAAAAAAAAAAAAAAgAAQAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAQAEYAAAAABAAAAAAAIAAAAAAAAAAAAAAAAACAAgEAgAAAAAQAACAgAAAAAAAEAAAAEAAAQIBAAACAAAAAAAAAQAEAAABAABAAABAAAAAABABAAICAAEAAAAAAAAAQAACACAAQAggAgAAAAAAADrAAAAAAABAAAAAgCAAAAAAAAAAAAAQAIAIAAAAA0IABAAAACEAAAAAAAAAEAAAAgAAAQAAAAAAAAAAAAAAAAAEAAAAAAkAAABAABAAAAGAEAIAAAAIAAAAABAAABAAAAAAAAAAAAAAAIAAAAAABACBAAAAAAAAADAAABAAAAAQBAAAAAAAAAQgAAAAAAAAAAAABgAAACAAAAAEAACAAAAAAAAAAAAAAAAAAAEAAAABAAIAAAAAAAAAgAAEARAAAIAAgIAAAAAgAAIAQAAEAkAgAAAAAgAAAAAAAAAAAAAAAAAAAAAgAAABQA';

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
  assert.ok(code.length < 1450, String(code.length));
  const back = fromCode(` ${code.slice(0, 40)}\n${code.slice(40)} `)!;
  // A code does not know what order things were fixed in.
  const inOrder = REPAIRS.map((r) => r.id).filter((id) => progress.fixed.includes(id));
  assert.deepEqual(back.progress, { ...progress, fixed: inOrder });
  // Held pieces go back on the floor.
  assert.deepEqual(back.where, where.map((w) => (w === SHELVED ? SHELVED : 0)));
});

test('saves and codes from before there were repairs or jars keep their shelves, and the rest is still to do', () => {
  const poses = Float32Array.from({ length: STORE_COUNT * STRIDE }, (_, o) => (o % STRIDE < 3 ? Math.sin(o) * 9.9 : Math.cos(o)));
  const s = JSON.parse(write({ progress: before, where, poses, loose: false }));
  for (const key of ['fixed', 'hat', 'jars', 'jarred', 'bowl']) delete s[key];
  delete s.levels.scoop;
  delete s.levels.split;
  delete s.tally.splits;
  // It only knew about what goes on the racks.
  s.where = Buffer.from(where.slice(0, PACKED)).toString('base64');
  s.poses = Buffer.from(Buffer.from(s.poses, 'base64').subarray(0, PACKED * STRIDE * 2)).toString('base64');
  const back = read(JSON.stringify(s))!;
  assert.deepEqual(back.progress, before);
  assert.equal(back.where.length, STORE_COUNT);
  assert.ok(back.where.slice(PACKED).every((w) => w === 0));
  assert.equal(back.poses!.length, PACKED * STRIDE);
  assert.ok(back.loose, 'the jawbreakers land on whatever is there now');
  assert.deepEqual(fromCode(OLD_CODE)!.progress, before);
});

test('a save cannot have a hat on a bear with no head, or repairs that do not exist', () => {
  const s = JSON.parse(write({ progress, where, poses: null, loose: true }));
  s.fixed = ['floor', 'floor', 'moon', 'gary1', 'gary3'];
  const { progress: p } = read(JSON.stringify(s))!;
  assert.deepEqual(p.fixed, ['floor', 'gary1']);
  assert.equal(p.hat, false);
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
  // Every jawbreaker that is away is in a jar, whatever the save says about whose it was.
  s.jars = [99, -1, ROUNDS[1], ROUNDS[1]];
  s.bowl = false;
  const { progress: q } = read(JSON.stringify(s))!;
  assert.equal(inJars(q), 164);
  assert.equal(q.jarred[q.jars.indexOf(ROUNDS[8])], 120);
  assert.equal(q.jars[2], ROUNDS[1]);
  assert.ok(q.bowl);
});

test('a save from half way through the bowl is still half way through the bowl', () => {
  const p = jarUp(newGame(), 0, ROUNDS[6], 13).p;
  let left = 13;
  const w = varieties.map((v) => (v === ROUNDS[6] && left-- > 0 ? SHELVED : 0));
  assert.deepEqual(read(write({ progress: p, where: w, poses: null, loose: false }))!.progress, p);
  const back = fromCode(toCode(p, w))!;
  assert.deepEqual(back.progress, p);
  assert.deepEqual(back.where, w);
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
