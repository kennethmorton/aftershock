// The rules: which slot takes what, what a piece pays, what upgrades cost, the goals, and what a saved
// game looks like. No DOM.
import { GOALS, HAT, JARS, LOCKED, MONEY, RATING, REPAIRS, SHELVES, STACK, UPGRADES, type Job, type Repair, type Stat, type Upgrade } from './config.ts';
import { HELD, SHELVED, fits } from './sim/hands.ts';
import { PACKED, ROUNDS, STORE_COUNT, VARIETIES, isRound, kindOf, slotful, varietiesFor } from './sim/items.ts';
import { SLOTS, kindAt, slotsOf } from './sim/shelf.ts';
import type { Restore, Tuning } from './sim/protocol.ts';
import { STRIDE } from './sim/stock.ts';

/** Things counted as they happen, because the shelves do not show them. */
export interface Tally {
  grabbed: number;
  /** Metres. */
  walked: number;
  tipped: number;
  /** Pieces the magnet has pulled in. */
  pulled: number;
  /** Times the X-ray has been used, and pieces that have come when called. */
  revealed: number;
  summoned: number;
  /** Most pieces placed in one visit to a shelf. */
  haul: number;
  /** Most pieces placed without a wrong one, and how many it is now. */
  streak: number;
  run: number;
  wrong: number;
  /** Times Split has worked. */
  splits: number;
}
export interface Progress {
  money: number;
  /** Levels bought. */
  levels: Record<Upgrade, number>;
  /** What has been put right since the earthquake, and whether Gary has his hat. */
  fixed: Repair[];
  hat: boolean;
  /** The variety each slot belongs to, or -1 while nobody knows. */
  claims: number[];
  /** Pieces in each slot. */
  counts: number[];
  /**
   * The same for the jars, and whether the bowl has been filled. Until it has, the first jar's numbers are
   * the bowl's, because that is where they end up.
   */
  jars: number[];
  jarred: number[];
  bowl: boolean;
  tally: Tally;
  /** Goals that have paid out, by their place in GOALS. */
  paid: number[];
  /** Time played. */
  seconds: number;
}

export const TRACKS = Object.keys(UPGRADES) as Upgrade[];
/** What was there before the jars were. Save codes have these first and the rest at the end. */
const FIRST_TRACKS = TRACKS.filter((u) => !LOCKED.has(u));
const FIRST_COUNTED: (keyof Tally)[] = ['grabbed', 'walked', 'tipped', 'pulled', 'revealed', 'summoned', 'haul', 'streak', 'run', 'wrong'];
const COUNTED: (keyof Tally)[] = [...FIRST_COUNTED, 'splits'];
const levels = (of: (u: Upgrade) => number) => Object.fromEntries(TRACKS.map((u) => [u, of(u)])) as Record<Upgrade, number>;
const tally = (of: (c: keyof Tally) => number) => Object.fromEntries(COUNTED.map((c) => [c, of(c)])) as unknown as Tally;

export const newGame = (): Progress => ({
  money: 0, levels: levels(() => 0), fixed: [], hat: false, claims: SLOTS.map(() => -1), counts: SLOTS.map(() => 0),
  jars: new Array<number>(JARS.count).fill(-1), jarred: new Array<number>(JARS.count).fill(0), bowl: false, tally: tally(() => 0),
  paid: [], seconds: 0,
});

// Upgrades

export const valueOf = (p: Progress, upgrade: Upgrade) => UPGRADES[upgrade].values[p.levels[upgrade]];
/** What the next level costs, or null when there is none. */
export const priceOf = (p: Progress, upgrade: Upgrade): number | null => UPGRADES[upgrade].prices[p.levels[upgrade]] ?? null;
/** Nobody gets help with the jawbreakers until they know what they are being helped with. */
export const isLocked = (p: Progress, upgrade: Upgrade) => LOCKED.has(upgrade) && !p.bowl;
export const canBuy = (p: Progress, upgrade: Upgrade) => !isLocked(p, upgrade) && (priceOf(p, upgrade) ?? Infinity) <= p.money;

export function buy(p: Progress, upgrade: Upgrade): Progress {
  if (!canBuy(p, upgrade)) return p;
  return { ...p, money: p.money - priceOf(p, upgrade)!, levels: { ...p.levels, [upgrade]: p.levels[upgrade] + 1 } };
}
/** Jawbreakers the player can carry. */
export const cupOf = (p: Progress) => Math.max(JARS.cup, valueOf(p, 'scoop'));
export const tuningOf = (p: Progress): Tuning => ({
  speed: valueOf(p, 'speed'), capacity: valueOf(p, 'capacity'), reach: valueOf(p, 'reach'), pull: valueOf(p, 'magnet'),
  call: valueOf(p, 'summon'), cup: cupOf(p), scoop: valueOf(p, 'scoop'), split: valueOf(p, 'split'),
});

// Shelves

export const isFull = (p: Progress, slot: number) => p.claims[slot] >= 0 && p.counts[slot] === slotful(kindAt(slot));
/** Whether anything has been put on a shelf yet. */
const isOpen = (p: Progress, shelf: number) => slotsOf(shelf).some((slot) => p.claims[slot] >= 0);
export const shelfDone = (p: Progress, shelf: number) => slotsOf(shelf).every((slot) => isFull(p, slot));
/** Pieces on the racks, jawbreakers in the jars, and both. */
export const placed = (p: Progress) => p.counts.reduce((a, b) => a + b, 0);
export const inJars = (p: Progress) => p.jarred.reduce((a, b) => a + b, 0);
export const away = (p: Progress) => placed(p) + inJars(p);
export const allDone = (p: Progress) => away(p) === STORE_COUNT;

/** Every slot a variety would be let into now. */
export const homes = (p: Progress, variety: number, among: number[] = SLOTS_FOR[kindOf(variety)] ?? []) =>
  among.filter((slot) => fits(p.claims, p.counts[slot], slot, variety));
const SLOTS_FOR = Object.fromEntries(Object.keys(STACK).map((kind) => [kind, SLOTS.flatMap((_, slot) => (kindAt(slot) === kind ? [slot] : []))]));
/** The slots worth pointing at: ones it has started, or else any it could start. */
export function best(p: Progress, variety: number): number[] {
  const all = homes(p, variety);
  const own = all.filter((slot) => p.claims[slot] === variety);
  return own.length ? own : all;
}

// Repairs

/** What can be paid for now: everything still broken, but only the next part of Gary. */
export const repairsLeft = (p: Progress): Job[] => {
  const left = REPAIRS.filter(({ id }) => !p.fixed.includes(id));
  const next = left.find(({ id }) => id.startsWith('gary'));
  return left.filter((job) => job === next || !job.id.startsWith('gary'));
};
export const canFix = (p: Progress, id: Repair) => repairsLeft(p).some((job) => job.id === id && job.price <= p.money);
export function fix(p: Progress, id: Repair): Progress {
  if (!canFix(p, id)) return p;
  return { ...p, money: p.money - REPAIRS.find((job) => job.id === id)!.price, fixed: [...p.fixed, id] };
}
/** How many of his three parts Gary has back. */
export const garyParts = (p: Progress) => p.fixed.filter((id) => id.startsWith('gary')).length;
/** He needs a head for it. */
export const canBuyHat = (p: Progress) => !p.hat && garyParts(p) === 3 && p.money >= HAT.price;
export const buyHat = (p: Progress): Progress => (canBuyHat(p) ? { ...p, hat: true, money: p.money - HAT.price } : p);

/** What a piece and a full slot pay. A store that looks better charges more. */
export const rates = (p: Progress) => ({
  piece: MONEY.piece + RATING.piece * Math.floor(p.fixed.length / RATING.repairsPerStar),
  slot: MONEY.slot + RATING.slot * p.fixed.length,
});
/**
 * The insurance. With every piece on the racks there is no more money to be had, so it makes up whatever
 * is missing for the rest of the repairs and the hat. Nobody gets stuck with half a bear.
 */
export function insured(p: Progress): Progress {
  const owed = REPAIRS.reduce((sum, { id, price }) => sum + (p.fixed.includes(id) ? 0 : price), p.hat ? 0 : HAT.price);
  return allDone(p) && p.money < owed ? { ...p, money: owed } : p;
}

export interface Payment {
  progress: Progress;
  money: number;
  /** The biggest thing this piece did. */
  finished: 'piece' | 'claim' | 'slot' | 'shelf';
}
/** A piece has landed in a slot, making `count` there. `haul` is how many this visit to the shelf has placed. */
export function pay(p: Progress, slot: number, variety: number, count: number, haul: number): Payment {
  const claim = count === 1;
  const counts = p.counts.map((n, i) => (i === slot ? count : n));
  const claims = p.claims.map((v, i) => (i === slot ? variety : v));
  const run = p.tally.run + 1;
  const counted = { ...p.tally, run, streak: Math.max(p.tally.streak, run), haul: Math.max(p.tally.haul, haul) };
  const next = { ...p, counts, claims, tally: counted };
  const full = isFull(next, slot);
  const whole = full && shelfDone(next, SLOTS[slot].shelf);
  const rate = rates(p);
  const money = rate.piece + (claim ? MONEY.claim : 0) + (full ? rate.slot : 0) + (whole ? MONEY.shelf : 0);
  return {
    progress: { ...next, money: p.money + money }, money,
    finished: whole ? 'shelf' : full ? 'slot' : claim ? 'claim' : 'piece',
  };
}

// Jars

/** What a jar takes now, given that the bowl counts as the first one until it is full. */
export const jarRoom = (p: Progress, jar: number) => (p.bowl ? JARS.holds : jar ? 0 : JARS.bowl) - p.jarred[jar];
/**
 * What tipping some jawbreakers into a jar would make it: what it is already, or else whichever of them there
 * is most of that has no jar yet. Null if there is no point.
 */
export function jarFor(p: Progress, jar: number, varieties: number[]): number | null {
  const own = p.jars[jar];
  if (jarRoom(p, jar) <= 0) return null;
  if (own >= 0) return varieties.includes(own) ? own : null;
  const free = varieties.filter((v) => !p.jars.includes(v));
  const many = (v: number) => free.filter((x) => x === v).length;
  return free.length ? free.reduce((a, b) => (many(b) > many(a) ? b : a)) : null;
}
/** One has landed in a jar, making `count` there. They are small, so it takes a few to be worth a piece. */
export function payJar(p: Progress, jar: number, variety: number, count: number): { progress: Progress; money: number; finished: 'one' | 'bowl' | 'jar' } {
  const rate = rates(p);
  const full = count === JARS.holds;
  const money = (count % JARS.each ? 0 : rate.piece) + (full ? rate.slot * 5 + MONEY.jar : 0);
  const bowl = p.bowl || count === JARS.bowl;
  return {
    progress: {
      ...p, bowl, money: p.money + money,
      jars: p.jars.map((v, i) => (i === jar ? variety : v)), jarred: p.jarred.map((n, i) => (i === jar ? count : n)),
    },
    money, finished: full ? 'jar' : bowl && !p.bowl ? 'bowl' : 'one',
  };
}

// Goals

/** How far along each thing that goals count is. */
export function statOf(p: Progress, stat: Stat): number {
  switch (stat) {
    case 'placed': return placed(p);
    case 'claimed': return p.claims.filter((v) => v >= 0).length;
    case 'full': return p.claims.filter((_, slot) => isFull(p, slot)).length;
    case 'opened': return SHELVES.filter((_, shelf) => isOpen(p, shelf)).length;
    case 'shelves': return SHELVES.filter((_, shelf) => shelfDone(p, shelf)).length;
    case 'bought': return TRACKS.reduce((sum, u) => sum + p.levels[u], 0);
    case 'spent': return statOf(p, 'bought') + p.fixed.length;
    case 'fixed': return p.fixed.length;
    case 'gary': return garyParts(p);
    case 'hat': return p.hat ? 1 : 0;
    case 'round': return inJars(p);
    case 'bowl': return p.bowl ? 1 : 0;
    case 'jars': return p.jarred.filter((n) => n === JARS.holds).length;
    default: return stat in STACK ? p.counts.reduce((sum, n, slot) => sum + (kindAt(slot) === stat ? n : 0), 0) : p.tally[stat as keyof Tally];
  }
}

/** Pays out every goal that has been reached and not paid for yet. */
export function award(p: Progress): { progress: Progress; won: number[] } {
  const won = GOALS.flatMap(([, stat, count], goal) => (!p.paid.includes(goal) && statOf(p, stat) >= count ? [goal] : []));
  if (!won.length) return { progress: p, won };
  return { won, progress: { ...p, paid: [...p.paid, ...won], money: p.money + won.reduce((sum, goal) => sum + GOALS[goal][3], 0) } };
}

// Saving

export interface Saved extends Restore {
  progress: Progress;
}
const VERSION = 3;
const KINDS_OF_ITEM = varietiesFor(STORE_COUNT, 'store');
/** Metres to a 16-bit number. The store is 20 m long, so this is about a third of a millimetre. */
const FINE = 3200;

function toText(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
const toBytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** What the page has to hand over. The rest of a Restore is in the progress. */
export type Kept = Pick<Saved, 'progress' | 'where' | 'poses' | 'loose'>;
/** Everything, down to where each piece is lying. About 90 KB. */
export function write({ progress, where, poses, loose }: Kept): string {
  const packed = new Int16Array(STORE_COUNT * STRIDE);
  if (poses) {
    for (let i = 0; i < STORE_COUNT; i++) {
      if (where[i]) continue;
      for (let j = 0; j < STRIDE; j++) {
        const o = i * STRIDE + j;
        packed[o] = Math.round(Math.max(-1, Math.min(1, j < 3 ? (poses[o] * FINE) / 32767 : poses[o])) * 32767);
      }
    }
  }
  return JSON.stringify({
    version: VERSION, ...progress, loose, where: toText(where), poses: poses && toText(new Uint8Array(packed.buffer)),
  });
}

/** Reads what write() wrote. Null if it is not one of ours, or from a store with different stock. One from before the jars only knows about the rest. */
export function read(text: string | null): Saved | null {
  try {
    const s = JSON.parse(text ?? 'null');
    if (s?.version === 2) return moved(s);
    if (s?.version !== VERSION) return null;
    const said = toBytes(s.where);
    if (![PACKED, STORE_COUNT].includes(said.length) || said.some((w) => w > SHELVED)) return null;
    const old = said.length === PACKED;
    const where = new Uint8Array(STORE_COUNT);
    where.set(said);
    let poses: Float32Array | null = null;
    if (s.poses) {
      const packed = new Int16Array(toBytes(s.poses).buffer);
      if (packed.length !== said.length * STRIDE) return null;
      poses = Float32Array.from(packed, (n, o) => (o % STRIDE < 3 ? n / FINE : n / 32767));
    }
    return checked(s, where, poses, !!s.loose || old);
  } catch {
    return null;
  }
}

/** Repairs that can really have been made. A save from before there were any has none, and keeps its shelves. */
function fixedIn(s: Partial<Progress>): Pick<Progress, 'fixed' | 'hat'> {
  const said = Array.isArray(s.fixed) ? s.fixed : [];
  const parts = ['gary1', 'gary2', 'gary3'];
  const whole = parts.findIndex((id) => !said.includes(id as Repair));
  const lost = whole < 0 ? [] : parts.slice(whole);
  const fixed = [...new Set(said)].filter((id) => REPAIRS.some((job) => job.id === id) && !lost.includes(id));
  return { fixed, hat: !!s.hat && !lost.length };
}
const whole = (n: unknown, most: number) => Math.min(most, Math.max(0, Math.floor(Number(n)) || 0));
const boughtIn = (s: Partial<Progress>) => levels((u) => whole(s.levels?.[u], UPGRADES[u].prices.length));

/** A save from before the store had so many racks. Nothing on them fits any more, but the shopping was honest. */
function moved(s: Partial<Progress>): Saved {
  const progress = { ...newGame(), money: whole(s.money, 1e6), levels: boughtIn(s) };
  const { claims, counts, jars, jarred, bowl } = progress;
  return { progress, where: new Uint8Array(STORE_COUNT), claims, counts, jars, jarred, bowl, poses: null, loose: false };
}

/** Puts a save back together, making sure that no part of it disagrees with another. */
function checked(s: Partial<Progress>, where: Uint8Array, poses: Float32Array | null, loose: boolean): Saved {
  // What is on the racks has the last word. Then the slots get as much of it as they claim to.
  const left = VARIETIES.map(() => 0);
  where.forEach((place, i) => place === SHELVED && left[KINDS_OF_ITEM[i]]++);
  const claims = SLOTS.map(() => -1);
  const counts = SLOTS.map(() => 0);
  const put = (slot: number, v: number, most: number) => {
    if (!left[v] || !fits(claims, 0, slot, v)) return;
    claims[slot] = v;
    counts[slot] = Math.min(left[v], most);
    left[v] -= counts[slot];
  };
  SLOTS.forEach((_, slot) => {
    const v = Number(s.claims?.[slot] ?? -1);
    if (Number.isInteger(v) && v >= 0 && v < VARIETIES.length) put(slot, v, whole(s.counts?.[slot], slotful(kindAt(slot))));
  });
  // Anything over goes wherever there is room.
  left.forEach((_, v) => {
    SLOTS.forEach((_, slot) => {
      const more = claims[slot] === v ? Math.min(left[v], slotful(kindAt(slot)) - counts[slot]) : 0;
      counts[slot] += more;
      left[v] -= more;
    });
    SLOTS.forEach((_, slot) => left[v] && put(slot, v, slotful(kindAt(slot))));
  });
  const round = jarsIn(s, left);
  return {
    where, poses, loose, claims, counts, ...round,
    progress: {
      money: whole(s.money, 1e6), levels: boughtIn(s), ...fixedIn(s), claims, counts, ...round,
      tally: tally((c) => whole(s.tally?.[c], 1e7)), seconds: whole(s.seconds, 1e7),
      paid: [...new Set(s.paid ?? [])].filter((goal) => GOALS[goal]),
    },
  };
}

/** The jars, going by how many of each sort are away. They keep the jars they said they had, if that makes sense. */
function jarsIn(s: Partial<Progress>, left: number[]): Pick<Progress, 'jars' | 'jarred' | 'bowl'> {
  const { jars, jarred } = newGame();
  const has = ROUNDS.filter((v) => left[v] > 0);
  for (const v of has) {
    const said = s.jars?.indexOf(v) ?? -1;
    if (said >= 0 && said < JARS.count && jars[said] < 0) jars[said] = v;
  }
  for (const v of has) if (!jars.includes(v)) jars[jars.indexOf(-1)] = v;
  jars.forEach((v, jar) => (jarred[jar] = v < 0 ? 0 : left[v]));
  // More than fits in the bowl, or in anything but the first jar, can only have got there after it was filled.
  const bowl = !!s.bowl || jarred[0] >= JARS.bowl || jarred.some((n, jar) => jar > 0 && n > 0);
  return { jars, jarred, bowl };
}

const PREFIX = 'AFTERSHOCK3-';
/** The repairs and the hat are bits too, at the far end of the ones for goals, where older codes have noughts. */
const FIXED_AT = 112;
const HAT_AT = 127;
/** The numbers in a code, then a byte per level, a byte and a half per slot, a bit per goal, and a bit per piece. */
const numbers = (p: Progress) => [p.money, p.seconds, ...FIRST_COUNTED.map((c) => p.tally[c])];
const PARTS = { check: 2, numbers: (2 + FIRST_COUNTED.length) * 4, levels: FIRST_TRACKS.length, claims: SLOTS.length, counts: Math.ceil(SLOTS.length / 2), goals: 16, pieces: Math.ceil(PACKED / 8) };
/** Then, since there have been jars: a byte for whose each one is and one for how full, the bowl, the new levels, and the new count. */
const JAR_PARTS = { jars: JARS.count, jarred: JARS.count, bowl: 1, levels: LOCKED.size, splits: 4 };
const sum = (parts: Record<string, number>) => Object.values(parts).reduce((a, b) => a + b, 0);
const OLD_SIZE = sum(PARTS);
const SIZE = OLD_SIZE + sum(JAR_PARTS);
/** A tiny check that a pasted code came through whole. */
const sumOf = (bytes: Uint8Array) => bytes.reduce((sum, b) => (sum * 31 + b) & 0xffff, 7);
const setBit = (bytes: Uint8Array, at: number, n: number) => (bytes[at + (n >> 3)] |= 1 << (n & 7));
const getBit = (bytes: Uint8Array, at: number, n: number) => (bytes[at + (n >> 3)] >> (n & 7)) & 1;

/**
 * The progress as a code short enough to paste into a message. It knows what is on the shelves but not
 * where the rest was lying, so everything else goes back to where the earthquake left it.
 */
export function toCode(p: Progress, where: Uint8Array): string {
  const bytes = new Uint8Array(SIZE);
  const view = new DataView(bytes.buffer);
  let at = PARTS.check;
  for (const n of numbers(p)) {
    view.setUint32(at, Math.floor(n));
    at += 4;
  }
  for (const u of FIRST_TRACKS) bytes[at++] = p.levels[u];
  for (const v of p.claims) bytes[at++] = v < 0 ? 255 : v;
  // No slot holds more than 15.
  p.counts.forEach((n, slot) => (bytes[at + (slot >> 1)] |= n << ((slot & 1) * 4)));
  at += PARTS.counts;
  for (const goal of p.paid) setBit(bytes, at, goal);
  REPAIRS.forEach(({ id }, n) => p.fixed.includes(id) && setBit(bytes, at, FIXED_AT + n));
  if (p.hat) setBit(bytes, at, HAT_AT);
  at += PARTS.goals;
  where.forEach((place, i) => place === SHELVED && i < PACKED && setBit(bytes, at, i));
  at += PARTS.pieces;
  for (const v of p.jars) bytes[at++] = v < 0 ? 255 : v;
  for (const n of p.jarred) bytes[at++] = n;
  bytes[at++] = p.bowl ? 1 : 0;
  for (const u of LOCKED) bytes[at++] = p.levels[u];
  view.setUint32(at, p.tally.splits);
  view.setUint16(0, sumOf(bytes.subarray(PARTS.check)));
  return PREFIX + toText(bytes);
}

export function fromCode(code: string): Saved | null {
  try {
    const text = code.replace(/\s+/g, '');
    if (!text.startsWith(PREFIX)) return null;
    const bytes = toBytes(text.slice(PREFIX.length));
    const view = new DataView(bytes.buffer);
    if (![OLD_SIZE, SIZE].includes(bytes.length) || view.getUint16(0) !== sumOf(bytes.subarray(PARTS.check))) return null;
    let at = PARTS.check;
    const number = () => view.getUint32((at += 4) - 4);
    const money = number();
    const seconds = number();
    const counted = tally((c) => (FIRST_COUNTED.includes(c) ? number() : 0));
    const bought = levels((u) => (LOCKED.has(u) ? 0 : bytes[at++]));
    const claims = SLOTS.map(() => (bytes[at] === 255 ? (at++, -1) : bytes[at++]));
    const counts = SLOTS.map((_, slot) => (bytes[at + (slot >> 1)] >> ((slot & 1) * 4)) & 15);
    at += PARTS.counts;
    const paid = GOALS.flatMap((_, goal) => (getBit(bytes, at, goal) ? [goal] : []));
    const fixed = REPAIRS.flatMap(({ id }, n) => (getBit(bytes, at, FIXED_AT + n) ? [id] : []));
    const hat = !!getBit(bytes, at, HAT_AT);
    at += PARTS.goals;
    const where = Uint8Array.from({ length: STORE_COUNT }, (_, i) => (i < PACKED && getBit(bytes, at, i) ? SHELVED : 0));
    at += PARTS.pieces;
    const progress: Partial<Progress> = { money, seconds, tally: counted, levels: bought, fixed, hat, claims, counts, paid };
    if (bytes.length === SIZE) {
      const jars = Array.from({ length: JARS.count }, () => bytes[at++]);
      const jarred = jars.map(() => bytes[at++]);
      progress.jars = jars.map((v) => (v === 255 ? -1 : v));
      progress.bowl = !!bytes[at++];
      for (const u of LOCKED) bought[u] = bytes[at++];
      counted.splits = view.getUint32(at);
      // One jawbreaker is as good as another, so a code only says how many. The first ones will do.
      const left = VARIETIES.map((_, v) => jarred[jars.indexOf(v)] ?? 0);
      KINDS_OF_ITEM.forEach((v, i) => isRound(v) && left[v]-- > 0 && (where[i] = SHELVED));
    }
    return checked(progress, where, null, true);
  } catch {
    return null;
  }
}

const KEY = 'aftershock-game';
/** For browsers that will not store anything: good until the page closes. */
let spare: string | null = null;
/**
 * Local storage and not IndexedDB, because it writes before it returns. A phone that is being put away
 * does not wait for anything slower. Returns whether it was kept.
 */
export function keep(saved: Kept): boolean {
  spare = write(saved);
  try {
    localStorage.setItem(KEY, spare);
    return true;
  } catch {
    return false;
  }
}
export function kept(): Saved | null {
  try {
    return read(localStorage.getItem(KEY)) ?? read(spare);
  } catch {
    return read(spare);
  }
}
export { HELD, SHELVED };
