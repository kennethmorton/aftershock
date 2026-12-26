// Where everything is lying. An item is seven floats: x y z, then a quaternion x y z w.
import { HEAP, type Layout } from '../config.ts';
import { rng } from './items.ts';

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

/** Items hung in the air above where they should land, for scripts/bake.ts to drop. */
export function hang(count: number, layout: Layout): Float32Array {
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
    // A uniformly random rotation.
    const u = random();
    const a = random() * Math.PI * 2;
    const b = random() * Math.PI * 2;
    out[o + 3] = Math.sqrt(1 - u) * Math.sin(a);
    out[o + 4] = Math.sqrt(1 - u) * Math.cos(a);
    out[o + 5] = Math.sqrt(u) * Math.sin(b);
    out[o + 6] = Math.sqrt(u) * Math.cos(b);
  }
  return out;
}

export const bakeName = (count: number, layout: Layout) => `${layout}-${count}.bin`;
