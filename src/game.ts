// The rules: which slot takes what, what a piece pays, what upgrades cost, the goals, and what a saved
// game looks like. No DOM.
import { GOALS, HAT, MONEY, RATING, REPAIRS, SHELVES, STACK, UPGRADES, type Job, type Repair, type Stat, type Upgrade } from './config.ts';
import { HELD, SHELVED, fits } from './sim/hands.ts';
import { STORE_COUNT, VARIETIES, kindOf, slotful, varietiesFor } from './sim/items.ts';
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
  tally: Tally;
  /** Goals that have paid out, by their place in GOALS. */
  paid: number[];
  /** Time played. */
  seconds: number;
}

export const TRACKS = Object.keys(UPGRADES) as Upgrade[];
const COUNTED: (keyof Tally)[] = ['grabbed', 'walked', 'tipped', 'pulled', 'revealed', 'summoned', 'haul', 'streak', 'run', 'wrong'];
const levels = (of: (u: Upgrade) => number) => Object.fromEntries(TRACKS.map((u) => [u, of(u)])) as Record<Upgrade, number>;
const tally = (of: (c: keyof Tally) => number) => Object.fromEntries(COUNTED.map((c) => [c, of(c)])) as unknown as Tally;

export const newGame = (): Progress => ({
  money: 0, levels: levels(() => 0), fixed: [], hat: false, claims: SLOTS.map(() => -1), counts: SLOTS.map(() => 0), tally: tally(() => 0),
  paid: [], seconds: 0,
});

// Upgrades

export const valueOf = (p: Progress, upgrade: Upgrade) => UPGRADES[upgrade].values[p.levels[upgrade]];
/** What the next level costs, or null when there is none. */
export const priceOf = (p: Progress, upgrade: Upgrade): number | null => UPGRADES[upgrade].prices[p.levels[upgrade]] ?? null;
export const canBuy = (p: Progress, upgrade: Upgrade) => (priceOf(p, upgrade) ?? Infinity) <= p.money;

export function buy(p: Progress, upgrade: Upgrade): Progress {
  if (!canBuy(p, upgrade)) return p;
  return { ...p, money: p.money - priceOf(p, upgrade)!, levels: { ...p.levels, [upgrade]: p.levels[upgrade] + 1 } };
}
export const tuningOf = (p: Progress): Tuning => ({
  speed: valueOf(p, 'speed'), capacity: valueOf(p, 'capacity'), reach: valueOf(p, 'reach'), pull: valueOf(p, 'magnet'),
  call: valueOf(p, 'summon'),
});

// Shelves

export const isFull = (p: Progress, slot: number) => p.claims[slot] >= 0 && p.counts[slot] === slotful(kindAt(slot));
/** Whether anything has been put on a shelf yet. */
const isOpen = (p: Progress, shelf: number) => slotsOf(shelf).some((slot) => p.claims[slot] >= 0);
export const shelfDone = (p: Progress, shelf: number) => slotsOf(shelf).every((slot) => isFull(p, slot));
export const placed = (p: Progress) => p.counts.reduce((a, b) => a + b, 0);
export const allDone = (p: Progress) => placed(p) === STORE_COUNT;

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

/** Everything, down to where each piece is lying. About 60 KB. */
export function write({ progress, where, poses, loose }: Omit<Saved, 'claims' | 'counts'>): string {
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

/** Reads what write() wrote. Null if it is not one of ours, or from a store with different stock. */
export function read(text: string | null): Saved | null {
  try {
    const s = JSON.parse(text ?? 'null');
    if (s?.version === 2) return moved(s);
    if (s?.version !== VERSION) return null;
    const where = toBytes(s.where);
    if (where.length !== STORE_COUNT || where.some((w) => w > SHELVED)) return null;
    let poses: Float32Array | null = null;
    if (s.poses) {
      const packed = new Int16Array(toBytes(s.poses).buffer);
      if (packed.length !== STORE_COUNT * STRIDE) return null;
      poses = Float32Array.from(packed, (n, o) => (o % STRIDE < 3 ? n / FINE : n / 32767));
    }
    return checked(s, where, poses, !!s.loose);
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
  return { progress, where: new Uint8Array(STORE_COUNT), claims: progress.claims, counts: progress.counts, poses: null, loose: false };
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
  return {
    where, poses, loose, claims, counts,
    progress: {
      money: whole(s.money, 1e6), levels: boughtIn(s), ...fixedIn(s), claims, counts,
      tally: tally((c) => whole(s.tally?.[c], 1e7)), seconds: whole(s.seconds, 1e7),
      paid: [...new Set(s.paid ?? [])].filter((goal) => GOALS[goal]),
    },
  };
}

const PREFIX = 'AFTERSHOCK3-';
/** The repairs and the hat are bits too, at the far end of the ones for goals, where older codes have noughts. */
const FIXED_AT = 112;
const HAT_AT = 127;
/** The numbers in a code, then a byte per level, a byte and a half per slot, a bit per goal, and a bit per piece. */
const numbers = (p: Progress) => [p.money, p.seconds, ...COUNTED.map((c) => p.tally[c])];
const PARTS = { check: 2, numbers: (2 + COUNTED.length) * 4, levels: TRACKS.length, claims: SLOTS.length, counts: Math.ceil(SLOTS.length / 2), goals: 16, pieces: Math.ceil(STORE_COUNT / 8) };
const SIZE = Object.values(PARTS).reduce((a, b) => a + b, 0);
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
  for (const u of TRACKS) bytes[at++] = p.levels[u];
  for (const v of p.claims) bytes[at++] = v < 0 ? 255 : v;
  // No slot holds more than 15.
  p.counts.forEach((n, slot) => (bytes[at + (slot >> 1)] |= n << ((slot & 1) * 4)));
  at += PARTS.counts;
  for (const goal of p.paid) setBit(bytes, at, goal);
  REPAIRS.forEach(({ id }, n) => p.fixed.includes(id) && setBit(bytes, at, FIXED_AT + n));
  if (p.hat) setBit(bytes, at, HAT_AT);
  at += PARTS.goals;
  where.forEach((place, i) => place === SHELVED && setBit(bytes, at, i));
  view.setUint16(0, sumOf(bytes.subarray(PARTS.check)));
  return PREFIX + toText(bytes);
}

export function fromCode(code: string): Saved | null {
  try {
    const text = code.replace(/\s+/g, '');
    if (!text.startsWith(PREFIX)) return null;
    const bytes = toBytes(text.slice(PREFIX.length));
    const view = new DataView(bytes.buffer);
    if (bytes.length !== SIZE || view.getUint16(0) !== sumOf(bytes.subarray(PARTS.check))) return null;
    let at = PARTS.check;
    const number = () => view.getUint32((at += 4) - 4);
    const money = number();
    const seconds = number();
    const counted = tally(number);
    const bought = levels(() => bytes[at++]);
    const claims = SLOTS.map(() => (bytes[at] === 255 ? (at++, -1) : bytes[at++]));
    const counts = SLOTS.map((_, slot) => (bytes[at + (slot >> 1)] >> ((slot & 1) * 4)) & 15);
    at += PARTS.counts;
    const paid = GOALS.flatMap((_, goal) => (getBit(bytes, at, goal) ? [goal] : []));
    const fixed = REPAIRS.flatMap(({ id }, n) => (getBit(bytes, at, FIXED_AT + n) ? [id] : []));
    const hat = !!getBit(bytes, at, HAT_AT);
    at += PARTS.goals;
    const where = Uint8Array.from({ length: STORE_COUNT }, (_, i) => (getBit(bytes, at, i) ? SHELVED : 0));
    return checked({ money, seconds, tally: counted, levels: bought, fixed, hat, claims, counts, paid }, where, null, true);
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
export function keep(saved: Omit<Saved, 'claims' | 'counts'>): boolean {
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
