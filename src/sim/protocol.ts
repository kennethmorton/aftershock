// What the page and the physics worker say to each other.
import type { Layout } from '../config.ts';

export interface Load {
  count: number;
  layout: Layout;
  dormant: boolean;
}

export type ToWorker =
  | ({ type: 'load'; run: number } & Load)
  | { type: 'input'; x: number; z: number }
  | { type: 'dormant'; on: boolean }
  | { type: 'walk' }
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
}

export type FromWorker =
  | StepMessage
  | { type: 'loaded'; run: number; transforms: Float32Array }
  | { type: 'failed'; run: number; message: string };
