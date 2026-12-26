// The shelves: where every piece goes, and which slot a point on one belongs to. A shelf has its own
// directions: x along it, y up, and z out of its front. No DOM and no physics in here.
import { SECTIONS, SHELF, type Section } from '../config.ts';
import { VARIETIES, extents, sectionOf } from './items.ts';

type Vec = [number, number, number];

/** From the shelf's own directions to the store's. */
export function toWorld(s: Section, [x, y, z]: Vec): Vec {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [s.x + x * cos + z * sin, y, s.z - x * sin + z * cos];
}
/** A place on the floor, as how far along the shelf it is and how far out in front. */
export function toLocal(s: Section, x: number, z: number): [number, number] {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  return [(x - s.x) * cos - (z - s.z) * sin, (x - s.x) * sin + (z - s.z) * cos];
}

/** Half the size of a piece as it stands on the shelf: along it, up, and into it. */
export function standing(variety: number): Vec {
  const { shape } = VARIETIES[variety].kind;
  const [x, y, z] = extents(shape);
  return shape.kind === 'capsule' ? [y, x, z] : [x, z, y];
}

/** Turned so the printed face looks out of a shelf that faces +z, right way up. A quaternion. */
export function upright(variety: number): [number, number, number, number] {
  return VARIETIES[variety].kind.shape.kind === 'capsule'
    ? [0, 0, Math.SQRT1_2, Math.SQRT1_2]
    : [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
}
/** The same, turned with the shelf the variety belongs to. */
export function facing(variety: number): [number, number, number, number] {
  const { yaw } = SECTIONS[sectionOf(variety)];
  const s = Math.sin(yaw / 2);
  const c = Math.cos(yaw / 2);
  const [x, y, z, w] = upright(variety);
  return [c * x + s * z, c * y + s * w, c * z - s * x, c * w - s * y];
}

export const slotWidth = (s: Section) => SHELF.width / s.columns;
/** Pieces in one full face of a slot: the design doc's row. */
export const rowOf = (s: Section) => s.across * s.high;
/** The varieties a section takes, in slot order: along the top board, then the bottom one. */
export const slotsOf = (section: number) =>
  VARIETIES.flatMap((_, v) => (sectionOf(v) === section ? [v] : []));

/** The middle of a slot along its shelf, and the height of its board. */
export function slotPlace(variety: number): { x: number; board: number } {
  const s = SECTIONS[sectionOf(variety)];
  const { index } = VARIETIES[variety];
  return {
    x: ((index % s.columns) - (s.columns - 1) / 2) * slotWidth(s),
    board: SHELF.boards[Math.floor(index / s.columns)],
  };
}

/** Where the nth piece of a variety goes, in the store. The back row fills first, from the bottom up. */
export function spot(variety: number, n: number): Vec {
  const s = SECTIONS[sectionOf(variety)];
  const { x, board } = slotPlace(variety);
  const [wide, tall, thick] = standing(variety);
  const row = rowOf(s);
  const face = Math.floor(n / row);
  const column = n % s.across;
  // Spread along the slot a little, but never so far that it stops looking like a stack.
  const pitch = Math.min(wide * 2 + 0.012, (slotWidth(s) - 0.012) / s.across);
  return toWorld(s, [
    x + (column - (s.across - 1) / 2) * pitch,
    board + tall + Math.floor((n % row) / s.across) * (tall * 2 + 0.0008),
    -0.02 - (s.deep - 1 - face) * (thick * 2 + 0.004) - thick,
  ]);
}

/** The variety whose slot a point on the front of a shelf means, or -1. Generous: thumbs are fat. */
export function slotAt(section: number, x: number, y: number): number {
  const s = SECTIONS[section];
  const [top, bottom] = SHELF.boards;
  if (y < bottom - 0.17 || y > top + 0.45) return -1;
  const column = Math.floor(x / slotWidth(s) + s.columns / 2);
  if (column < 0 || column >= s.columns) return -1;
  return slotsOf(section)[column + (y < top - 0.1 ? s.columns : 0)] ?? -1;
}
