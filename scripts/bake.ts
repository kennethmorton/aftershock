// Drops every load with a fixed seed, waits for it to settle, and saves where things landed in
// public/bake/. The game then loads a store that is already wrecked. Run it again after changing
// item shapes, the mix, the heaps or the physics numbers.
//   node scripts/bake.ts              everything
//   node scripts/bake.ts pile 8000    just one
//   node scripts/bake.ts store        the game
import { writeFileSync } from 'node:fs';
import { COUNTS, LAYOUTS, PHYSICS, roomFor, type Layout } from '../src/config.ts';
import { PACKED, STORE_COUNT, varietiesFor } from '../src/sim/items.ts';
import { bakeName, hang, hangRound } from '../src/sim/stock.ts';
import { StoreWorld, initPhysics } from '../src/sim/world.ts';

const [onlyLayout, onlyCount] = process.argv.slice(2);
await initPhysics();
for (const layout of ['store', ...LAYOUTS] as Layout[]) {
  if (onlyLayout && layout !== onlyLayout) continue;
  for (const count of layout === 'store' ? [STORE_COUNT] : COUNTS) {
    if (onlyCount && count !== Number(onlyCount)) continue;
    const varieties = varietiesFor(count, layout);
    const drop = (stock: Uint8Array, from: Float32Array) => {
      const world = new StoreWorld(stock, from, { asleep: false, dormant: false, room: roomFor(layout) });
      let steps = 0;
      let quiet = 0;
      const limit = PHYSICS.hz * 40;
      while (steps < limit && quiet < 5) {
        world.step();
        steps++;
        quiet = world.stats.awake === 0 ? quiet + 1 : 0;
      }
      return { world, steps };
    };
    let { world, steps } = drop(layout === 'store' ? varieties.slice(0, PACKED) : varieties, hang(count, layout));
    if (layout === 'store') {
      // The jawbreakers come down on top of the rest, once that has landed.
      const lying = new Float32Array([...world.transforms, ...hangRound()]);
      world.free();
      ({ world, steps } = drop(varieties, lying));
    }
    let top = 0;
    let reach = 0;
    for (let i = 0; i < count; i++) {
      top = Math.max(top, world.transforms[i * 7 + 1]);
      reach = Math.max(reach, Math.hypot(world.transforms[i * 7], world.transforms[i * 7 + 2]));
    }
    writeFileSync(new URL(`../public/bake/${bakeName(count, layout)}`, import.meta.url), new Uint8Array(world.transforms.buffer));
    console.log(
      `${bakeName(count, layout).padEnd(16)} ${(steps / PHYSICS.hz).toFixed(1).padStart(5)} s to settle` +
      `  still awake ${world.stats.awake}  highest ${top.toFixed(2)} m  farthest ${reach.toFixed(1)} m  rescued ${world.rescued}`,
    );
    world.free();
  }
}
