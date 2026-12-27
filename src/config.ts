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
  /** What to draw there. Racks draw themselves. */
  look?: 'register' | 'wall' | 'counter' | 'gumballs' | 'bear' | 'barrel' | 'lollipop' | 'filler';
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
  depth: 0.3,
  height: 2.05,
  /** Heights of the two boards. */
  boards: [1.14, 0.68],
  /** Steps a piece takes from the hand to its place. */
  placeSteps: 13,
  /** How far in front of the shelf walking up to it starts sorting. */
  dockDistance: 0.75,
  /** How far back leaving it takes the player, if there is room. */
  leaveDistance: 1.4,
  /** Seconds that takes, for the camera too. Any quicker and it gets ahead of the feet, and dips towards the shelf. */
  leaveSeconds: 0.7,
  /** Seconds the camera takes to swing in to the sorting view. */
  dockSeconds: 0.4,
};

/**
 * How each kind stacks in a slot, and how many slots each variety of it fills. A slot is one good-looking
 * face of candy, so it fills up quickly, and there are a lot of them.
 */
export const STACK: Record<string, { across: number; high: number; deep: number; slots: number }> = {
  bar: { across: 2, high: 5, deep: 1, slots: 4 },
  gum: { across: 3, high: 4, deep: 1, slots: 4 },
  gummies: { across: 2, high: 3, deep: 1, slots: 5 },
  taffy: { across: 3, high: 5, deep: 1, slots: 3 },
  fudge: { across: 4, high: 3, deep: 1, slots: 3 },
  mint: { across: 3, high: 4, deep: 1, slots: 3 },
  chocolate: { across: 2, high: 3, deep: 1, slots: 5 },
};

export interface Shelf {
  /** The kind of candy it takes, which its sign says. See KINDS in sim/items.ts. */
  kind: string;
  /** The middle of the shelf's front, and the way it faces: 0 is towards +z. Quarter turns only. */
  x: number;
  z: number;
  yaw: number;
  /** Slots on each of its two boards. A kind's slots, over all its shelves, must be exactly what STACK says it needs. */
  columns: number;
}
const [SOUTH, EAST, NORTH, WEST] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
/** Racks side by side in a line, given its middle and the way it faces. From left to right, seen from the front. */
const line = (x: number, z: number, yaw: number, ...racks: [kind: string, columns: number][]): Shelf[] => {
  const widths = racks.map(([, columns]) => columns * SHELF.slotWidth + 0.1);
  let at = -widths.reduce((a, b) => a + b, 0) / 2;
  return racks.map(([kind, columns], i) => {
    const along = at + widths[i] / 2;
    at += widths[i];
    return { kind, columns, yaw, x: x + along * Math.cos(yaw), z: z - along * Math.sin(yaw) };
  });
};
/** Two lines back to back, `yaw` being the way the first one faces. */
const island = (x: number, z: number, yaw: number, front: [string, number][], back: [string, number][]) => [
  ...line(x + Math.sin(yaw) * SHELF.depth, z + Math.cos(yaw) * SHELF.depth, yaw, ...front),
  ...line(x - Math.sin(yaw) * SHELF.depth, z - Math.cos(yaw) * SHELF.depth, yaw + Math.PI, ...back),
];
export const SHELVES: Shelf[] = [
  // Along the walls, from the north-west corner round.
  ...line(-6.3, -7.7, SOUTH, ['taffy', 3], ['taffy', 3], ['chocolate', 3], ['chocolate', 3]),
  ...line(3.4, -7.7, SOUTH, ['gummies', 3], ['gummies', 3], ['gummies', 3]),
  ...line(-9.7, -3.4, EAST, ['gum', 3], ['gum', 3], ['gum', 3], ['mint', 3]),
  ...line(-9.7, 4.6, EAST, ['mint', 3], ['mint', 3], ['fudge', 3]),
  ...line(-5.2, 7.7, NORTH, ['bar', 3], ['fudge', 3]),
  ...line(9.7, -4.4, WEST, ['chocolate', 3], ['chocolate', 3], ['gum', 4]),
  // The aisles.
  ...island(-7.4, -3.4, EAST, [['gummies', 3], ['gummies', 3], ['gummies', 3], ['gummies', 3]], [['bar', 3], ['bar', 3], ['bar', 3], ['bar', 3]]),
  ...island(-4.7, -3.4, EAST, [['gum', 3], ['gum', 3], ['bar', 3], ['bar', 3]], [['fudge', 3], ['taffy', 3], ['taffy', 3], ['taffy', 3]]),
  ...island(-5, 2.7, SOUTH, [['mint', 3], ['chocolate', 3], ['chocolate', 3]], [['taffy', 3], ['gum', 3], ['gum', 3]]),
  ...island(2.6, -4.6, SOUTH, [['bar', 3], ['mint', 3]], [['gum', 3], ['gummies', 3]]),
  ...island(6.4, -3.6, EAST, [['gummies', 3], ['taffy', 3]], [['bar', 3], ['bar', 2]]),
  // The stockroom.
  ...line(9.7, 4.6, WEST, ['fudge', 3], ['fudge', 3]),
  ...line(8.2, 7.7, NORTH, ['bar', 3], ['gummies', 3]),
  ...line(6.37, 6, EAST, ['chocolate', 2]),
];

export const REGISTER = { x: 0, z: 7.68, halfX: 0.9, halfZ: 0.32, height: 1, /** How near counts as being at it. */ near: 1.3, /** Seconds on the floor with money to spend before it is mentioned again. */ remind: 90 };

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
    { x: REGISTER.x, z: REGISTER.z, halfX: REGISTER.halfX, halfZ: REGISTER.halfZ, height: REGISTER.height, look: 'register' },
    // Walls: one down the back, a cranny in the north-east, and the stockroom with its doorway.
    { x: -1.4, z: -6.5, halfX: 0.07, halfZ: 1.5, height: WALL, look: 'wall' },
    { x: 7.3, z: -7.2, halfX: 0.07, halfZ: 0.8, height: WALL, look: 'wall' },
    { x: 8, z: 1.2, halfX: 2.07, halfZ: 0.07, height: WALL, look: 'wall' },
    { x: 6, z: 2, halfX: 0.07, halfZ: 0.87, height: WALL, look: 'wall' },
    { x: 6, z: 6.15, halfX: 0.07, halfZ: 1.85, height: WALL, look: 'wall' },
    // Counters, low enough to see over.
    { x: -1.3, z: 2.7, halfX: 0.3, halfZ: 1, height: 0.9, look: 'counter' },
    { x: 3, z: 1.6, halfX: 1.1, halfZ: 0.3, height: 0.9, look: 'counter' },
    { x: 3.4, z: 5.2, halfX: 0.3, halfZ: 0.9, height: 0.9, look: 'counter' },
    // One side of the fifth aisle is a bit shorter than the other.
    { x: 6.25, z: -4.5525, halfX: 0.15, halfZ: 0.0775, height: SHELF.height, look: 'filler' },
    { x: 6.25, z: -2.6475, halfX: 0.15, halfZ: 0.0775, height: SHELF.height, look: 'filler' },
    // Things to look at.
    { x: 0, z: -1.4, halfX: 0.6, halfZ: 0.5, height: 2.3, look: 'bear' },
    { x: -2.6, z: 7.5, halfX: 0.22, halfZ: 0.22, height: 1.35, look: 'gumballs' },
    { x: -2, z: 7.5, halfX: 0.22, halfZ: 0.22, height: 1.35, look: 'gumballs' },
    { x: 2, z: 7.5, halfX: 0.22, halfZ: 0.22, height: 1.35, look: 'gumballs' },
    { x: 9.5, z: -0.6, halfX: 0.32, halfZ: 0.32, height: 0.85, look: 'barrel' },
    { x: 9.5, z: 0.2, halfX: 0.32, halfZ: 0.32, height: 0.85, look: 'barrel' },
    { x: 0.95, z: -7.55, halfX: 0.32, halfZ: 0.32, height: 0.85, look: 'barrel' },
    { x: -9.5, z: 1.95, halfX: 0.25, halfZ: 0.25, height: 2.2, look: 'lollipop' },
    { x: -2.4, z: -7.5, halfX: 0.25, halfZ: 0.25, height: 2.2, look: 'lollipop' },
    { x: 5.68, z: 0.88, halfX: 0.25, halfZ: 0.25, height: 2.2, look: 'lollipop' },
  ],
};
/** The jawbreakers: the counter that their jars stand on, which is the second one in STORE, and where they were spilled. */
export const JARS = {
  x: 3, z: 1.6, counter: 0.9, step: 0.285, pitch: 0.265,
  count: 10,
  /** Of each jar, inside. */
  radius: 0.1, height: 0.275,
  /** What a jar holds, and what the bowl holds. The bowl has to be filled by hand before the register sells anything to help. */
  holds: 120, bowl: 20,
  /** From how far off the player can pour. */
  reach: 3.4,
  /** This many in a jar pay as much as one piece on a rack. */
  each: 5,
  /** What the player can carry before there is a scoop. */
  cup: 10,
};
/** Each spill is this many, over a circle this wide. They lie in one layer, because a pile of round things never stays one. */
export const SPILLS = { size: 400, radius: 1.2, at: [[-2.7, 0], [4.3, -2.2], [-7.35, 0.8]] as [number, number][] };
/** How the store's stock lies after the earthquake. What is not in a heap is strewn about. */
export const WRECK = { heaps: 30, perHeap: 72, spacing: 1.5 };

export const MONEY = {
  /** For every piece in its slot, then on top of that for the first in a slot, a full slot and a full rack. */
  piece: 1, claim: 3, slot: 6, shelf: 25,
  /** For a full jar, on top of what five full slots pay. */
  jar: 60,
};

/**
 * What the earthquake broke. Each has a price tag hanging by it, at x, y, z, and is paid for on the spot.
 * New ones go at the end, because save codes know them by number, and this is all there is room for.
 * Gary comes back in the order that his parts are in here.
 */
const BROKEN = [
  { id: 'floor', name: 'Floor', does: 'Fill in the cracks', done: 'The floor is flat again. Mostly.', price: 25, x: 0.9, y: 1.45, z: 3.4 },
  { id: 'lights', name: 'Lights', does: 'Fix the lights', done: 'Let there be fluorescent light.', price: 40, x: -4, y: 1.6, z: 6.3 },
  { id: 'door', name: 'Door', does: 'Hang the door back up', done: 'It is a door again.', price: 60, x: 4.2, y: 1.5, z: 7.6 },
  { id: 'gary1', name: 'Gary', does: 'Stand Gary up', done: 'Gary is on his feet. His head is not on his neck.', price: 110, x: 0.85, y: 1.5, z: -0.75 },
  { id: 'gumballs', name: 'Gumballs', does: 'Refill the gumball machines', done: 'Full of gumballs. No, you cannot.', price: 160, x: -2.3, y: 1.7, z: 7 },
  { id: 'signs', name: 'Signs', does: 'Fix the signs and posters', done: 'Everything hangs straight and is still wrong.', price: 220, x: -3.1, y: 1.6, z: 2.7 },
  { id: 'paint', name: 'Paint', does: 'Paint the walls', done: 'It smells of mint and solvent.', price: 300, x: -7.8, y: 1.6, z: 7.5 },
  { id: 'window', name: 'Window', does: 'Put new glass in', done: 'You can see outside. It is not better there.', price: 400, x: 0, y: 1.6, z: -7.5 },
  { id: 'ceiling', name: 'Ceiling', does: 'Patch the ceiling', done: 'The sky is where it belongs.', price: 500, x: -5.5, y: 1.6, z: 0.5 },
  { id: 'gary2', name: 'Gary', does: 'Give Gary his arms back', done: 'He is waving. He does not know who at.', price: 650, x: 0.85, y: 1.5, z: -0.75 },
  { id: 'mural', name: 'Mural', does: 'Touch up the mural', done: 'Good as new, and as subtle.', price: 800, x: -9.5, y: 1.6, z: 0.15 },
  { id: 'neon', name: 'Neon', does: 'Plug the neon in', done: 'You can feel it in your teeth.', price: 950, x: 5.5, y: 1.6, z: 6 },
  { id: 'radio', name: 'Radio', does: 'Fix the radio', done: 'It knows three songs.', price: 1100, x: -1.3, y: 1.75, z: 2.7 },
  { id: 'disco', name: 'Disco', does: 'Fix the disco floor', done: 'Nobody asked for this.', price: 1250, x: 0, y: 1.5, z: 1.1 },
  { id: 'gary3', name: 'Gary', does: 'Put Gary\'s head back on', done: 'He saw everything.', price: 1500, x: 0.85, y: 1.5, z: -0.75 },
] as const;
export type Repair = (typeof BROKEN)[number]['id'];
export interface Job {
  id: Repair;
  /** On the tag, on the button, and said once it is done. */
  name: string;
  does: string;
  done: string;
  price: number;
  x: number;
  y: number;
  z: number;
}
export const REPAIRS: readonly Job[] = BROKEN;
/** How near counts as being at a tag, and from how far it can be tapped. */
export const TAG = { near: 1.5, reach: 3.2 };
/** The store's rating. Every repair puts `slot` on what a full slot pays, and every star puts `piece` on each piece. */
export const RATING = { repairsPerStar: 3, piece: 1, slot: 1 };
/** For Gary, once he has something to wear it on. It does nothing. */
export const HAT = { price: 2999 };

export type Upgrade = 'speed' | 'reach' | 'capacity' | 'magnet' | 'radar' | 'reveal' | 'summon' | 'tidy' | 'compass' | 'scoop' | 'split';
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
  reveal: {
    name: 'X-ray candy', what: 'Shows every one of a brand, through anything', unit: 'seconds',
    values: [0, 4, 7, 12], prices: [80, 200, 380],
  },
  summon: {
    name: 'Come here', what: 'More of a brand fly into the basket', unit: 'at a time',
    values: [0, 3, 6, 12, 20], prices: [120, 240, 400, 600],
  },
  tidy: {
    name: 'Tidy basket', what: 'Keeps the basket in order', unit: ['a jumble', 'stacks matching pieces', 'shows only what fits the shelf'],
    values: [0, 1, 2], prices: [100, 400],
  },
  compass: {
    name: 'Homing sense', what: 'Points where a piece goes', unit: ['off', 'for the piece you tap', 'for the whole basket'],
    values: [0, 1, 2], prices: [150, 500],
  },
  // These two are for the jawbreakers, and locked until somebody has filled the bowl. Save codes keep them apart from the rest.
  scoop: {
    name: 'Scoop', what: 'Picks up jawbreakers, whatever they are', unit: 'at a time',
    values: [0, 10, 20, 40], prices: [70, 220, 480],
  },
  split: {
    name: 'Split', what: 'Sorts a spill of jawbreakers where it lies', unit: ['by hand', 'by colour', 'by colour and candy'],
    values: [0, 1, 2], prices: [300, 1600],
  },
};

/** Not for sale until the bowl is full. */
export const LOCKED: ReadonlySet<Upgrade> = new Set(['scoop', 'split']);

/** What a goal counts. See `tally` in game.ts. A kind's id counts pieces of that kind on the shelves. */
export type Stat =
  | 'grabbed' | 'placed' | 'claimed' | 'full' | 'opened' | 'shelves' | 'haul' | 'streak' | 'walked' | 'wrong'
  | 'revealed' | 'summoned' | 'tipped' | 'pulled' | 'bought' | 'spent' | 'fixed' | 'gary' | 'hat' | 'bar' | 'gum' | 'gummies' | 'taffy' | 'fudge' | 'mint' | 'chocolate'
  | 'round' | 'bowl' | 'jars' | 'splits';
/**
 * Saves know these by number, so new ones go at the end of the list. Those say which goal they are to be
 * suggested after. See ORDER.
 */
export const GOALS: [text: string, stat: Stat, count: number, reward: number, after?: string][] = [
  ['Pick something up', 'grabbed', 1, 2],
  ['Put something on the right rack', 'claimed', 1, 5],
  ['Put 5 pieces away', 'placed', 5, 5],
  ['Spend some money', 'spent', 1, 5],
  ['Fill a slot', 'full', 1, 10],
  ['Start 5 slots', 'claimed', 5, 5],
  ['Place 10 bars', 'bar', 10, 5],
  ['Place 5 in one go', 'haul', 5, 10],
  ['Start on 3 racks', 'opened', 3, 10],
  ['Put 25 pieces away', 'placed', 25, 10],
  ['10 right in a row', 'streak', 10, 10],
  ['Place 10 packs of gum', 'gum', 10, 10],
  ['Buy 3 upgrades', 'bought', 3, 10],
  ['Start 15 slots', 'claimed', 15, 15],
  ['Place 10 bags of gummies', 'gummies', 10, 10],
  ['Put 50 pieces away', 'placed', 50, 15],
  ['Fill 5 slots', 'full', 5, 20],
  ['Place 10 taffies', 'taffy', 10, 10],
  ['Start on 8 racks', 'opened', 8, 20],
  ['Walk 500 metres', 'walked', 500, 10],
  ['Place 10 fudges', 'fudge', 10, 10],
  ['Finish a rack', 'shelves', 1, 40],
  ['25 right in a row', 'streak', 25, 25],
  ['Place 10 tins of mints', 'mint', 10, 10],
  ['Place 10 in one go', 'haul', 10, 20],
  ['Place 10 boxes of chocolates', 'chocolate', 10, 10],
  ['Put 100 pieces away', 'placed', 100, 25],
  ['Buy 6 upgrades', 'bought', 6, 20],
  ['X-ray the place', 'revealed', 1, 10],
  ['Call something over', 'summoned', 1, 10],
  ['Start on 20 racks', 'opened', 20, 35],
  ['Start 50 slots', 'claimed', 50, 40],
  ['Place 50 bars', 'bar', 50, 20],
  ['Place 50 packs of gum', 'gum', 50, 20],
  ['Fill 15 slots', 'full', 15, 40],
  ['Place 50 bags of gummies', 'gummies', 50, 20],
  ['Pull in 50 with the magnet', 'pulled', 50, 20],
  ['Place 50 taffies', 'taffy', 50, 20],
  ['Finish 3 racks', 'shelves', 3, 60],
  ['Place 50 fudges', 'fudge', 50, 20],
  ['Place 50 tins of mints', 'mint', 50, 20],
  ['Place 50 boxes of chocolates', 'chocolate', 50, 20],
  ['Put 250 pieces away', 'placed', 250, 50],
  ['50 right in a row', 'streak', 50, 50],
  ['Place 20 in one go', 'haul', 20, 40],
  ['Call over 50 pieces', 'summoned', 50, 25],
  ['Walk 2 kilometres', 'walked', 2000, 25],
  ['Buy 12 upgrades', 'bought', 12, 40],
  ['Start 120 slots', 'claimed', 120, 75],
  ['Fill 50 slots', 'full', 50, 60],
  ['Finish 10 racks', 'shelves', 10, 100],
  ['Put 500 pieces away', 'placed', 500, 75],
  ['Start on every rack', 'opened', 54, 75],
  ['100 right in a row', 'streak', 100, 100],
  ['Buy 24 upgrades', 'bought', 24, 75],
  ['Fill 100 slots', 'full', 100, 100],
  ['Put 1,000 pieces away', 'placed', 1000, 125],
  ['Place 40 in one go', 'haul', 40, 75],
  ['Finish 25 racks', 'shelves', 25, 150],
  ['Start every slot', 'claimed', 322, 150],
  ['Walk 5 kilometres', 'walked', 5000, 50],
  ['Fill 200 slots', 'full', 200, 150],
  ['Put 2,000 pieces away', 'placed', 2000, 200],
  ['Buy every upgrade', 'bought', 45, 100],
  ['Fill every rack', 'shelves', 54, 500],
  ['Wrong, ten times', 'wrong', 10, 2],
  ['Wrong, fifty times', 'wrong', 50, 5],
  ['Change your mind and tip the basket out', 'tipped', 1, 2],
  ['Fix something', 'fixed', 1, 10, 'Spend some money'],
  ['Get a whole star', 'fixed', 3, 25, 'Put 50 pieces away'],
  ['Get a bear on its feet', 'gary', 1, 20, 'Fill 5 slots'],
  ['Get two stars', 'fixed', 6, 50, 'Put 100 pieces away'],
  ['Get three stars', 'fixed', 9, 100, 'Put 500 pieces away'],
  ['Put Gary back together', 'gary', 3, 200, 'Put 1,000 pieces away'],
  ['Get all five stars', 'fixed', 15, 300, 'Fill 200 slots'],
  ['Buy a bear a hat', 'hat', 1, 1, 'Buy every upgrade'],
  ['Put a jawbreaker in the bowl', 'round', 1, 5, 'Place 10 packs of gum'],
  ['Fill the bowl with 20 the same', 'bowl', 1, 60, 'Fill 5 slots'],
  ['Split a spill', 'splits', 1, 15, 'Fill 5 slots'],
  ['Put 100 jawbreakers in jars', 'round', 100, 25, 'Put 100 pieces away'],
  ['Fill a jar', 'jars', 1, 50, 'Start 50 slots'],
  ['Put 500 jawbreakers in jars', 'round', 500, 75, 'Fill 50 slots'],
  ['Fill 5 jars', 'jars', 5, 100, 'Put 500 pieces away'],
  ['Fill all ten jars', 'jars', 10, 250, 'Put 2,000 pieces away'],
  // The back half used to go very quiet.
  ['Put 1,500 pieces away', 'placed', 1500, 50, 'Finish 25 racks'],
  ['Put 2,500 pieces away', 'placed', 2500, 60, 'Put 2,000 pieces away'],
  ['Put 3,000 pieces away', 'placed', 3000, 60, 'Put 2,000 pieces away'],
  ['Fill 75 slots', 'full', 75, 30, 'Put 500 pieces away'],
  ['Fill 150 slots', 'full', 150, 40, 'Put 1,000 pieces away'],
  ['Fill 250 slots', 'full', 250, 50, 'Put 2,000 pieces away'],
  ['Fill 300 slots', 'full', 300, 60, 'Put 2,000 pieces away'],
  ['Finish 17 racks', 'shelves', 17, 40, 'Put 1,000 pieces away'],
  ['Finish 35 racks', 'shelves', 35, 50, 'Fill 200 slots'],
  ['Finish 45 racks', 'shelves', 45, 60, 'Put 2,000 pieces away'],
  ['Put 250 jawbreakers in jars', 'round', 250, 30, 'Put 250 pieces away'],
  ['Put 800 jawbreakers in jars', 'round', 800, 40, 'Fill 200 slots'],
  ['Put 1,000 jawbreakers in jars', 'round', 1000, 50, 'Fill 200 slots'],
  ['Fill 3 jars', 'jars', 3, 40, 'Finish 10 racks'],
  ['Fill 8 jars', 'jars', 8, 50, 'Fill 200 slots'],
];
/** Nobody should be told to aim for these. They stay off the screen until they happen. */
export const SECRET: ReadonlySet<Stat> = new Set(['wrong', 'tipped']);
/** The goals in the order that they are suggested. The first one not done yet is on screen. */
export const ORDER: number[] = GOALS.flatMap(([text, , , , after], goal) => (after ? [] : [goal, ...GOALS.flatMap((g, i) => (g[4] === text ? [i] : []))]));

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
  pinned: 3.5,
  /** The same as `live` for jawbreakers, which have no pinned ring, because they lie in one layer. It has to be further than anybody walks between two sweeps. */
  flat: 1.65,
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
  /** Pixels drawn per CSS pixel: as many as the screen has, within these, and within a total. See sharpness.ts. */
  maxPixelRatio: 3,
  minPixelRatio: 1,
  maxPixels: 4_800_000,
  /** Tries drawing fewer when the frame rate is below this for a couple of seconds. */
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
