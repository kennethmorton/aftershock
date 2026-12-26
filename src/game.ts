// The rules: what a piece pays, what upgrades cost, and what a saved game looks like. No DOM.
import { COINS, SECTIONS, UPGRADES, type Upgrade } from './config.ts';
import { HELD, SHELVED } from './sim/hands.ts';
import { STORE_COUNT, VARIETIES, sectionOf, stockOf, varietiesFor } from './sim/items.ts';
import { rowOf, slotsOf } from './sim/shelf.ts';
import type { Restore } from './sim/protocol.ts';
import { STRIDE } from './sim/stock.ts';

export interface Progress {
  coins: number;
  /** Levels bought, 0 to 3. */
  levels: Record<Upgrade, number>;
  /** The section being worked on: an index into SECTIONS, or null before the first is picked. */
  section: number | null;
  /** Pieces on the shelf, by variety. */
  shelf: number[];
  /** Time played, and pieces tried in the wrong slot. */
  seconds: number;
  wrong: number;
}

export const newGame = (): Progress => ({
  coins: 0, levels: { speed: 0, capacity: 0, radar: 0 }, section: null, shelf: VARIETIES.map(() => 0), seconds: 0, wrong: 0,
});

export const valueOf = (p: Progress, upgrade: Upgrade) => UPGRADES[upgrade].values[p.levels[upgrade]];
/** What the next level costs, or null when there is none. */
export const priceOf = (p: Progress, upgrade: Upgrade): number | null => UPGRADES[upgrade].prices[p.levels[upgrade]] ?? null;
export const canBuy = (p: Progress, upgrade: Upgrade) => (priceOf(p, upgrade) ?? Infinity) <= p.coins;

export function buy(p: Progress, upgrade: Upgrade): Progress {
  if (!canBuy(p, upgrade)) return p;
  return { ...p, coins: p.coins - priceOf(p, upgrade)!, levels: { ...p.levels, [upgrade]: p.levels[upgrade] + 1 } };
}

const STOCK = SECTIONS.map((_, section) => slotsOf(section).reduce((sum, v) => sum + stockOf(v), 0));
export const stockIn = (section: number) => STOCK[section];
export const shelvedIn = (p: Progress, section: number) => slotsOf(section).reduce((sum, v) => sum + p.shelf[v], 0);
export const isDone = (p: Progress, section: number) => shelvedIn(p, section) === stockIn(section);
export const allDone = (p: Progress) => SECTIONS.every((_, section) => isDone(p, section));

export interface Payment {
  progress: Progress;
  coins: number;
  /** The biggest thing this piece finished. */
  finished: 'piece' | 'row' | 'slot' | 'section';
}
/** A piece has landed in its slot, making `count` there. */
export function pay(p: Progress, variety: number, count: number): Payment {
  const section = sectionOf(variety);
  const shelf = p.shelf.map((n, v) => (v === variety ? count : n));
  const next = { ...p, shelf };
  const row = count % rowOf(SECTIONS[section]) === 0;
  const slot = count === stockOf(variety);
  const whole = slot && isDone(next, section);
  const coins = COINS.piece + (row ? COINS.row : 0) + (slot ? COINS.slot : 0) + (whole ? COINS.section : 0);
  return {
    progress: { ...next, coins: p.coins + coins }, coins,
    finished: whole ? 'section' : slot ? 'slot' : row ? 'row' : 'piece',
  };
}

// Saving

export interface Saved extends Restore {
  progress: Progress;
}
const VERSION = 1;
const KINDS_OF_ITEM = varietiesFor(STORE_COUNT, 'store');
/** Metres to a 16-bit number. The store is 18 m long, so this is about a third of a millimetre. */
const FINE = 3200;

function toText(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
const toBytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** The shelf counts always follow from where the items are, so the two can never disagree. */
function shelfFrom(where: Uint8Array): number[] {
  const shelf = VARIETIES.map(() => 0);
  where.forEach((place, i) => place === SHELVED && shelf[KINDS_OF_ITEM[i]]++);
  return shelf;
}

/** Everything, down to where each piece is lying. About 50 KB. */
export function write({ progress, where, poses, loose }: Saved): string {
  const { coins, levels, section, seconds, wrong } = progress;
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
    version: VERSION, coins, levels, section, seconds, wrong, loose, where: toText(where),
    poses: poses && toText(new Uint8Array(packed.buffer)),
  });
}

/** Reads what write() wrote. Null if it is not one of ours, or from a store with different stock. */
export function read(text: string | null): Saved | null {
  try {
    const s = JSON.parse(text ?? 'null');
    if (s?.version !== VERSION) return null;
    const where = toBytes(s.where);
    if (where.length !== STORE_COUNT || where.some((w) => w > SHELVED)) return null;
    let poses: Float32Array | null = null;
    if (s.poses) {
      const packed = new Int16Array(toBytes(s.poses).buffer);
      if (packed.length !== STORE_COUNT * STRIDE) return null;
      poses = Float32Array.from(packed, (n, o) => (o % STRIDE < 3 ? n / FINE : n / 32767));
    }
    return { progress: checked(s, where), where, poses, loose: !!s.loose };
  } catch {
    return null;
  }
}

function checked(s: Partial<Progress>, where: Uint8Array): Progress {
  const whole = (n: unknown, most: number) => Math.min(most, Math.max(0, Math.floor(Number(n)) || 0));
  return {
    coins: whole(s.coins, 1e6),
    levels: { speed: whole(s.levels?.speed, 3), capacity: whole(s.levels?.capacity, 3), radar: whole(s.levels?.radar, 3) },
    section: s.section === null || s.section === undefined ? null : whole(s.section, SECTIONS.length - 1),
    seconds: whole(s.seconds, 1e7), wrong: whole(s.wrong, 65535), shelf: shelfFrom(where),
  };
}

const PREFIX = 'AFTERSHOCK1-';
const HEADER = 14;
/** A tiny check that a pasted code came through whole. */
const sumOf = (bytes: Uint8Array) => bytes.reduce((sum, b) => (sum * 31 + b) & 0xffff, 7);

/**
 * The progress as a code short enough to paste into a message. It knows what is on the shelves but not
 * where the rest was lying, so everything else goes back to where the earthquake left it.
 */
export function toCode({ coins, levels, section, seconds, wrong }: Progress, where: Uint8Array): string {
  const bytes = new Uint8Array(HEADER + Math.ceil(STORE_COUNT / 8));
  const view = new DataView(bytes.buffer);
  view.setUint32(2, coins);
  view.setUint8(6, levels.speed | (levels.capacity << 2) | (levels.radar << 4));
  view.setUint8(7, section ?? 255);
  view.setUint32(8, Math.floor(seconds));
  view.setUint16(12, Math.min(65535, wrong));
  where.forEach((place, i) => {
    if (place === SHELVED) bytes[HEADER + (i >> 3)] |= 1 << (i & 7);
  });
  view.setUint16(0, sumOf(bytes.subarray(2)));
  return PREFIX + toText(bytes);
}

export function fromCode(code: string): Saved | null {
  try {
    const text = code.replace(/\s+/g, '');
    if (!text.startsWith(PREFIX)) return null;
    const bytes = toBytes(text.slice(PREFIX.length));
    const view = new DataView(bytes.buffer);
    if (bytes.length !== HEADER + Math.ceil(STORE_COUNT / 8) || view.getUint16(0) !== sumOf(bytes.subarray(2))) return null;
    const where = Uint8Array.from({ length: STORE_COUNT }, (_, i) => ((bytes[HEADER + (i >> 3)] >> (i & 7)) & 1 ? SHELVED : 0));
    const levels = view.getUint8(6);
    const section = view.getUint8(7);
    return {
      progress: checked({
        coins: view.getUint32(2), levels: { speed: levels & 3, capacity: (levels >> 2) & 3, radar: (levels >> 4) & 3 },
        section: section === 255 ? null : section, seconds: view.getUint32(8), wrong: view.getUint16(12),
      }, where),
      where, poses: null, loose: true,
    };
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
export function keep(saved: Saved): boolean {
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
