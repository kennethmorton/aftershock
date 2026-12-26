// What the page and the physics worker say to each other.
import type { Layout, Power } from '../config.ts';

export interface Load {
  count: number;
  layout: Layout;
  dormant: boolean;
}

/** A game to pick up from. */
export interface Restore {
  /** HELD, SHELVED or neither, for every item. */
  where: Uint8Array;
  /** The variety each slot belongs to, or -1. */
  claims: number[];
  /** Pieces in each slot. */
  counts: number[];
  /** The variety in each jar, or -1, how many are in it, and whether the bowl has been filled. Until it has, the first jar is the bowl. */
  jars: number[];
  jarred: number[];
  bowl: boolean;
  /** Where things were lying, or null for where the earthquake left them. Shorter if it is from before there were jawbreakers. */
  poses: Float32Array | null;
  /** Something was moving, or has gone from under something else, so it all has to settle first. */
  loose: boolean;
}

/** What the player's upgrades come to. */
export interface Tuning {
  speed: number;
  capacity: number;
  reach: number;
  /** Pieces the magnet takes at once. */
  pull: number;
  /** Pieces that come when called. */
  call: number;
  /** Jawbreakers the cup holds. With none, they go in the basket like everything else. */
  cup: number;
  /** Jawbreakers the scoop takes at once. */
  scoop: number;
  /** What Split sorts by: 1 is colour, 2 is candy too. */
  split: number;
}

export type ToWorker =
  | ({ type: 'load'; run: number; tuning: Tuning; restore?: Restore } & Load)
  /** The player has bought something. */
  | { type: 'tune'; tuning: Tuning }
  | { type: 'input'; x: number; z: number }
  | { type: 'dormant'; on: boolean }
  | { type: 'walk' }
  | { type: 'grab'; item: number }
  /** Puts one held item on a surface at a place. */
  | { type: 'put'; item: number; x: number; y: number; z: number }
  /** `only` leaves the rest in the basket. */
  | { type: 'tip'; x: number; z: number; only?: number[] }
  /** Puts a held item in a slot, setting off from a place. */
  | { type: 'shelve'; item: number; slot: number; from: [number, number, number] }
  /** Fills the cup from around a place. */
  | { type: 'scoop'; x: number; z: number }
  /** Tips the cup into a jar. What is not `variety`, or does not fit, ends up on the floor. */
  | { type: 'pour'; jar: number; variety: number }
  /** Tips the cup out on to the floor. */
  | { type: 'spill'; x: number; z: number }
  /** Reveal is only drawing, so it never comes here. `target` is a variety. */
  | { type: 'power'; power: Exclude<Power, 'reveal'>; target: number | null; x: number; z: number }
  | { type: 'pause'; on: boolean }
  /** A spent buffer going home, so stepping never allocates. */
  | { type: 'recycle'; buffer: ArrayBuffer };

/** Floats per moved item in a step: its index, then its transform. */
export const MOVED_STRIDE = 8;

export interface StepMessage {
  type: 'step';
  run: number;
  step: number;
  /** Only the items that moved, MOVED_STRIDE floats each. Transferred, not copied. */
  buffer: ArrayBuffer;
  moved: number;
  x: number;
  z: number;
  /** Worker time spent on this step, in ms, with everything in it: walking, zones, physics, packing. */
  ms: number;
  bodies: number;
  awake: number;
  walkDone: boolean;
  /** What is in the basket, oldest first. Only sent when it has changed. */
  basket?: number[];
  /** And in the cup, the same way. */
  cup?: number[];
}

export type FromWorker =
  | StepMessage
  | { type: 'loaded'; run: number; transforms: Float32Array }
  /** A piece has landed in its slot. `count` is how many that slot now holds. */
  | { type: 'placed'; run: number; slot: number; count: number }
  /** A jawbreaker has landed in a jar, or in the bowl. */
  | { type: 'poured'; run: number; jar: number; count: number; item: number }
  /** How many items a power moved. None means it fizzled. */
  | { type: 'cast'; run: number; power: Power | 'scoop'; count: number }
  | { type: 'failed'; run: number; message: string };
