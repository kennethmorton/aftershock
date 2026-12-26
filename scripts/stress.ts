// The benchmark walk without a screen: physics cost only, on this machine. For comparing changes to
// the simulation. It says nothing about a phone, so do not pick the object budget from it.
//   npm run stress                          every count and layout, zones off and on
//   npm run stress -- pile 8000 on          just one
import { readFileSync } from 'node:fs';
import { COUNTS, LAYOUTS, PHYSICS, WALK } from '../src/config.ts';
import { varietiesFor } from '../src/sim/items.ts';
import { bakeName } from '../src/sim/stock.ts';
import { StoreWorld, initPhysics } from '../src/sim/world.ts';
import { mean, percentile } from '../src/view/meter.ts';

const [onlyLayout, onlyCount, onlyZones] = process.argv.slice(2);
await initPhysics();
if (!onlyLayout) console.log('zones  layout  items  step ms    p95    max  bodies  awake   max  rescued  highest');
for (const zones of ['off', 'on']) {
  if (onlyZones && zones !== onlyZones) continue;
  for (const layout of LAYOUTS) {
    if (onlyLayout && layout !== onlyLayout) continue;
    for (const count of COUNTS) {
      if (onlyCount && count !== Number(onlyCount)) continue;
      const file = readFileSync(new URL(`../public/bake/${bakeName(count, layout)}`, import.meta.url));
      const start = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
      const world = new StoreWorld(varietiesFor(count), start, { asleep: true, dormant: zones === 'on' });
      world.step();
      for (let i = 0; i < WALK.warmup * PHYSICS.hz; i++) world.step();
      world.startWalk();
      const ms: number[] = [];
      const awake: number[] = [];
      let bodies = 0;
      let top = 0;
      while (!world.walkDone) {
        const from = performance.now();
        world.step();
        ms.push(performance.now() - from);
        awake.push(world.stats.awake);
        bodies = Math.max(bodies, world.stats.bodies);
        for (let k = 0; k < world.movedCount; k++) top = Math.max(top, world.transforms[world.moved[k] * 7 + 1]);
      }
      console.log(
        [zones.padEnd(5), layout.padEnd(6), String(count).padStart(6), mean(ms).toFixed(2).padStart(8),
          percentile(ms, 0.95).toFixed(1).padStart(6), percentile(ms, 1).toFixed(1).padStart(6), String(bodies).padStart(7),
          mean(awake).toFixed(0).padStart(6), String(Math.max(...awake)).padStart(5), String(world.rescued).padStart(8),
          top.toFixed(2).padStart(8)].join(' '),
      );
      world.free();
    }
  }
}
