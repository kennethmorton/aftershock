// Every number worth arguing about lives here. Tuning should never mean hunting through code.

export const COUNTS = [500, 1000, 3000, 5000, 8000] as const;
export const LAYOUTS = ['heaps', 'pile'] as const;
/** `store` is the game. The other two are the stress test. */
export type Layout = 'store' | (typeof LAYOUTS)[number];
export const LAYOUT_NAMES: Record<Layout, string> = { store: 'The store', heaps: 'Heaps of 100', pile: 'One giant pile' };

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
  /** Items the basket holds, before any upgrades. */
  capacity: number;
  /** How far from the eye an item can be grabbed or put down. */
  reach: number;
}

/** The stress test's room. */
export const ROOM: Room = {
  halfX: 12, halfZ: 8, wallHeight: 3.2, start: { x: -10.9, z: 0, yaw: -Math.PI / 2 }, fixtures: [], capacity: 20, reach: 3.4,
};

/** Every shelf unit is the same piece of furniture: two boards, with five or four slots on each. */
export const SHELF = {
  width: 1.55,
  depth: 0.42,
  height: 2.05,
  /** Heights of the two boards. */
  boards: [1.14, 0.68],
  /** Steps a piece takes from the hand to its place. */
  placeSteps: 13,
  /** How far in front of the shelf walking up to it starts sorting. */
  dockDistance: 0.75,
  /** Seconds the camera takes to swing in and out of the sorting view. */
  dockSeconds: 0.4,
};

export interface Section {
  /** The kind of candy it takes. See KINDS in sim/items.ts. */
  kind: string;
  name: string;
  colour: string;
  /** The middle of the shelf's front, and the way it faces: 0 is towards +z. Quarter turns only. */
  x: number;
  z: number;
  yaw: number;
  /** Slots on each board, and how pieces stack in one. A row is `across` times `high`. */
  columns: number;
  across: number;
  high: number;
  deep: number;
}
/** In the same order as KINDS, so a slot has the same number as the variety that goes in it. */
export const SECTIONS: Section[] = [
  { kind: 'bar', name: 'Bars', colour: '#c22f4b', x: -4, z: -5.58, yaw: 0, columns: 5, across: 2, high: 5, deep: 6 },
  { kind: 'gum', name: 'Gum', colour: '#17685f', x: 4, z: -5.58, yaw: 0, columns: 4, across: 3, high: 5, deep: 5 },
  { kind: 'gummies', name: 'Gummies', colour: '#7a3f94', x: -8.58, z: 1, yaw: Math.PI / 2, columns: 4, across: 3, high: 3, deep: 8 },
  { kind: 'taffy', name: 'Taffy', colour: '#b0560f', x: 8.58, z: 1, yaw: -Math.PI / 2, columns: 5, across: 2, high: 8, deep: 5 },
];

export const REGISTER = { x: 0, z: 5.68, halfX: 0.9, halfZ: 0.32, height: 1, /** How near counts as being at it. */ near: 1.3 };

export const STORE: Room = {
  halfX: 9, halfZ: 6, wallHeight: 3, start: { x: 0, z: 3.7, yaw: 0 }, capacity: 5, reach: 2.5,
  fixtures: [
    ...SECTIONS.map(({ x, z, yaw }) => {
      const side = Math.abs(Math.sin(yaw)) > 0.5;
      const half = SHELF.width / 2 + 0.05;
      return {
        x: x - Math.sin(yaw) * (SHELF.depth / 2), z: z - Math.cos(yaw) * (SHELF.depth / 2),
        halfX: side ? SHELF.depth / 2 : half, halfZ: side ? half : SHELF.depth / 2, height: SHELF.height,
      };
    }),
    { x: REGISTER.x, z: REGISTER.z, halfX: REGISTER.halfX, halfZ: REGISTER.halfZ, height: REGISTER.height },
    // Counters, low enough to see over.
    { x: -4.2, z: -1.5, halfX: 1.2, halfZ: 0.3, height: 0.9 },
    { x: 4.2, z: -1.5, halfX: 1.2, halfZ: 0.3, height: 0.9 },
    { x: -3.4, z: 2.5, halfX: 0.3, halfZ: 1, height: 0.9 },
    { x: 3.4, z: 2.5, halfX: 0.3, halfZ: 1, height: 0.9 },
  ],
};
/** How the store's stock lies after the earthquake. What is not in a heap is strewn about. */
export const WRECK = { heaps: 26, perHeap: 80, spacing: 1.9 };

export const COINS = {
  /** For every piece in its slot, then on top of that for a full row, a full slot and a whole section. */
  piece: 1, row: 5, slot: 25, section: 250,
};
export type Upgrade = 'speed' | 'capacity' | 'radar';
/** Four values each: what the player starts with, then three levels to buy. */
export const UPGRADES: Record<Upgrade, { name: string; what: string; unit: string; values: number[]; prices: number[] }> = {
  speed: { name: 'Quicker feet', what: 'Walk faster', unit: 'm/s', values: [3, 4, 5, 6], prices: [25, 150, 450] },
  capacity: { name: 'Bigger basket', what: 'Carry more', unit: 'pieces', values: [5, 10, 20, 40], prices: [50, 200, 600] },
  radar: { name: 'Candy radar', what: 'Outlines the section you are on', unit: 'm', values: [0, 4, 8, 16], prices: [80, 250, 500] },
};

export const roomFor = (layout: Layout) => (layout === 'store' ? STORE : ROOM);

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

export type Power = 'reveal' | 'magnet' | 'summon' | 'split';
export const POWERS = {
  /** Shows every item of the target variety through the mess. */
  reveal: { cooldown: 20, seconds: 5 },
  /** Pulls in whatever is nearest, target or not, until the basket is full. */
  magnet: { cooldown: 12, most: 20, radius: 2.6 },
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
