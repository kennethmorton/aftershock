// Runs the physics off the main thread at a fixed 60 Hz and posts back only what moved.
import { PHYSICS, roomFor } from '../config.ts';
import { readBake } from './bakes.ts';
import { Hands } from './hands.ts';
import { varietiesFor } from './items.ts';
import { MOVED_STRIDE, type FromWorker, type Load, type ToWorker, type Tuning } from './protocol.ts';
import { STRIDE, bakeName } from './stock.ts';
import { StoreWorld, initPhysics } from './world.ts';

const post = (message: FromWorker, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

const STEP_MS = 1000 / PHYSICS.hz;
/** The longest a saved store gets to settle while it loads. */
const SETTLE_STEPS = 240;

let world: StoreWorld | null = null;
let hands: Hands | null = null;
let run = 0;
let step = 0;
let paused = false;
let due = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let spare: ArrayBuffer[] = [];
const baked = new Map<string, Float32Array>();

async function bake(load: Load): Promise<Float32Array> {
  const name = bakeName(load.count, load.layout);
  const have = baked.get(name);
  if (have) return have;
  const data = await readBake(name);
  if (data.byteLength !== load.count * STRIDE * 4) throw new Error(`Could not load ${name}`);
  const transforms = new Float32Array(data);
  baked.set(name, transforms);
  return transforms;
}

function tune({ speed, capacity, reach, pull, call, cup, scoop, split }: Tuning) {
  if (!world || !hands) return;
  world.speed = speed;
  Object.assign(hands, { capacity, reach, pull, call, cupSize: cup, scoopful: scoop, finesse: split });
}

async function load(message: Extract<ToWorker, { type: 'load' }>) {
  run = message.run;
  clearTimeout(timer);
  world?.free();
  world = hands = null;
  try {
    const [start] = await Promise.all([bake(message), initPhysics()]);
    if (run !== message.run) return; // Something else was asked for meanwhile.
    const varieties = varietiesFor(message.count, message.layout);
    const { restore } = message;
    const loose = !!restore?.loose;
    // Whatever a save does not know about is where the earthquake left it.
    const poses = start.slice();
    if (restore?.poses) poses.set(restore.poses);
    world = new StoreWorld(varieties, poses, {
      asleep: !loose, dormant: message.dormant && !loose, room: roomFor(message.layout),
      away: restore && ((i) => restore.where[i] !== 0),
    });
    hands = new Hands(world, varieties);
    tune(message.tuning);
    if (restore) hands.restore(restore);
    if (loose) {
      for (let n = 0; n < SETTLE_STEPS && (n < 5 || world.stats.awake); n++) world.step();
      world.dormant = message.dormant;
    }
    // The first step sorts every new body into the broad phase. That is loading, not playing.
    world.step();
    spare = [];
    step = 0;
    const transforms = world.transforms.slice();
    post({ type: 'loaded', run, transforms }, [transforms.buffer as ArrayBuffer]);
    due = performance.now();
    tick();
  } catch (error) {
    post({ type: 'failed', run: message.run, message: error instanceof Error ? error.message : String(error) });
  }
}

function tick() {
  clearTimeout(timer);
  if (!world || paused) return;
  for (let n = 0; n < PHYSICS.maxCatchUp && performance.now() >= due; n++) {
    stepOnce(world);
    due += STEP_MS;
  }
  const now = performance.now();
  // Too slow to keep up: let the game run slow rather than spiral.
  if (now > due + STEP_MS) due = now;
  timer = setTimeout(tick, Math.max(0, due - now));
}

function stepOnce(w: StoreWorld) {
  const from = performance.now();
  hands?.step();
  w.step();
  const buffer = spare.pop() ?? new ArrayBuffer(w.count * MOVED_STRIDE * 4);
  const out = new Float32Array(buffer);
  for (let k = 0, o = 0; k < w.movedCount; k++, o += MOVED_STRIDE) {
    const i = w.moved[k];
    out[o] = i;
    const t = i * STRIDE;
    for (let j = 0; j < STRIDE; j++) out[o + 1 + j] = w.transforms[t + j];
  }
  const ms = performance.now() - from;
  post(
    {
      type: 'step', run, step: ++step, buffer, moved: w.movedCount, x: w.player.x, z: w.player.z,
      ms, bodies: w.stats.bodies, awake: w.stats.awake, walkDone: w.walkDone,
      ...(hands?.basketChanged && { basket: [...hands.basket] }),
      ...(hands?.cupChanged && { cup: [...hands.cup] }),
    },
    [buffer],
  );
  if (!hands) return;
  hands.basketChanged = hands.cupChanged = false;
  for (const one of hands.poured.splice(0)) post({ type: 'poured', run, ...one });
  for (const piece of hands.placed.splice(0)) post({ type: 'placed', run, ...piece });
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  switch (data.type) {
    case 'load':
      void load(data);
      break;
    case 'input':
      if (world) {
        world.wish.x = data.x;
        world.wish.z = data.z;
      }
      break;
    case 'dormant':
      if (world) world.dormant = data.on;
      break;
    case 'walk':
      world?.startWalk();
      break;
    case 'tune':
      tune(data.tuning);
      break;
    case 'grab':
      hands?.grab(data.item);
      break;
    case 'put':
      hands?.put(data.item, data.x, data.y, data.z);
      break;
    case 'tip':
      hands?.tip(data.x, data.z, data.only);
      break;
    case 'shelve':
      hands?.shelve(data.item, data.slot, data.from);
      break;
    case 'scoop':
      if (hands) post({ type: 'cast', run, power: 'scoop', count: hands.scoop(data.x, data.z) });
      break;
    case 'pour':
      hands?.pour(data.jar, data.variety);
      break;
    case 'spill':
      hands?.spill(data.x, data.z);
      break;
    case 'power': {
      if (!hands) break;
      const { power, target, x, z } = data;
      const count =
        power === 'magnet' ? hands.magnet(x, z)
        : power === 'split' ? hands.split(x, z)
        : target === null ? 0 : hands.summon(target);
      post({ type: 'cast', run, power, count });
      break;
    }
    case 'pause':
      paused = data.on;
      due = performance.now();
      tick();
      break;
    case 'recycle':
      if (world && data.buffer.byteLength === world.count * MOVED_STRIDE * 4 && spare.length < 8) spare.push(data.buffer);
      break;
  }
};
