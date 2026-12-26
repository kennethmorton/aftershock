// Where everything is lying. An item is seven floats: x y z, then a quaternion x y z w.
import { HEAP, REGISTER, SHELVES, SPILLS, STORE, WRECK, type Layout } from '../config.ts';
import { PACKED, ROUND, rng } from './items.ts';
import { toLocal, widthOf } from './shelf.ts';

export const STRIDE = 7;

/** Heap centres, nearest the middle of the room first, so the walk hits some at every count. */
export function heapCentres(heaps: number): [number, number][] {
  const all: [number, number][] = [];
  for (let c = 0; c < HEAP.columns; c++) {
    for (let r = 0; r < HEAP.rows; r++) {
      all.push([(c - (HEAP.columns - 1) / 2) * HEAP.spacing, (r - (HEAP.rows - 1) / 2) * HEAP.spacing]);
    }
  }
  if (heaps > all.length) throw new Error(`${heaps} heaps do not fit in the room`);
  return all.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || a[0] - b[0] || a[1] - b[1]).slice(0, heaps);
}

/** Items hung in the air above where they should land, for scripts/bake.ts to drop. In the store, only what goes on racks. */
export function hang(count: number, layout: Layout): Float32Array {
  if (layout === 'store') return hangStore(PACKED);
  const random = rng(count * 31 + (layout === 'pile' ? 7 : 0));
  const out = new Float32Array(count * STRIDE);
  const centres = layout === 'pile' ? [[0, 0]] : heapCentres(Math.ceil(count / HEAP.size));
  // A loose column on a jittered grid. No two items start overlapping, so nothing gets fired out of it.
  const cell = 0.15;
  const across = layout === 'pile' ? Math.max(4, Math.round(Math.cbrt(count) * 0.95)) : 4;
  const perLayer = across * across;
  for (let i = 0; i < count; i++) {
    const group = layout === 'pile' ? 0 : Math.floor(i / HEAP.size);
    const n = layout === 'pile' ? i : i % HEAP.size;
    const [cx, cz] = centres[group];
    const layer = Math.floor(n / perLayer);
    const gx = (n % perLayer) % across;
    const gz = Math.floor((n % perLayer) / across);
    const o = i * STRIDE;
    out[o] = cx + (gx - (across - 1) / 2) * cell + (random() - 0.5) * 0.01;
    out[o + 1] = 0.12 + layer * cell;
    out[o + 2] = cz + (gz - (across - 1) / 2) * cell + (random() - 0.5) * 0.01;
    tumble(random, out, o + 3);
  }
  return out;
}

/** Writes a uniformly random rotation. */
function tumble(random: () => number, out: Float32Array, o: number) {
  const u = random();
  const a = random() * Math.PI * 2;
  const b = random() * Math.PI * 2;
  out[o] = Math.sqrt(1 - u) * Math.sin(a);
  out[o + 1] = Math.sqrt(1 - u) * Math.cos(a);
  out[o + 2] = Math.sqrt(u) * Math.sin(b);
  out[o + 3] = Math.sqrt(u) * Math.cos(b);
}

/** Whether a circle on the store's floor is clear of the furniture, and of where people need to stand. */
function clear(x: number, z: number, r: number): boolean {
  const { halfX, halfZ, fixtures, start } = STORE;
  if (Math.abs(x) > halfX - r || Math.abs(z) > halfZ - r || Math.hypot(x - start.x, z - start.z) < r + 0.4) return false;
  if (Math.abs(x - REGISTER.x) < REGISTER.halfX + r && z > REGISTER.z - REGISTER.halfZ - 0.9 - r) return false;
  if (fixtures.some((f) => Math.hypot(Math.max(0, Math.abs(x - f.x) - f.halfX), Math.max(0, Math.abs(z - f.z) - f.halfZ)) < r)) return false;
  return !SHELVES.some((s) => {
    const [across, out] = toLocal(s, x, z);
    return Math.abs(across) < widthOf(s) / 2 + 0.1 + r && out > -0.3 && out < 0.25 + r;
  });
}

/** Heaps of a bit of everything all over the store, and the rest strewn between them. */
function hangStore(count: number): Float32Array {
  const random = rng(count * 31 + 3);
  const out = new Float32Array(count * STRIDE);
  const places: [number, number][] = [];
  for (let x = -STORE.halfX + 0.9; x < STORE.halfX; x += WRECK.spacing) {
    for (let z = -STORE.halfZ + 0.9; z < STORE.halfZ; z += WRECK.spacing) {
      const at: [number, number] = [x + (random() - 0.5) * 0.4, z + (random() - 0.5) * 0.4];
      if (clear(...at, 0.5)) places.push(at);
    }
  }
  if (places.length < WRECK.heaps) throw new Error(`Only ${places.length} heaps fit in the store`);
  // Leaves out a random few, so there are gaps to walk through.
  const heaps = places.map((at) => ({ at, order: random() })).sort((a, b) => a.order - b.order).slice(0, WRECK.heaps).map((h) => h.at);
  const strewn: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const o = i * STRIDE;
    const heap = heaps[Math.floor(i / WRECK.perHeap)];
    if (heap) {
      const n = i % WRECK.perHeap;
      out[o] = heap[0] + ((n % 4) - 1.5) * 0.15 + (random() - 0.5) * 0.01;
      out[o + 1] = 0.12 + Math.floor(n / 16) * 0.15;
      out[o + 2] = heap[1] + ((Math.floor(n / 4) % 4) - 1.5) * 0.15 + (random() - 0.5) * 0.01;
    } else {
      let x = 0;
      let z = 0;
      do {
        x = (random() * 2 - 1) * STORE.halfX;
        z = (random() * 2 - 1) * STORE.halfZ;
      } while (
        !clear(x, z, 0.12) || heaps.some(([hx, hz]) => Math.hypot(x - hx, z - hz) < 0.5)
        || strewn.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 0.18)
      );
      strewn.push([x, z]);
      out[o] = x;
      out[o + 1] = 0.15;
      out[o + 2] = z;
    }
    tumble(random, out, o + 3);
  }
  return out;
}

/** The jawbreakers, hung over the three places where they were spilled. They go in after the rest has settled. */
export function hangRound(): Float32Array {
  const random = rng(77);
  const out = new Float32Array(ROUND * STRIDE);
  for (let i = 0; i < ROUND; i++) {
    const [x, z] = SPILLS.at[Math.floor(i / SPILLS.size)];
    const n = i % SPILLS.size;
    // Evenly spread, but for a bit of jitter that is too small to make two overlap.
    const r = SPILLS.radius * Math.sqrt((n + 0.5) / SPILLS.size);
    out[i * STRIDE] = x + r * Math.cos(n * 2.39996) + (random() - 0.5) * 0.06;
    out[i * STRIDE + 1] = 0.5 + random() * 0.4;
    out[i * STRIDE + 2] = z + r * Math.sin(n * 2.39996) + (random() - 0.5) * 0.06;
    tumble(random, out, i * STRIDE + 3);
  }
  return out;
}

export const bakeName = (count: number, layout: Layout) => `${layout}-${count}.bin`;
