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

/** Every shelf is the same furniture, two boards high, and as wide as it has columns. */
export const SHELF = {
  slotWidth: 0.31,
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

/** How each kind stacks in a slot. A row is `across` times `high`, and a full slot is all of a variety. */
export const STACK: Record<string, { across: number; high: number; deep: number }> = {
  bar: { across: 2, high: 5, deep: 4 },
  gum: { across: 3, high: 4, deep: 3 },
  gummies: { across: 2, high: 3, deep: 5 },
  taffy: { across: 3, high: 6, deep: 2 },
  fudge: { across: 4, high: 3, deep: 3 },
  mint: { across: 3, high: 4, deep: 3 },
  chocolate: { across: 2, high: 3, deep: 4 },
};

export interface Shelf {
  /** The kind of candy it takes, which the player has to find out. See KINDS in sim/items.ts. */
  kind: string;
  /** The middle of the shelf's front, and the way it faces: 0 is towards +z. Quarter turns only. */
  x: number;
  z: number;
  yaw: number;
  /** Slots on each of its two boards. A kind's slots, over all its shelves, must match its varieties. */
  columns: number;
}
const [SOUTH, EAST, NORTH, WEST] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
export const SHELVES: Shelf[] = [
  // The long island: three down each side and one on each end.
  { kind: 'bar', x: -2.18, z: 0.3, yaw: EAST, columns: 3 },
  { kind: 'fudge', x: -2.18, z: -0.6, yaw: EAST, columns: 2 },
  { kind: 'gum', x: -2.18, z: -1.5, yaw: EAST, columns: 3 },
  { kind: 'taffy', x: -3.02, z: 0.3, yaw: WEST, columns: 3 },
  { kind: 'mint', x: -3.02, z: -0.6, yaw: WEST, columns: 2 },
  { kind: 'bar', x: -3.02, z: -1.5, yaw: WEST, columns: 3 },
  { kind: 'chocolate', x: -2.6, z: 1.26, yaw: SOUTH, columns: 2 },
  { kind: 'gummies', x: -2.6, z: -2.46, yaw: NORTH, columns: 2 },
  // The short island, crossways.
  { kind: 'gum', x: 2.4, z: -0.98, yaw: SOUTH, columns: 2 },
  { kind: 'taffy', x: 3.2, z: -0.98, yaw: SOUTH, columns: 2 },
  { kind: 'gummies', x: 4, z: -0.98, yaw: SOUTH, columns: 2 },
  { kind: 'fudge', x: 3.2, z: -1.82, yaw: NORTH, columns: 3 },
  // Against the walls, in the nooks and corners.
  { kind: 'mint', x: -9.58, z: -1.8, yaw: EAST, columns: 3 },
  { kind: 'taffy', x: -8.3, z: -7.58, yaw: SOUTH, columns: 2 },
  { kind: 'chocolate', x: 8.7, z: -7.58, yaw: SOUTH, columns: 2 },
  { kind: 'bar', x: -9.58, z: 6.7, yaw: EAST, columns: 2 },
  // The stockroom.
  { kind: 'gummies', x: 9.58, z: 3, yaw: WEST, columns: 2 },
  { kind: 'gum', x: 8.2, z: 7.58, yaw: NORTH, columns: 2 },
];

export const REGISTER = { x: 0, z: 7.68, halfX: 0.9, halfZ: 0.32, height: 1, /** How near counts as being at it. */ near: 1.3 };

const WALL = 3;
export const STORE: Room = {
  halfX: 10, halfZ: 8, wallHeight: WALL, start: { x: 0, z: 5.3, yaw: 0 }, capacity: 5, reach: 2.2,
  fixtures: [
    ...SHELVES.map(({ x, z, yaw, columns }) => {
      const side = Math.abs(Math.sin(yaw)) > 0.5;
      const half = (columns * SHELF.slotWidth) / 2 + 0.05;
      return {
        x: x - Math.sin(yaw) * (SHELF.depth / 2), z: z - Math.cos(yaw) * (SHELF.depth / 2),
        halfX: side ? SHELF.depth / 2 : half, halfZ: side ? half : SHELF.depth / 2, height: SHELF.height,
      };
    }),
    { x: REGISTER.x, z: REGISTER.z, halfX: REGISTER.halfX, halfZ: REGISTER.halfZ, height: REGISTER.height },
    // Walls: the north-west nook, the north-east cranny, the back corridor, and one that is just in the way.
    { x: -6, z: -6.6, halfX: 0.07, halfZ: 1.4, height: WALL },
    { x: 7.2, z: -6.7, halfX: 0.07, halfZ: 1.3, height: WALL },
    { x: 1.6, z: -4.4, halfX: 2.4, halfZ: 0.07, height: WALL },
    { x: 6, z: -3, halfX: 0.07, halfZ: 1.1, height: WALL },
    // The stockroom and its doorway.
    { x: 8, z: 1.2, halfX: 2.07, halfZ: 0.07, height: WALL },
    { x: 6, z: 2, halfX: 0.07, halfZ: 0.87, height: WALL },
    { x: 6, z: 6.15, halfX: 0.07, halfZ: 1.85, height: WALL },
    // The south-west corner, which you get into from the far side.
    { x: -6.2, z: 6.5, halfX: 0.07, halfZ: 1.5, height: WALL },
    { x: -7.2, z: 5, halfX: 1.07, halfZ: 0.07, height: WALL },
    // Counters, low enough to see over.
    { x: -6.6, z: -1.4, halfX: 0.3, halfZ: 1, height: 0.9 },
    { x: -5, z: 3.5, halfX: 1.1, halfZ: 0.3, height: 0.9 },
    { x: 2.8, z: 2.4, halfX: 0.3, halfZ: 0.9, height: 0.9 },
    { x: 0.8, z: -6.2, halfX: 1.3, halfZ: 0.3, height: 0.9 },
    { x: 8.2, z: -2, halfX: 0.3, halfZ: 1, height: 0.9 },
  ],
};
/** How the store's stock lies after the earthquake. What is not in a heap is strewn about. */
export const WRECK = { heaps: 26, perHeap: 72, spacing: 1.7 };

export const MONEY = {
  /** For every piece in its slot, then on top of that for the first in a slot, a row, a slot and a shelf. */
  piece: 1, claim: 5, row: 3, slot: 15, shelf: 60,
};
export type Upgrade = 'speed' | 'reach' | 'capacity' | 'magnet' | 'radar' | 'tidy' | 'compass';
export interface Track {
  name: string;
  what: string;
  /** What the player starts with, then what each level gives. One price fewer than values. */
  values: number[];
  prices: number[];
  /** How a value reads: a unit, or a name for each level. */
  unit: string | string[];
}
export const UPGRADES: Record<Upgrade, Track> = {
  speed: {
    name: 'Quicker feet', what: 'Walk faster', unit: 'm/s',
    values: [3, 3.3, 3.6, 4, 4.4, 4.9, 5.4, 6], prices: [15, 40, 80, 140, 220, 320, 450],
  },
  reach: {
    name: 'Longer arms', what: 'Grab from further off', unit: 'm',
    values: [2.2, 2.5, 2.8, 3.2, 3.6, 4.1, 4.7], prices: [20, 50, 100, 180, 280, 400],
  },
  capacity: {
    name: 'Bigger basket', what: 'Carry more', unit: 'pieces',
    values: [5, 7, 9, 12, 16, 22, 30, 40], prices: [20, 45, 90, 160, 260, 400, 600],
  },
  magnet: {
    name: 'Magnet', what: 'Grabs whatever is nearest', unit: 'a pull',
    values: [0, 3, 5, 8, 12, 20], prices: [60, 120, 200, 300, 450],
  },
  radar: {
    name: 'Candy nose', what: 'Outlines more of the last thing you picked up', unit: 'm',
    values: [0, 3, 6, 10, 16], prices: [60, 130, 220, 350],
  },
  tidy: {
    name: 'Tidy basket', what: 'Keeps the basket in order', unit: ['a jumble', 'stacks matching pieces', 'shows only what fits the shelf'],
    values: [0, 1, 2], prices: [100, 400],
  },
  compass: {
    name: 'Homing sense', what: 'Points where a piece goes', unit: ['off', 'for the piece you tap', 'for the whole basket'],
    values: [0, 1, 2], prices: [150, 500],
  },
};

/** What a goal counts. See `tally` in game.ts. A kind's id counts pieces of that kind on the shelves. */
export type Stat =
  | 'grabbed' | 'placed' | 'claimed' | 'full' | 'opened' | 'shelves' | 'haul' | 'streak' | 'walked' | 'wrong'
  | 'tipped' | 'pulled' | 'bought' | 'bar' | 'gum' | 'gummies' | 'taffy' | 'fudge' | 'mint' | 'chocolate';
/**
 * In the order they are suggested. The first one not done yet is on screen. New ones go at the end of the
 * list, because saves know them by number.
 */
export const GOALS: [text: string, stat: Stat, count: number, reward: number][] = [
  ['Pick something up', 'grabbed', 1, 2],
  ['Find something its slot', 'claimed', 1, 5],
  ['Put 5 pieces away', 'placed', 5, 5],
  ['Spend some money', 'bought', 1, 5],
  ['Put 10 pieces away', 'placed', 10, 5],
  ['Claim 3 slots', 'claimed', 3, 10],
  ['Place 10 bars', 'bar', 10, 5],
  ['Place 5 in one go', 'haul', 5, 10],
  ['Work out 2 shelves', 'opened', 2, 10],
  ['Put 25 pieces away', 'placed', 25, 10],
  ['10 right in a row', 'streak', 10, 10],
  ['Place 10 packs of gum', 'gum', 10, 10],
  ['Buy 3 upgrades', 'bought', 3, 10],
  ['Claim 10 slots', 'claimed', 10, 20],
  ['Place 10 bags of gummies', 'gummies', 10, 10],
  ['Put 50 pieces away', 'placed', 50, 15],
  ['Work out 4 shelves', 'opened', 4, 20],
  ['Place 10 taffies', 'taffy', 10, 10],
  ['Walk 500 metres', 'walked', 500, 10],
  ['Place 10 fudges', 'fudge', 10, 10],
  ['25 right in a row', 'streak', 25, 25],
  ['Place 10 tins of mints', 'mint', 10, 10],
  ['Place 10 in one go', 'haul', 10, 20],
  ['Place 10 boxes of chocolates', 'chocolate', 10, 10],
  ['Put 100 pieces away', 'placed', 100, 25],
  ['Buy 6 upgrades', 'bought', 6, 20],
  ['Fill a slot', 'full', 1, 20],
  ['Work out 9 shelves', 'opened', 9, 35],
  ['Claim 25 slots', 'claimed', 25, 40],
  ['Place 50 bars', 'bar', 50, 20],
  ['Place 50 packs of gum', 'gum', 50, 20],
  ['Place 50 bags of gummies', 'gummies', 50, 20],
  ['Pull in 50 with the magnet', 'pulled', 50, 20],
  ['Place 50 taffies', 'taffy', 50, 20],
  ['Place 50 fudges', 'fudge', 50, 20],
  ['Place 50 tins of mints', 'mint', 50, 20],
  ['Place 50 boxes of chocolates', 'chocolate', 50, 20],
  ['Put 250 pieces away', 'placed', 250, 50],
  ['50 right in a row', 'streak', 50, 50],
  ['Place 20 in one go', 'haul', 20, 40],
  ['Walk 2 kilometres', 'walked', 2000, 25],
  ['Buy 12 upgrades', 'bought', 12, 40],
  ['Claim 50 slots', 'claimed', 50, 75],
  ['Fill 10 slots', 'full', 10, 50],
  ['Finish a shelf', 'shelves', 1, 75],
  ['Put 500 pieces away', 'placed', 500, 75],
  ['Work out every shelf', 'opened', 18, 75],
  ['100 right in a row', 'streak', 100, 100],
  ['Buy 20 upgrades', 'bought', 20, 75],
  ['Claim every slot', 'claimed', 84, 150],
  ['Put 1,000 pieces away', 'placed', 1000, 125],
  ['Place 40 in one go', 'haul', 40, 75],
  ['Fill 40 slots', 'full', 40, 100],
  ['Walk 5 kilometres', 'walked', 5000, 50],
  ['Finish 7 shelves', 'shelves', 7, 150],
  ['Put 2,000 pieces away', 'placed', 2000, 200],
  ['Buy everything', 'bought', 33, 100],
  ['Put the whole store back', 'shelves', 18, 500],
  // Nobody should be told to aim for these. They stay off the screen until they happen.
  ['Wrong, ten times', 'wrong', 10, 2],
  ['Wrong, fifty times', 'wrong', 50, 5],
  ['Change your mind and tip the basket out', 'tipped', 1, 2],
];
/** Goals from here on are surprises. */
export const SURPRISES = GOALS.findIndex(([, stat]) => stat === 'wrong');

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
  magnet: { cooldown: 10, most: 20, radius: 2.6 },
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
