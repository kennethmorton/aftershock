// The shelf unit: where every piece goes, and which slot a point on it belongs to. It stands against
// the far wall and faces +z. No DOM and no physics in here.
import { SHELF } from '../config.ts';
import { VARIETIES, extents } from './items.ts';

const [LONG, THICK, TALL] = extents(VARIETIES[SHELF.varieties[0]].kind.shape);

export const SLOTS = SHELF.varieties.length;
/** Pieces in one full face of a slot: the design doc's row. */
export const ROW = SHELF.across * SHELF.high;
export const PER_SLOT = ROW * SHELF.deep;

/** Turned so the printed face looks out of the shelf, right way up. A quaternion. */
export const FACING: [number, number, number, number] = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];

export const slotX = (slot: number) => SHELF.x + (slot - (SLOTS - 1) / 2) * SHELF.slotWidth;

/** Where the nth piece of a slot goes. The back face fills first, each from the bottom up. */
export function spot(slot: number, n: number): [number, number, number] {
  const face = Math.floor(n / ROW);
  const row = Math.floor((n % ROW) / SHELF.across);
  const column = n % SHELF.across;
  return [
    slotX(slot) + (column - (SHELF.across - 1) / 2) * (LONG * 2 + 0.005),
    SHELF.board + TALL + row * (TALL * 2 + 0.0008),
    SHELF.front - 0.02 - (SHELF.deep - 1 - face) * (THICK * 2 + 0.004) - THICK,
  ];
}

/** The slot a point on the front of the shelf means, or -1. Generous above and below: thumbs are fat. */
export function slotAt(x: number, y: number): number {
  if (y < SHELF.board - 0.17 || y > SHELF.board + 0.5) return -1;
  const slot = Math.floor((x - SHELF.x) / SHELF.slotWidth + SLOTS / 2);
  return slot >= 0 && slot < SLOTS ? slot : -1;
}
