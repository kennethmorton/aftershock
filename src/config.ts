// Every number worth arguing about lives here. Tuning should never mean hunting through code.

export const COUNTS = [500, 1000, 3000, 5000, 8000] as const;
export const LAYOUTS = ['heaps', 'pile'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_NAMES: Record<Layout, string> = { heaps: 'Heaps of 100', pile: 'One giant pile' };

/** The room, in metres. Floor at y = 0, centred on the origin. */
export const ROOM = { halfX: 12, halfZ: 8, wallHeight: 3.2 };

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
  start: { x: -10.9, z: 0, yaw: -Math.PI / 2 },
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
  /** How far from the eye an item can be grabbed or put down, in metres. */
  reach: 3.4,
  /** How far off a tap can be and still count, in CSS pixels. */
  tapPixels: 44,
  /** Items the basket holds. The design doc starts at 5 and tops out at 40. */
  capacity: 20,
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
