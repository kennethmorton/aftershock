// Every number worth arguing about lives here. Tuning should never mean hunting through code.

export const COUNTS = [500, 1000, 3000, 5000, 8000] as const;
export const LAYOUTS = ['heaps', 'pile'] as const;
/** `bars` is the game so far. The other two are the stress test. */
export type Layout = 'bars' | (typeof LAYOUTS)[number];
export const LAYOUT_NAMES: Record<Layout, string> = { bars: 'Bars by hand', heaps: 'Heaps of 100', pile: 'One giant pile' };

/** Something solid standing on the floor. */
export interface Fixture {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  height: number;
}
/** In metres. Floor at y = 0, centred on the origin. */
export interface Room {
  halfX: number;
  halfZ: number;
  wallHeight: number;
  start: { x: number; z: number; yaw: number };
  fixtures: Fixture[];
  /** Items the basket holds. */
  capacity: number;
  /** How far from the eye an item can be grabbed or put down. */
  reach: number;
}

/** The stress test's room. */
export const ROOM: Room = {
  halfX: 12, halfZ: 8, wallHeight: 3.2, start: { x: -10.9, z: 0, yaw: -Math.PI / 2 }, fixtures: [], capacity: 20, reach: 3.4,
};

/** The shelf unit in the bars room. A slot is two bars across, five high and three deep. */
export const SHELF = {
  x: 0,
  /** Its front. It faces +z. */
  front: -2.35,
  depth: 0.4,
  height: 2.05,
  /** Height of the board the bars stand on. */
  board: 1,
  slotWidth: 0.31,
  across: 2,
  high: 5,
  deep: 3,
  /** Which variety each slot takes, left to right. */
  varieties: [0, 2, 4, 6, 8],
  /** Steps a bar takes from the hand to its place. */
  placeSteps: 13,
  /** How far in front of the shelf walking up to it starts sorting. */
  dockDistance: 0.75,
  /** Seconds the camera takes to swing in and out of the sorting view. */
  dockSeconds: 0.4,
};

/** Milestone 2: one small room and 150 bars. */
export const BARS_ROOM: Room = {
  halfX: 3.5, halfZ: 2.75, wallHeight: 2.8, start: { x: 0, z: 2.2, yaw: 0 }, capacity: 5, reach: 2.5,
  fixtures: [
    { x: SHELF.x, z: SHELF.front - SHELF.depth / 2, halfX: 0.83, halfZ: SHELF.depth / 2, height: SHELF.height },
    { x: 1.9, z: 0.9, halfX: 0.7, halfZ: 0.3, height: 0.95 },
  ],
};
export const BARS = {
  count: 150,
  /** Heap centres. What is not in a heap is strewn about. */
  heaps: [[-2.1, -0.7], [0.1, 0.1], [2.5, -1.2]] as [number, number][],
  perHeap: 36,
};

export const roomFor = (layout: Layout) => (layout === 'bars' ? BARS_ROOM : ROOM);

/** The camera looks down by itself at a clump of items just ahead, and levels out after it. */
export const TILT = {
  /** Looks for items in a circle this far ahead, this wide. */
  ahead: 0.95,
  radius: 0.8,
  /** Items in it that count as a heap, and how few are left when it stops being one. */
  enter: 7,
  leave: 3,
  level: -0.2,
  least: -0.45,
  most: -0.95,
  /** How fast it turns: the share of the way per second, roughly. */
  rate: 3.2,
  /** A thumb that has moved the view this far up or down (radians) has taken over. */
  takeOver: 0.05,
};

export const HEAP = {
  /** Items in one heap. Touching bodies wake together, so this caps what one footstep can wake. */
  size: 100,
  /** Distance between heap centres. */
  spacing: 1.95,
  columns: 12,
  rows: 7,
};

export const PLAYER = {
  /** Metres per second: the design doc's starting walking speed. */
  speed: 3,
  radius: 0.28,
  height: 1.7,
  eye: 1.5,
};

export const PHYSICS = {
  hz: 60,
  gravity: -9.81,
  /**
   * Rapier's size of "a normal object". It pads every item's bounding box in proportion, so at 1 a
   * piece in a pile tracks 46 neighbours instead of 13, and even a sleeping pile is slow. At 0.05
   * the bakes stop staying asleep.
   */
  lengthUnit: 0.2,
  solverIterations: 4,
  friction: 0.6,
  restitution: 0.05,
  linearDamping: 0.15,
  angularDamping: 0.6,
  /** Round things roll until the heat death of the universe without this. */
  sphereAngularDamping: 4,
  /**
   * An item that has stayed within this distance (m) and angle (radians) for this many steps is still.
   * It gets heavy damping, and once everything it touches is still too, the lot goes to sleep. That is
   * looked at once in `every` steps.
   */
  settle: { distance: 0.01, angle: 0.06, steps: 24, damping: 60, every: 8 },
  /** Steps the worker will run back to back to catch up. Past that it drops time and runs slow. */
  maxCatchUp: 3,
};

/**
 * Dormant zones. Three rings round the player: live items inside, then a ring of items pinned in
 * place, then nothing in physics at all. The pinned ring is what stops the edge of a big pile
 * slumping into the hole left by the items that were taken out.
 */
export const DORMANT = {
  live: 2,
  pinned: 4,
  /** Extra distance before an item goes back out a ring, so standing on a border does not flicker. */
  hysteresis: 0.6,
  /** Every item's ring is checked once in this many steps. */
  sweepSteps: 12,
};

export const HANDS = {
  /** How far off a tap can be and still count, in CSS pixels. */
  tapPixels: 44,
  /** Steps an item spends in the air on its way to the basket, and back out of it. */
  grabSteps: 14,
  putSteps: 14,
};

export type Power = 'reveal' | 'levitate' | 'summon' | 'split';
export const POWERS = {
  /** Shows every item of the target variety through the mess. */
  reveal: { cooldown: 20, seconds: 5 },
  /** Lifts everything but the target out of a circle. */
  levitate: { cooldown: 15, seconds: 6, radius: 1, height: 1.65 },
  /** Pulls target items that nothing is lying on into the basket, nearest first. */
  summon: { cooldown: 25, most: 20, radius: 8 },
  /** Sorts the spheres in a circle into one patch per colour. */
  split: { cooldown: 30, radius: 1.6, colours: 5 },
};

export const VIEW = {
  fov: 70,
  /** Render resolution cap, in device pixels per CSS pixel. */
  maxPixelRatio: 1.5,
  minPixelRatio: 0.7,
  /** Drops resolution when the frame rate is below this for a couple of seconds. */
  dropBelowFps: 50,
  /** How far behind the newest physics step the picture runs, in steps. Hides worker jitter. */
  delaySteps: 1.5,
  lookSpeedTouch: 0.0062,
  lookSpeedMouse: 0.0023,
  joystickRadius: 52,
};

/**
 * The benchmark walk. The same path at every count and layout, and it is walked by step number
 * inside the worker, so every device does exactly the same physics.
 */
export const WALK = {
  /** Faster than the player starts at, slower than the top upgrade. */
  speed: 4,
  points: [
    [-10.9, 0], [10.9, 0], [10.9, 5.85], [-10.9, -5.85], [-10.9, 5.85], [0, 0], [10.9, -5.85],
  ] as [number, number][],
  /** Seconds ignored after a load before measuring starts. */
  warmup: 1,
  /** Give up on a run that takes longer than this, in seconds. */
  timeout: 90,
};

export const SOAK = { minutes: 10 };

/** The design doc's performance budget. The results table marks what misses it. */
export const BUDGET = {
  phone: { fps: 57, low: 30, step: 10, bodies: 1000, awake: 150, draws: 100 },
  computer: { fps: 57, low: 45, step: 8, bodies: 5000, awake: 500, draws: 150 },
};
export type Budget = (typeof BUDGET)['phone'];
