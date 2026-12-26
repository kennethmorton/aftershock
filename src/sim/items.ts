// What is on the floor. Shapes, sizes and the mix, which copies the full store in docs/DESIGN.md
// so the draw calls and collider types here are the ones the real game will have.

import { SECTIONS, type Layout } from '../config.ts';

export type Shape =
  | { kind: 'box'; x: number; y: number; z: number }
  | { kind: 'capsule'; radius: number; half: number }
  | { kind: 'sphere'; radius: number };

export interface Kind {
  id: string;
  name: string;
  shape: Shape;
  /** Varieties of this kind. Each one is an InstancedMesh, so each one is a draw call. */
  varieties: number;
  /** Share of the full store's stock. */
  weight: number;
}

/** Box sizes are half-extents, in metres. Everything is oversized: 3 cm is about as small as a thumb and a solver can take. */
export const KINDS: Kind[] = [
  { id: 'bar', name: 'Bar', shape: { kind: 'box', x: 0.068, y: 0.015, z: 0.026 }, varieties: 10, weight: 600 },
  { id: 'gum', name: 'Gum', shape: { kind: 'box', x: 0.042, y: 0.015, z: 0.02 }, varieties: 8, weight: 600 },
  { id: 'gummies', name: 'Gummies', shape: { kind: 'box', x: 0.062, y: 0.018, z: 0.047 }, varieties: 8, weight: 600 },
  { id: 'taffy', name: 'Taffy', shape: { kind: 'capsule', radius: 0.017, half: 0.026 }, varieties: 10, weight: 800 },
  { id: 'sphere', name: 'Sphere', shape: { kind: 'sphere', radius: 0.018 }, varieties: 10, weight: 1200 },
];

export interface Variety {
  kind: Kind;
  /** Index within its kind. */
  index: number;
}

export const VARIETIES: Variety[] = KINDS.flatMap((kind) =>
  Array.from({ length: kind.varieties }, (_, index) => ({ kind, index })),
);

/** All invented. The spheres get theirs when they get jars. */
const NAMES: Record<string, string[]> = {
  bar: ['Rumbler', 'Crumbolt', 'Big Slab', 'Wobblox', 'Faultline', 'Nougatron', 'Caramagma', 'Thudge', 'Epicenter', 'Kaboomel'],
  gum: ['Chewdoo', 'Snapjaw', 'Blubble', 'Blort', 'Jawquake', 'Stretchum', 'Chomplet', 'Mintshock'],
  gummies: ['Wobblins', 'Gloopers', 'Squidgems', 'Quiverlings', 'Blobsters', 'Tremblers', 'Squishkin', 'Gelatoads'],
  taffy: ['Tugalong', 'Longpull', 'Dawdle', 'Twistle', 'Saltquake', 'Drawl', 'Taffeta', 'Lingerlong', 'Chewster', 'Pullover'],
};
export const varietyName = (v: number) => {
  const { kind, index } = VARIETIES[v];
  return NAMES[kind.id]?.[index] ?? `${kind.name} ${index + 1}`;
};

/** The section a variety is shelved in, or -1. */
export const sectionOf = (v: number) => SECTIONS.findIndex((s) => s.kind === VARIETIES[v].kind.id);
/** Pieces of a variety in the store: exactly what its slot holds. */
export const stockOf = (v: number) => {
  const s = SECTIONS[sectionOf(v)];
  return s ? s.across * s.high * s.deep : 0;
};
export const STORE_COUNT = VARIETIES.reduce((sum, _, v) => sum + stockOf(v), 0);

/** The colour of a sphere, 0 to 4. The two sphere candies share their five colours. */
export const sphereColour = (v: number) => VARIETIES[v].index % 5;

/** Half-extents of the box round a shape, in its own frame. */
export function extents(shape: Shape): [number, number, number] {
  switch (shape.kind) {
    case 'box': return [shape.x, shape.y, shape.z];
    case 'capsule': return [shape.radius, shape.half + shape.radius, shape.radius];
    case 'sphere': return [shape.radius, shape.radius, shape.radius];
  }
}

/** Small seeded generator (mulberry32). Same seed, same store. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which variety each item is: an index into VARIETIES. Fixed by the load, so nothing has to be sent. */
export function varietiesFor(count: number, layout: Layout = 'heaps'): Uint8Array {
  if (layout === 'store') return shuffled(VARIETIES.flatMap((_, v) => new Array<number>(stockOf(v)).fill(v)), count);
  const total = KINDS.reduce((sum, k) => sum + k.weight, 0);
  const out: number[] = [];
  let first = 0;
  let upTo = 0;
  for (const kind of KINDS) {
    upTo += kind.weight;
    const until = Math.round((count * upTo) / total);
    for (let n = 0; out.length < until; n++) out.push(first + (n % kind.varieties));
    first += kind.varieties;
  }
  return shuffled(out, count);
}

/** So every heap is a mix. */
function shuffled(out: number[], seed: number): Uint8Array {
  const random = rng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return Uint8Array.from(out);
}
