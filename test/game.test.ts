import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COINS, SECTIONS, UPGRADES, type Upgrade } from '../src/config.ts';
import { HELD, SHELVED, allDone, buy, fromCode, isDone, newGame, pay, read, stockIn, toCode, valueOf, write } from '../src/game.ts';
import { STORE_COUNT, sectionOf, stockOf, varietiesFor } from '../src/sim/items.ts';
import { rowOf, slotsOf } from '../src/sim/shelf.ts';
import { STRIDE } from '../src/sim/stock.ts';

const varieties = varietiesFor(STORE_COUNT, 'store');

test('a section pays for every piece, row, slot and itself', () => {
  for (const [section, s] of SECTIONS.entries()) {
    let p = newGame();
    const ends: string[] = [];
    for (const v of slotsOf(section)) for (let n = 1; n <= stockOf(v); n++) {
      const paid = pay(p, v, n);
      p = paid.progress;
      ends.push(paid.finished);
    }
    const pieces = stockIn(section);
    const slots = slotsOf(section).length;
    assert.equal(p.coins, pieces * COINS.piece + (pieces / rowOf(s)) * COINS.row + slots * COINS.slot + COINS.section);
    assert.equal(ends.at(-1), 'section');
    assert.equal(ends.filter((e) => e === 'section').length, 1);
    assert.ok(isDone(p, section) && !allDone(p));
  }
});

test('upgrades cost what they say, and stop at the top', () => {
  let p = { ...newGame(), coins: 24 };
  assert.equal(buy(p, 'speed'), p, 'bought on credit');
  p = { ...p, coins: 1e4 };
  for (const u of Object.keys(UPGRADES) as Upgrade[]) {
    const before = p.coins;
    for (let i = 0; i < 5; i++) p = buy(p, u);
    assert.equal(before - p.coins, UPGRADES[u].prices.reduce((a, b) => a + b, 0));
    assert.equal(valueOf(p, u), UPGRADES[u].values[3]);
  }
  const all = (Object.keys(UPGRADES) as Upgrade[]).flatMap((u) => UPGRADES[u].prices);
  assert.equal(Math.min(...all), UPGRADES.speed.prices[0], 'the first speed upgrade should be the cheapest thing there is');
});

const where = varieties.map((v, i) => (v < 3 ? SHELVED : i < 12 ? HELD : 0));
const progress = {
  ...newGame(), coins: 1234, levels: { speed: 1, capacity: 3, radar: 2 }, section: 2, seconds: 4567, wrong: 89,
  shelf: newGame().shelf.map((_, v) => (v < 3 ? stockOf(v) : 0)),
};

test('a save comes back as it was', () => {
  const poses = Float32Array.from({ length: STORE_COUNT * STRIDE }, (_, o) => (o % STRIDE < 3 ? Math.sin(o) * 8.9 : Math.cos(o)));
  const text = write({ progress, where, poses, loose: true });
  assert.ok(text.length < 100_000, String(text.length));
  const back = read(text)!;
  assert.deepEqual(back.progress, progress);
  assert.deepEqual(back.where, where);
  assert.equal(back.loose, true);
  for (let o = 0; o < poses.length; o++) if (!where[Math.floor(o / STRIDE)]) assert.ok(Math.abs(back.poses![o] - poses[o]) < 0.0005);
});

test('a save code comes back, is short, and does not mind being wrapped', () => {
  const code = toCode(progress, where);
  assert.ok(code.length < 500, String(code.length));
  const back = fromCode(` ${code.slice(0, 40)}\n${code.slice(40)} `)!;
  assert.deepEqual(back.progress, progress);
  // Held pieces go back on the floor.
  assert.deepEqual(back.where, where.map((w) => (w === SHELVED ? SHELVED : 0)));
  assert.equal(sectionOf(0), 0);
});

test('rubbish is turned away', () => {
  const code = toCode(progress, where);
  for (const bad of ['', 'hello', code.slice(0, -4), code.replace(/A/, 'B').replace(/K1-./, 'K1-9')]) assert.equal(fromCode(bad), null, bad.slice(0, 20));
  for (const bad of [null, '', '{}', 'null', '{"version":1}', '{"version":1,"where":"AAAA"}', '[1']) assert.equal(read(bad), null);
});
