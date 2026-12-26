// The shelves: every slot has a number, and this knows where it is and where each piece in it goes.
// Which variety a slot takes is up to the player. See game.ts. A shelf has its own directions: x along
// it, y up, and z out of its front. No DOM and no physics in here.
import { SHELF, SHELVES, STACK, type Shelf } from '../config.ts';
import { KINDS, VARIETIES, extents } from './items.ts';

type Vec = [number, number, number];

/** From the shelf's own directions to the store's. */
export function toWorld(s: Shelf, [x, y, z]: Vec): Vec {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + x * cos + z * sin, y, s.z - x * sin + z * cos];
}
/** A place on the floor, as how far along the shelf it is and how far out in front. */
export function toLocal(s: Shelf, x: number, z: number): [number, number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [(x - s.x) * cos - (z - s.z) * sin, (x - s.x) * sin + (z - s.z) * cos];
}

export const widthOf = (s: Shelf) => s.columns * SHELF.slotWidth;
/** Every slot in the store: along a shelf's top board, along its bottom one, then the next shelf. */
export const SLOTS = SHELVES.flatMap((s, shelf) =>
  Array.from({ length: s.columns * SHELF.boards.length }, (_, n) => ({
    shelf, x: ((n % s.columns) - (s.columns - 1) / 2) * SHELF.slotWidth, board: SHELF.boards[Math.floor(n / s.columns)],
  })));
export const slotsOf = (shelf: number) => SLOTS.flatMap((s, slot) => (s.shelf === shelf ? [slot] : []));
export const kindAt = (slot: number) => SHELVES[SLOTS[slot].shelf].kind;
const FIRST = SHELVES.map((_, shelf) => SLOTS.findIndex((s) => s.shelf === shelf));

/** Pieces in one full face of a slot: the design doc's row. */
export const rowOf = (kind: string) => STACK[kind].across * STACK[kind].high;

/** Half the size of a kind's pieces as they stand on the shelf: along it, up, and into it. */
export function standing(kind: string): Vec {
  const { shape } = KINDS.find((k) => k.id === kind)!;
  const [x, y, z] = extents(shape);
  return shape.kind === 'capsule' ? [y, x, z] : [x, z, y];
}

/** Turned so the printed face looks out of a shelf that faces +z, right way up. A quaternion. */
export function upright(variety: number): [number, number, number, number] {
  return VARIETIES[variety].kind.shape.kind === 'capsule'
    ? [0, 0, Math.SQRT1_2, Math.SQRT1_2]
    : [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
}
/** The same, turned with the shelf that a slot is on. */
export function facing(variety: number, slot: number): [number, number, number, number] {
  const { yaw } = SHELVES[SLOTS[slot].shelf];
  const s = Math.sin(yaw / 2);
  const c = Math.cos(yaw / 2);
  const [x, y, z, w] = upright(variety);
  return [c * x + s * z, c * y + s * w, c * z - s * x, c * w - s * y];
}

/** Where the nth piece in a slot goes, in the store. The back row fills first, from the bottom up. */
export function spot(slot: number, n: number): Vec {
  const { shelf, x, board } = SLOTS[slot];
  const { kind } = SHELVES[shelf];
  const { across, deep } = STACK[kind];
  const [wide, tall, thick] = standing(kind);
  const row = rowOf(kind);
  // Spread along the slot a little, but never so far that it stops looking like a stack.
  const pitch = Math.min(wide * 2 + 0.012, (SHELF.slotWidth - 0.012) / across);
  return toWorld(SHELVES[shelf], [
    x + ((n % across) - (across - 1) / 2) * pitch,
    board + tall + Math.floor((n % row) / across) * (tall * 2 + 0.0008),
    -0.02 - (deep - 1 - Math.floor(n / row)) * (thick * 2 + 0.004) - thick,
  ]);
}

/** The slot a point on the front of a shelf means, or -1. Generous: thumbs are fat. */
export function slotAt(shelf: number, x: number, y: number): number {
  const s = SHELVES[shelf];
  const [top, bottom] = SHELF.boards;
  if (y < bottom - 0.17 || y > top + 0.45) return -1;
  const column = Math.floor(x / SHELF.slotWidth + s.columns / 2);
  if (column < 0 || column >= s.columns) return -1;
  return FIRST[shelf] + column + (y < top - 0.1 ? s.columns : 0);
}
