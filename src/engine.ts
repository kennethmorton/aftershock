// Ties the worker, the picture and the thumbs together, and runs the benchmark and the soak.
// React reads `state` and calls the public methods. Nothing per-frame goes through React.
import {
  BUDGET, COUNTS, HANDS, JARS, LAYOUTS, LAYOUT_NAMES, PHYSICS, PLAYER, POWERS, REGISTER, SHELF, SHELVES, REPAIRS, SOAK, TAG, TILT, VIEW, WALK,
  roomFor, type Job, type Layout, type Power, type Repair, type Upgrade,
} from './config.ts';
import {
  HELD, SHELVED, TRACKS, allDone, award, best, buy, buyHat, canBuy, canBuyHat, canFix, fix, fromCode, homes, insured, jarFor, jarRoom, keep, kept, newGame, pay, payJar, placed, rates,
  repairsLeft, toCode, tuningOf,
  valueOf, type Progress, type Saved, type Tally,
} from './game.ts';
import { clearRows, loadRows, saveRows, type Row, type SoakRow } from './results.ts';
import { KINDS, PACKED, STORE_COUNT, VARIETIES, isRound, kindOf, slotful, varietiesFor, varietyName } from './sim/items.ts';
import { BOWL, jarAt, jarUnder } from './sim/jars.ts';
import { SLOTS, kindAt, slotAt, slotsOf, toLocal, toWorld, widthOf } from './sim/shelf.ts';
import { furnitureAt, sees } from './sim/sight.ts';
import type { FromWorker, Load, StepMessage, ToWorker, Tuning } from './sim/protocol.ts';
import { MOVED_STRIDE } from './sim/protocol.ts';
import { STRIDE } from './sim/stock.ts';
import { spawnWorker } from './sim/spawn.ts';
import { Ambience } from './view/ambience.ts';
import { rest, setMuted, sounds, unlock } from './view/audio.ts';
import { AutoTilt, between, eyePose, garyPose, sortingPose } from './view/camera.ts';
import { Controls } from './view/controls.ts';
import { Recording, mean, percentile, rates as frameRates } from './view/meter.ts';
import { cast, pick, type Vec } from './view/pick.ts';
import { Playback } from './view/playback.ts';
import { Radio } from './view/radio.ts';
import { Sharpness } from './view/sharpness.ts';
import { StoreView } from './view/scene.ts';

export interface Readout {
  fps: number;
  low: number;
  step: number;
  bodies: number;
  awake: number;
  draws: number;
  /** Physics steps done against steps wanted. Below 1 the game is running slow. */
  speed: number;
  resolution: number;
}

/** The few things that nobody can be expected to guess. */
export type Lesson = 'walk' | 'look' | 'grab' | 'rack';

export interface EngineState {
  lessons: Lesson[];
  shadows: boolean;
  load: Load;
  loading: boolean;
  readout: Readout;
  /** What the harness is doing, or null when a person is playing. */
  job: { kind: 'benchmark' | 'soak'; label: string; progress: number } | null;
  /** The browser would not promise to keep the screen on, so somebody has to keep poking it. */
  mayDoze: boolean;
  rows: Row[];
  soak: SoakRow[];
  soakLoad: Load | null;
  notice: string | null;
  /** Held items by variety, in the order each variety was first picked up. */
  basket: Stack[];
  /** The variety in hand. While there is one, taps put it down instead of picking things up. */
  inHand: number | null;
  /** The variety the powers look for. */
  target: number | null;
  /** When each power can be used again, on the performance.now() clock. */
  ready: Record<Power, number>;
  cooldowns: boolean;
  sound: boolean;
  /** A few words that go away by themselves. */
  hint: string | null;
  // The game
  game: Progress;
  /** The basket, one place each, so a piece stays under the thumb that is reaching for it. */
  cells: (number | null)[];
  /** The jawbreakers in the cup, oldest first. */
  cup: number[];
  /** The held piece that the next tap on a slot will place. Out on the floor, the one to drop or be shown the way for. */
  chosen: number | null;
  /** Held pieces that are out of the basket for the moment: on a finger, or in the air. */
  out: number[];
  /** The shelf that the camera is square on to, or null out on the floor. */
  docked: number | null;
  /** What it is all about, once, at the start. */
  intro: boolean;
  /** Looking at the list of goals. */
  goals: boolean;
  /** Everything is back where it belongs. */
  finished: boolean;
  /** Goals that have just been reached, waiting to be shown off one at a time. */
  won: number[];
  /** Near enough to the register to spend, and doing so. */
  atRegister: boolean;
  shopping: boolean;
  /** The broken thing the player is standing at, or null. */
  atTag: Job | null;
  /** Watching Gary for a few seconds. */
  watching: boolean;
  /** Counts repairs, so that the page can blink once for each. */
  blinks: number;
  /** Whether the radio is playing, once it can. */
  music: boolean;
  /** This browser would not keep the game. */
  unsaved: boolean;
}

export interface Stack {
  variety: number;
  items: number[];
}
const NOTHING_USED: Record<Power, number> = { reveal: 0, magnet: 0, summon: 0, split: 0 };

export const isPhone = window.matchMedia('(pointer: coarse)').matches;
export const budget = isPhone ? BUDGET.phone : BUDGET.computer;

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

class Stopped extends Error {}

export class Engine {
  state: EngineState;
  readonly controls: Controls;
  private view: StoreView;
  private worker: Worker;
  private canvas: HTMLCanvasElement;
  private listeners = new Set<() => void>();
  private playback: Playback | null = null;
  private run = 0;
  private lastFrame = 0;
  private lastWish = { x: 0, z: 0 };
  private sharpness = new Sharpness();
  /** Most recent frames and steps, for the live readout. */
  private recentFrames: { at: number; ms: number }[] = [];
  private recentSteps: { at: number; ms: number }[] = [];
  private last: StepMessage | null = null;
  private recording: Recording | null = null;
  private walkDone = false;
  private onLoaded: ((error?: Error) => void) | null = null;
  private stopJob: ((reason: string) => void) | null = null;
  private varieties: Uint8Array = new Uint8Array(0);
  private hintTimer = 0;
  // Sorting
  private tilt = new AutoTilt();
  /** 0 is on the player's shoulders, 1 is square on to the shelf. */
  private swing = 0;
  /** The shelf the camera is on its way to or from. */
  private sorting = 0;
  /** Going straight from one rack to the one beside it: which it was, and how far along the camera is. */
  private from = { shelf: 0, at: 1 };
  /** Off after leaving the shelf, until the player has walked away from it. */
  private canDock = true;
  /** Walking backwards from a shelf, and for how many more seconds. */
  private backing = { shelf: 0, left: 0 };
  private wasCaptured = false;
  private leaving = 0;
  /** Time played since the last save was read. */
  private playedMs = 0;
  /** HELD, SHELVED or neither for every piece: what a save needs to know. */
  private where: Uint8Array = new Uint8Array(0);
  /** Something the player did may still be in the air until this time. */
  private busyUntil = 0;
  /** The register has been mentioned since the last purchase. */
  private told = false;
  /** Seconds on the floor since then, or since anything was bought. */
  private quiet = 0;
  /** The last variety picked up or pointed at, for the nose. */
  private scent: number | null = null;
  /** Pieces placed since walking up to this shelf. */
  private haul = 0;
  /** Metres walked that have not been counted yet, and seconds spent leaning on a shelf. */
  private walked = 0;
  private pushing = 0;
  private wonTimer = 0;
  /** Jawbreakers on their way to a jar, so that the noise and the saving can wait for the last of them. */
  private pouring = 0;
  private pouredAt = 0;
  /** What a jawbreaker is for has been explained. */
  private toldJars = false;
  /** Pieces the worker has been asked to put on the shelf, still shown where they were let go. */
  private sent = new Set<number>();
  /** How many of those are on their way to each slot. */
  private coming = SLOTS.map(() => 0);
  private radio = new Radio();
  private ambience = new Ambience();
  /** Of the pieces that moved in the last step, how many were jawbreakers. */
  private round = 0;
  /** How far the player has turned, and how long they have had something in the basket, for as long as they need telling. */
  private turned = 0;
  private lastYaw = 0;
  private carrying = 0;
  /** The look at Gary: when it began, whether the ground is going to move, and what comes after it. */
  private scene: { from: number; quake: boolean; shook: boolean; then: () => void } | null = null;
  /** What the picture was last made to fit: width, height, and pixels in each. */
  private shape: [number, number, number] = [0, 0, 0];
  private wakeLock: { release(): Promise<void> } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.view = new StoreView(canvas);
    this.controls = new Controls(canvas);
    this.state = {
      load: STORE_LOAD,
      loading: true,
      readout: { fps: 0, low: 0, step: 0, bodies: 0, awake: 0, draws: 0, speed: 1, resolution: 1 },
      job: null, mayDoze: false, rows: loadRows(), soak: [], soakLoad: null, notice: null,
      basket: [], inHand: null, target: null, ready: NOTHING_USED, cooldowns: true, ...preferred(), blinks: 0, hint: null,
      ...emptyHands(STORE_LOAD.layout, newGame()), game: newGame(), unsaved: false,
    };
    this.controls.onTap = this.tap;
    this.controls.onPut = this.putNext;
    this.controls.onKey = this.key;
    this.worker = spawnWorker();
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data);
    this.worker.onerror = (e) => this.set({ notice: `The physics worker died: ${e.message || 'it did not say why'}`, loading: false });
    this.view.shade(this.state.shadows);
    document.addEventListener('visibilitychange', this.visibility);
    window.addEventListener('pagehide', () => this.save());
    for (const event of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(event, unlock, { passive: true });
    // Wrappers and labels are painted once, so the lettering has to be here first. But not for ever.
    const font = "'Barlow Condensed'";
    const fonts = Promise.all([document.fonts.load(`700 46px ${font}`), document.fonts.load(`500 36px ${font}`)]).catch(() => {});
    void Promise.race([fonts, new Promise((done) => setTimeout(done, 2000))]).then(() => this.openStore(kept()));
    requestAnimationFrame(this.frame);
    setInterval(this.refresh, 400);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(change: Partial<EngineState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
  private send(message: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer);
  }

  // Loading

  load(change: Partial<Load>, saved: Saved | null = null): Promise<void> {
    const load = { ...this.state.load, ...change };
    const game = saved?.progress ?? newGame();
    this.set({
      load, loading: true, game, basket: [], inHand: null, target: null, ready: NOTHING_USED, ...emptyHands(load.layout, game),
    });
    this.varieties = varietiesFor(load.count, load.layout);
    this.scene = null;
    this.radio.play(false);
    this.controls.still = false;
    this.swing = 0;
    this.from.at = 1;
    this.playedMs = 0;
    this.told = false;
    this.quiet = 0;
    this.scent = null;
    this.round = this.turned = this.carrying = 0;
    this.walked = 0;
    this.where = saved ? saved.where.slice() : new Uint8Array(load.count);
    this.canDock = true;
    this.backing.left = 0;
    this.tilt.reset();
    this.sent.clear();
    this.coming.fill(0);
    this.pouring = 0;
    this.toldJars = false;
    clearTimeout(this.leaving);
    this.onLoaded?.(new Stopped('Something else was loaded.'));
    this.playback = null;
    this.last = null;
    this.walkDone = false;
    const { where, claims, counts, poses, loose } = saved ?? {};
    const { jars, jarred, bowl } = game;
    this.send({
      type: 'load', run: ++this.run, ...load, tuning: this.tuning,
      ...(where && claims && counts && { restore: { where, claims, counts, jars, jarred, bowl, poses: poses ?? null, loose: !!loose } }),
    });
    return new Promise((resolve, reject) => {
      this.onLoaded = (error) => {
        this.onLoaded = null;
        if (error) reject(error);
        else resolve();
      };
    });
  }

  /** Loads because a person pressed something, so failures go on screen instead of to a caller. */
  pick(change: Partial<Load>, saved: Saved | null = null) {
    this.resetResolution();
    this.load(change, saved).catch((error: Error) => {
      if (!(error instanceof Stopped)) this.set({ notice: error.message });
    });
  }

  get room() {
    return roomFor(this.state.load.layout);
  }
  /** True in the game, false in the stress test. */
  get playing() {
    return this.state.load.layout === 'store';
  }
  /** The store, as it was left or from a fresh earthquake. */
  private openStore(saved: Saved | null) {
    this.pick(STORE_LOAD, saved);
  }
  backToStore = () => this.openStore(kept());
  startOver = () => this.openStore(null);
  startTest = () => {
    this.save();
    this.pick({ count: 3000, layout: 'heaps', dormant: isPhone });
  };

  /** What the player's upgrades come to. The stress test has its own. */
  private get tuning(): Tuning {
    return this.playing
      ? tuningOf(this.state.game)
      : { speed: PLAYER.speed, capacity: this.room.capacity, reach: this.room.reach, pull: POWERS.magnet.most, call: POWERS.summon.most, cup: 0, scoop: 0, split: 1 };
  }
  get capacity() {
    return this.tuning.capacity;
  }

  // Progress

  /** Takes on a new state of the game, and pays for any goal it reaches. */
  private update(game: Progress) {
    const { progress, won } = award(insured(game));
    this.set({ game: progress });
    if (!won.length) return;
    sounds.goal();
    this.set({ won: [...this.state.won, ...won] });
    if (!this.wonTimer) this.nextWon();
  }
  private nextWon() {
    this.wonTimer = window.setTimeout(() => {
      this.wonTimer = 0;
      this.set({ won: this.state.won.slice(1) });
      if (this.state.won.length) this.nextWon();
    }, 2600);
  }
  private count(change: Partial<Tally>) {
    if (this.playing) this.update({ ...this.state.game, tally: { ...this.state.game.tally, ...change } });
  }

  // Saving

  /** Written after every trip to a shelf, after spending, and whenever the page is put away. */
  save() {
    if (!this.playing || !this.playback || this.state.loading) return;
    const loose = !!this.last?.awake || performance.now() < this.busyUntil;
    this.set({ game: this.clocked(), unsaved: !keep({ progress: this.clocked(), where: this.where, poses: this.playback.poses, loose }) });
    this.playedMs = 0;
  }
  /** The progress with the clock brought up to date. */
  private clocked = (): Progress => ({ ...this.state.game, seconds: this.state.game.seconds + this.playedMs / 1000 });

  get code() {
    return toCode(this.clocked(), this.where);
  }
  /** Returns whether the code was any good. */
  openCode(code: string): boolean {
    const saved = fromCode(code);
    if (saved) this.openStore(saved);
    return !!saved;
  }

  setDormant(on: boolean) {
    this.set({ load: { ...this.state.load, dormant: on } });
    this.send({ type: 'dormant', on });
  }

  dismissNotice() {
    this.set({ notice: null });
  }

  private receive(data: FromWorker) {
    if (data.run !== this.run) return;
    if (data.type === 'failed') {
      this.set({ loading: false });
      this.onLoaded?.(new Error(data.message));
    } else if (data.type === 'loaded') {
      {
        const { game } = this.state;
        this.view.stock(this.varieties, data.transforms, this.room, this.playing ? game.fixed : [], this.playing ? repairsLeft(game) : []);
      }
      this.controls.yaw = this.room.start.yaw;
      this.controls.pitch = -0.35;
      this.playback = new Playback(data.transforms, this.room.start, (buffer) => this.send({ type: 'recycle', buffer }, [buffer]));
      this.recentFrames = [];
      this.recentSteps = [];
      this.lastWish = { x: 0, z: 0 };
      this.set({ loading: false });
      if (this.playing) this.furnish();
      this.onLoaded?.();
    } else if (data.type === 'cast') {
      if (data.count) {
        const { tally } = this.state.game;
        if (data.power === 'magnet') this.count({ pulled: tally.pulled + data.count });
        if (data.power === 'summon') this.count({ summoned: tally.summoned + data.count });
        if (data.power === 'split') this.count({ splits: tally.splits + 1 });
        if (data.power === 'scoop') sounds.scoop(data.count);
        return;
      }
      if (data.power === 'scoop') return this.say('No jawbreakers there. Look at some.');
      // It fizzled, so it does not count as used.
      this.set({ ready: { ...this.state.ready, [data.power]: 0 } });
      this.say(FIZZLED[data.power]);
    } else if (data.type === 'placed') this.placed(data.slot, data.count);
    else if (data.type === 'poured') this.poured(data.jar, data.count, data.item);
    else {
      if (data.basket) this.fill(data.basket);
      if (data.cup) this.fillCup(data.cup);
      if (this.playing) {
        const moved = new Float32Array(data.buffer);
        this.round = 0;
        // Those come last in the store.
        for (let k = 0; k < data.moved; k++) if (moved[k * MOVED_STRIDE] >= PACKED) this.round++;
      }
      this.playback?.push(data);
      this.last = data;
      this.walkDone = data.walkDone;
      this.recentSteps.push({ at: performance.now(), ms: data.ms });
      if (this.recording) {
        this.recording.steps.push(data.ms);
        this.recording.awake.push(data.awake);
        this.recording.bodies = Math.max(this.recording.bodies, data.bodies);
      }
    }
  }

  // Hands

  /** Puts a few words up for a moment. */
  private say(hint: string, good = false, ms = good ? 3500 : 2200) {
    clearTimeout(this.hintTimer);
    this.set({ hint });
    if (!good) sounds.refuse();
    this.hintTimer = window.setTimeout(() => this.set({ hint: null }), ms);
  }

  private fill(items: number[]) {
    const had = this.held;
    const basket: Stack[] = [];
    for (const item of items) {
      const variety = this.varieties[item];
      const stack = basket.find((s) => s.variety === variety);
      if (stack) stack.items.push(item);
      else basket.push({ variety, items: [item] });
    }
    if (items.length > had) {
      sounds.grab(items.length);
      sounds.handle(VARIETIES[this.varieties[items[items.length - 1]]].kind.shape);
    }
    const { inHand, target } = this.state;
    const cells = this.state.cells.map((item) => (item !== null && items.includes(item) ? item : null));
    if (this.playing) {
      let grabbed = 0;
      for (const item of items) {
        if (!cells.includes(item)) {
          cells[cells.indexOf(null)] = item;
          if (this.where[item] !== HELD) {
            grabbed++;
            this.scent = this.varieties[item];
          }
        }
        if (this.where[item] !== SHELVED) this.where[item] = HELD;
      }
      // Gone from the basket and not to a shelf, so it was tipped out.
      for (const item of this.state.cells) if (item !== null && !cells.includes(item) && this.where[item] === HELD) this.where[item] = 0;
      if (grabbed) this.count({ grabbed: this.state.game.tally.grabbed + grabbed });
    }
    const { chosen } = this.state;
    this.set({
      basket, cells, chosen: chosen !== null && items.includes(chosen) ? chosen : null,
      inHand: basket.some((s) => s.variety === inHand) ? inHand : null,
      // The first thing picked up is a fair guess at what the player is after.
      target: target ?? (items.length ? this.varieties[items[0]] : null),
    });
  }

  /** The same for the cup. */
  private fillCup(cup: number[]) {
    const before = this.state.cup;
    const got = cup.filter((item) => !before.includes(item));
    // Gone without having landed anywhere. If it is on its way to a jar, poured() will say so.
    for (const item of before) if (!cup.includes(item) && this.where[item] === HELD) this.where[item] = 0;
    for (const item of cup) this.where[item] = HELD;
    this.set({ cup });
    if (!got.length) return;
    // The scoop picks up all sorts, so it says nothing about what anybody is after.
    if (got.length === 1) {
      this.scent = this.varieties[got[0]];
      sounds.grab(cup.length);
      sounds.handle(VARIETIES[this.scent].kind.shape);
    }
    this.count({ grabbed: this.state.game.tally.grabbed + got.length });
    if (this.toldJars || this.state.game.bowl) return;
    this.toldJars = true;
    this.say(`Jawbreakers go in the bowl on the jar counter. ${JARS.bowl} exactly the same.`, true, 5500);
  }
  kindOfItem = (item: number) => this.varieties[item];
  get cupSize() {
    return this.tuning.cup;
  }

  /** How far from the eye things can be got at. */
  private get reach() {
    return this.tuning.reach;
  }
  get held() {
    return this.state.basket.reduce((n, s) => n + s.items.length, 0);
  }

  /** A ray from a point on the screen, in CSS pixels. */
  private look(x: number, y: number) {
    return this.view.ray((x / this.canvas.clientWidth) * 2 - 1, 1 - (y / this.canvas.clientHeight) * 2);
  }

  /** The surface a ray lands on, brought within reach and kept off the player's own feet. */
  private landing({ from, dir }: { from: Vec; dir: Vec }): Vec {
    const { fixtures } = this.room;
    const hit = cast(this.playback!.poses, this.varieties, from, dir, Math.min(this.reach, furnitureAt(fixtures, from, dir)));
    const floor = dir[1] < -0.01 ? -from[1] / dir[1] : Infinity;
    let x = 0;
    let z = 0;
    let y = 0;
    if (hit.item >= 0 && hit.distance < floor) {
      x = from[0] + dir[0] * hit.distance;
      y = Math.max(0, from[1] + dir[1] * hit.distance);
      z = from[2] + dir[2] * hit.distance;
    } else {
      const flat = Math.hypot(dir[0], dir[2]) || 1;
      const most = Math.sqrt(this.reach ** 2 - PLAYER.eye ** 2);
      // On this side of whatever is standing in the way.
      const free = furnitureAt(fixtures, [from[0], 0.05, from[2]], [dir[0] / flat, 0, dir[2] / flat]) - 0.15;
      const out = Math.min(most, free, Math.max(PLAYER.radius + 0.25, floor * flat));
      x = from[0] + (dir[0] / flat) * out;
      z = from[2] + (dir[2] / flat) * out;
    }
    const mx = this.room.halfX - 0.1;
    const mz = this.room.halfZ - 0.1;
    return [Math.min(mx, Math.max(-mx, x)), y, Math.min(mz, Math.max(-mz, z))];
  }

  /** Where the middle of the screen is looking. Powers go off here. */
  private aim(): Vec {
    return this.landing(this.look(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2));
  }

  /** The item a tap at a point on the screen means, or -1. */
  private itemAt(x: number, y: number, reach: number = this.reach): number {
    if (!this.playback) return -1;
    const ray = this.look(x, y);
    const slack = (HANDS.tapPixels / this.canvas.clientHeight) * 2 * Math.tan((VIEW.fov * Math.PI) / 360);
    return pick(this.playback.poses, this.varieties, ray.from, ray.dir, reach, slack, this.room.fixtures);
  }

  private tap = (x: number, y: number) => {
    if (!this.playback || this.state.job || this.busy) return;
    if (this.state.docked !== null) return this.tapShelf(x, y);
    const tag = this.playing ? this.tagUnder(x, y) : null;
    if (tag) return this.fix(tag.id);
    const jar = this.playing ? this.jarSeen(x, y) : -1;
    if (jar >= 0) return this.pour(jar);
    // Tapping a shelf with something in the basket walks up to it, if it is only a step away.
    if (this.playing && this.held) {
      const shelf = this.shelfUnder(x, y);
      if (shelf >= 0) return this.dock(shelf);
    }
    // Tapping a label from further off means "I want more of those".
    if (this.playing && this.lookFor(this.slotSeen(x, y))) return;
    if (this.state.inHand !== null) return this.putAt(x, y, this.state.inHand);
    const item = this.itemAt(x, y);
    if (item < 0) {
      if (this.itemAt(x, y, 40) >= 0) this.say('Too far. Walk closer.');
      return;
    }
    if (this.playing && isRound(this.varieties[item]) ? this.state.cup.length >= this.cupSize : this.held >= this.capacity) {
      return this.say(this.playing && isRound(this.varieties[item]) ? CUP_FULL : FULL(this.playing));
    }
    this.busyUntil = performance.now() + 1500;
    this.send({ type: 'grab', item });
  };

  /** Puts one of a variety down where a point on the screen is looking. */
  putAt(x: number, y: number, variety: number) {
    const stack = this.state.basket.find((s) => s.variety === variety);
    if (!stack || !this.playback) return;
    const [px, py, pz] = this.landing(this.look(x, y));
    this.send({ type: 'put', item: stack.items[stack.items.length - 1], x: px, y: py, z: pz });
    sounds.put();
  }

  /** Puts down whatever is in hand, or else the last thing picked up. */
  private putNext = () => {
    const { basket, inHand } = this.state;
    const variety = inHand ?? basket[basket.length - 1]?.variety;
    if (variety === undefined || this.state.job || this.playing) return;
    this.putAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, variety);
  };

  hold(variety: number) {
    this.set({ inHand: this.state.inHand === variety ? null : variety });
  }

  /** Empties the basket at the player's feet, more or less. */
  tip = () => {
    if (!this.held || this.state.job) return;
    const [x, , z] = this.aim();
    this.send({ type: 'tip', x, z });
    sounds.put();
  };

  /** Puts the tapped piece back on the floor, or tips the lot out. */
  discard = () => {
    const { chosen, docked, game } = this.state;
    if (!this.held || docked !== null || this.busy) return;
    const [x, , z] = this.aim();
    this.busyUntil = performance.now() + 2500;
    this.send({ type: 'tip', x, z, ...(chosen !== null && { only: [chosen] }) });
    if (chosen === null) this.count({ tipped: game.tally.tipped + 1 });
    sounds.put();
  };

  // Jawbreakers

  /** Fills the cup from wherever the player is looking. */
  scoop = () => {
    if (!this.playing || !this.playback || this.busy || this.state.docked !== null || !this.tuning.scoop) return;
    if (this.state.cup.length >= this.cupSize) return this.say(CUP_FULL);
    const [x, , z] = this.aim();
    this.busyUntil = performance.now() + 1500;
    this.send({ type: 'scoop', x, z });
  };
  /** Tips the cup out on the floor. */
  spill = () => {
    if (!this.state.cup.length || this.busy || this.state.docked !== null) return;
    const [x, , z] = this.aim();
    this.busyUntil = performance.now() + 2500;
    this.send({ type: 'spill', x, z });
    sounds.put();
  };

  /** The jar that a tap landed on, if the player is near enough to pour and nothing is in the way, or -1. The bowl is 10. */
  private jarSeen(x: number, y: number): number {
    const { from, dir } = this.look(x, y);
    const { jar, far } = jarUnder(from, dir);
    return far < JARS.reach && far < furnitureAt(this.room.fixtures, from, dir) + 0.25 ? jar : -1;
  }
  /** Tips the cup into a jar, or into the bowl while there is only the bowl. */
  private pour(at: number) {
    const { game, cup } = this.state;
    const jar = game.bowl ? at : 0;
    if (jar === JARS.count) return this.say('The bowl has done its bit. Use the jars.', true);
    const own = game.jars[jar];
    if (!cup.length) {
      if (own >= 0 && this.seek(own)) return;
      return this.say(game.bowl ? 'The cup is empty.' : `The bowl wants ${JARS.bowl} jawbreakers exactly the same. By hand.`);
    }
    if (jarRoom(game, jar) <= 0) return this.say(game.bowl ? 'That jar is full.' : 'Give it a second.');
    const variety = jarFor(game, jar, cup.map((item) => this.varieties[item]));
    if (variety === null) return this.say(own >= 0 ? `None of those are ${varietyName(own)}.` : 'All of those have a jar already.');
    this.send({ type: 'pour', jar, variety });
    this.busyUntil = performance.now() + 3500;
    this.pouring = cup.filter((item) => this.varieties[item] === variety).length;
    if (own < 0) this.set({ game: { ...game, jars: game.jars.map((v, i) => (i === jar ? variety : v)) } });
    this.stockJars();
    sounds.put();
  }
  /** One has landed in a jar. */
  private poured(jar: number, count: number, item: number) {
    const { game } = this.state;
    this.where[item] = SHELVED;
    const { progress, money, finished } = payJar(game, jar, this.varieties[item], count);
    this.update(progress);
    this.stockJars();
    this.pouring--;
    // A lot can land at once. One noise at a time is plenty.
    const now = performance.now();
    if (now - this.pouredAt > 34) {
      sounds.plink(count / (progress.bowl ? JARS.holds : JARS.bowl));
      if (this.pouredAt < now - 200) buzz(8);
      this.pouredAt = now;
    }
    if (finished !== 'one') {
      const [x, y, z] = finished === 'bowl' ? BOWL : jarAt(jar);
      this.view.confetti.throw([x, y + (finished === 'bowl' ? 0.12 : JARS.height + 0.05), z], [0, -1], 0.16, 60);
    }
    if (finished === 'bowl') {
      sounds.slot();
      buzz([20, 30, 40]);
      this.say('That is one bowl. The jars are open, and the register has something for you.', true, 6000);
      this.told = false;
    } else if (finished === 'jar') {
      sounds.shelf();
      buzz([20, 30, 40]);
      this.say(`${varietyName(this.varieties[item])} done. $${money}.`, true);
    }
    if (allDone(progress)) return this.ending();
    if (this.pouring <= 0 || finished !== 'one') this.save();
  }
  /** Brings the jars in line with the game. */
  private stockJars() {
    const { bowl, jars, jarred } = this.state.game;
    const { jars: shown } = this.view;
    for (let jar = 0; jar < JARS.count; jar++) shown?.label(jar, bowl ? jars[jar] : -1, bowl ? jarred[jar] : 0, bowl);
    shown?.label(JARS.count, jars[0], jarred[0], bowl);
  }

  setTarget(target: number) {
    this.set({ target });
  }

  /** What the powers go looking for: whatever has been tapped or was picked up last, or the target in the stress test. */
  get wanted(): number | null {
    const { chosen, target } = this.state;
    if (!this.playing) return target;
    return chosen === null ? this.scent : this.varieties[chosen];
  }

  power(power: Power) {
    const { ready, cooldowns, job, game } = this.state;
    const target = this.wanted;
    const now = performance.now();
    if (job || !this.playback || now < ready[power] || this.busy || this.state.docked !== null) return;
    if (power === 'magnet' && !this.tuning.pull) return;
    // Not everything has been bought yet.
    if (this.playing && !valueOf(game, power)) return;
    this.busyUntil = now + 2500;
    if (target === null && (power === 'reveal' || power === 'summon')) {
      return this.say(this.playing ? 'Pick one up first, or tap a label.' : 'Pick a target first, or grab one of what you want.');
    }
    const round = this.playing && power === 'summon' && isRound(target!);
    if (round && this.state.cup.length >= this.cupSize) return this.say(CUP_FULL);
    if ((power === 'summon' || power === 'magnet') && !round && this.held >= this.capacity) return this.say(FULL(this.playing));
    const [x, , z] = this.aim();
    if (power === 'reveal') {
      this.view.reveal(target!, now + (this.playing ? valueOf(game, 'reveal') : POWERS.reveal.seconds) * 1000);
      this.count({ revealed: game.tally.revealed + 1 });
    }
    else this.send({ type: 'power', power, target, x, z });
    if (power === 'split') this.view.circle(x, z, POWERS.split.radius, now + 1200);
    sounds[power]();
    if (cooldowns) this.set({ ready: { ...ready, [power]: now + POWERS[power].cooldown * 1000 } });
  }

  setCooldowns(cooldowns: boolean) {
    this.set({ cooldowns, ready: cooldowns ? this.state.ready : NOTHING_USED });
  }
  setSound(sound: boolean) {
    setMuted(!sound);
    this.set({ sound });
    this.prefer();
    this.tuneIn();
  }

  // The store

  /** Something is over the store that has to be dealt with first. */
  private get busy() {
    return this.state.intro || this.state.goals || this.state.finished || this.state.watching;
  }

  /** Brings the shelves in line with the game. */
  private furnish() {
    const { game } = this.state;
    game.claims.forEach((variety, slot) => this.view.racks!.label(slot, variety, game.counts[slot]));
    this.stockJars();
    this.view.wear(game.hat, allDone(game));
    this.update(game);
    this.tuneIn();
    this.open({ intro: !game.tally.grabbed && !placed(game) });
    this.guide();
  }

  /** Opens or closes the things that stop the player walking about. */
  private open(change: Partial<Pick<EngineState, 'intro' | 'goals' | 'finished' | 'watching'>>) {
    this.set(change);
    this.controls.still = this.busy || this.state.docked !== null;
    this.controls.release();
    if (this.controls.still && this.controls.captured) document.exitPointerLock();
  }
  /** Closes whichever of those is open. */
  carryOn = () => this.open({ intro: false, goals: false, finished: false });
  showGoals = () => {
    this.undock();
    this.shop(false);
    this.open({ goals: true });
  };

  shop = (on = !this.state.shopping) => {
    if (on && !this.state.atRegister) return;
    if (on && this.controls.captured) document.exitPointerLock();
    this.set({ shopping: on });
  };

  buy(upgrade: Upgrade) {
    if (!canBuy(this.state.game, upgrade)) return sounds.refuse();
    this.update(buy(this.state.game, upgrade));
    const { cells } = this.state;
    this.set({ cells: [...cells, ...new Array<null>(this.capacity - cells.length).fill(null)] });
    this.send({ type: 'tune', tuning: this.tuning });
    this.told = false;
    this.quiet = 0;
    this.guide();
    sounds.buy();
    this.save();
  }

  /** Pays for a repair, on the spot. */
  fix(id: Repair) {
    const { game } = this.state;
    const job = REPAIRS.find((r) => r.id === id)!;
    if (!repairsLeft(game).includes(job)) return;
    if (!canFix(game, id)) return this.say(`That is $${job.price}. You have $${game.money}.`);
    const before = rates(game);
    this.update(fix(game, id));
    const now = this.state.game;
    const after = rates(now);
    this.view.dress(now.fixed, repairsLeft(now));
    this.view.wear(now.hat, allDone(now));
    this.set({ blinks: this.state.blinks + 1, atTag: null });
    sounds.fix();
    if (after.piece > before.piece) sounds.star();
    buzz([14, 60, 14, 60, 30]);
    this.say(`${job.done} ${after.piece > before.piece ? `That is another star. Pieces now pay $${after.piece}` : 'Full slots now pay'}${after.piece > before.piece ? ', full slots' : ''} $${after.slot}.`, true, 5000);
    this.told = false;
    this.quiet = 0;
    this.tuneIn();
    this.save();
  }
  /** For Gary. It has to be seen. */
  buyHat = () => {
    const { game } = this.state;
    if (!canBuyHat(game)) return sounds.refuse();
    this.update(buyHat(game));
    this.view.wear(true, false);
    this.shop(false);
    this.save();
    sounds.hat();
    this.say('It does nothing. He loves it.', true);
    // It was never going to stay on in a finished store.
    this.watch(allDone(this.state.game), () => {});
  };
  /** Looks at Gary for a bit, with or without a small aftershock. */
  private watch(quake: boolean, then: () => void) {
    this.undock();
    this.scene = { from: performance.now(), quake, shook: false, then };
    this.open({ watching: true });
  }
  /** One frame of that. */
  private watched(now: number) {
    const { from, quake, shook, then } = this.scene!;
    const t = (now - from) / 1000;
    if (quake && !shook && t > 1.3) {
      this.scene!.shook = true;
      sounds.quake();
      buzz([60, 40, 90, 40, 140, 40, 60]);
      const { hat } = this.state.game;
      setTimeout(() => {
        this.view.knockHat();
        this.say(hat ? 'There goes the hat.' : 'That was the last of them. Probably.', true);
      }, 900);
    }
    if (t > (quake ? 5.6 : 3.4)) {
      this.scene = null;
      this.open({ watching: false });
      then();
    }
    const shake = quake && t > 1.3 && t < 3.1 ? 0.035 * Math.sin(((t - 1.3) / 1.8) * Math.PI) : 0;
    const bear = this.room.fixtures.find((f) => f.look === 'bear')!;
    this.view.draw(garyPose(bear, this.canvas.clientWidth / this.canvas.clientHeight, now, calm.matches ? 0 : shake), this.playback!.player);
  }

  setMusic(music: boolean) {
    this.set({ music });
    this.prefer();
    this.tuneIn();
  }
  setShadows(shadows: boolean) {
    this.set({ shadows });
    this.view.shade(shadows);
    this.prefer();
  }
  /** Nobody wants to turn anything off twice. */
  private prefer() {
    const { sound, music, shadows } = this.state;
    try {
      localStorage.setItem(PREFERRED, JSON.stringify({ sound, music, shadows }));
    } catch {
      // Private browsing. They will have to.
    }
  }
  /** Starts the radio or stops it, depending on everything that has a say in it. */
  private tuneIn() {
    const { game, music, sound } = this.state;
    this.radio.play(this.playing && music && sound && !document.hidden && game.fixed.includes('radio'));
    this.ambience.play(this.playing && sound && !document.hidden);
  }

  /** The tag that can be reached from where the player is, or null. */
  private nearTag(): Job | null {
    const { x, z } = this.playback!.player;
    let best: Job | null = null;
    let least = TAG.near;
    for (const job of repairsLeft(this.state.game)) {
      const far = Math.hypot(job.x - x, job.z - z);
      if (far < least && sees(this.room.fixtures, [x, PLAYER.eye, z], [job.x, job.y, job.z])) [best, least] = [job, far];
    }
    return best;
  }
  /** The tag that a tap landed on, or null. */
  private tagUnder(x: number, y: number): Job | null {
    const { from, dir } = this.look(x, y);
    return repairsLeft(this.state.game).find((job) => {
      const to: Vec = [job.x - from[0], job.y - from[1], job.z - from[2]];
      const along = to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2];
      const off = Math.hypot(to[0] - dir[0] * along, to[1] - dir[1] * along, to[2] - dir[2] * along);
      return along > 0 && along < TAG.reach && off < 0.24 && sees(this.room.fixtures, from, [job.x, job.y, job.z]);
    }) ?? null;
  }

  /** What the bought senses have to say: the nose outlines pieces, and the homing sense points at shelves. */
  private guide() {
    const { game, chosen, docked, cells } = this.state;
    const picked = chosen === null ? null : this.varieties[chosen];
    this.view.radar(picked ?? this.scent, docked === null ? valueOf(game, 'radar') : 0);
    const sense = valueOf(game, 'compass');
    const asked = !sense ? [] : picked !== null ? [picked]
      : sense > 1 ? [...new Set(cells.flatMap((c) => (c === null ? [] : [this.varieties[c]])))] : [];
    const ahead = this.ahead;
    const slots = asked.map((v) => best(ahead, v));
    this.view.racks?.want(slots.flat().filter((slot) => SLOTS[slot].shelf === docked));
    const player = this.playback?.player ?? this.room.start;
    const far = (shelf: number) => Math.hypot(SHELVES[shelf].x - player.x, SHELVES[shelf].z - player.z);
    // A brand usually has several places to go. The nearest will do.
    const shelves = [...new Set(slots.flatMap((list) => list.map((slot) => SLOTS[slot].shelf).sort((a, b) => far(a) - far(b)).slice(0, 1)))]
      .sort((a, b) => far(a) - far(b));
    this.view.compass.point(docked === null ? shelves : [], shelves[0] ?? null);
  }

  /** The game as it will be when the pieces in the air have landed. */
  private get ahead(): Progress {
    const { game } = this.state;
    return this.coming.some(Boolean) ? { ...game, counts: game.counts.map((n, slot) => n + this.coming[slot]) } : game;
  }
  /** Whether a shelf would take a held piece somewhere. */
  fitsOn(item: number, shelf: number) {
    return homes(this.ahead, this.varieties[item], slotsOf(shelf)).length > 0;
  }
  /** Held pieces that the basket shows at a shelf. All of them, unless it has been taught better. */
  shownAt(shelf: number) {
    return this.state.cells.filter((c): c is number => c !== null && (valueOf(this.state.game, 'tidy') < 2 || this.fitsOn(c, shelf)));
  }

  private dock(shelf: number) {
    this.wasCaptured = this.controls.captured;
    if (this.wasCaptured) document.exitPointerLock();
    this.controls.release();
    this.controls.still = true;
    this.view.dockAt(shelf);
    this.view.racks!.detail(shelf);
    this.view.endReveal();
    this.haul = 0;
    this.pushing = 0;
    this.set({ docked: shelf, chosen: null, shopping: false });
    this.guide();
  }

  /** What somebody new still has to find out, going by what they have not done yet. Nothing, once they have put a piece away. */
  private teach(dt: number) {
    const { game, docked, lessons } = this.state;
    const { grabbed, walked } = game.tally;
    const { yaw } = this.controls;
    this.turned += Math.min(0.3, Math.abs(yaw - this.lastYaw));
    this.lastYaw = yaw;
    this.carrying = this.held ? this.carrying + dt : 0;
    const now: Lesson[] = [];
    if (!game.claims.some((v) => v >= 0) && !this.busy && docked === null) {
      if (walked + this.walked < 1.5) now.push('walk');
      if (this.turned < 0.5 && !grabbed) now.push('look');
      if (!now.length && !grabbed) now.push('grab');
      // Most people want a few before they go anywhere.
      if (this.carrying > 12) now.push('rack');
    }
    if (now.join() !== lessons.join()) this.set({ lessons: now });
  }

  /** The rack beside this one that a place on the screen is over, or -1. */
  private besides(x: number, y: number): number {
    const { docked } = this.state;
    if (docked === null) return -1;
    return SHELVES.findIndex((s, shelf) => {
      const [along, out] = toLocal(SHELVES[docked], s.x, s.z);
      if (shelf === docked || Math.abs(out) > 0.01 || Math.abs(along) > 2.5 || Math.cos(s.yaw - SHELVES[docked].yaw) < 0.99) return false;
      const at = this.onShelf(x, y, shelf);
      return !!at && Math.abs(at[0]) < widthOf(s) / 2 + 0.05 && at[1] > 0 && at[1] < SHELF.height;
    });
  }
  /** Moves over to it without stepping back first. */
  private slide(shelf: number) {
    if (this.state.out.length) return;
    this.from = { shelf: this.state.docked!, at: 0 };
    this.view.dockAt(shelf);
    this.view.racks!.hover(-1);
    this.view.racks!.detail(shelf);
    clearTimeout(this.leaving);
    this.set({ docked: shelf, chosen: this.state.chosen !== null && this.shownAt(shelf).includes(this.state.chosen) ? this.state.chosen : null });
    this.guide();
  }

  /** Steps away from the shelf, still facing it. Turning people round to face the mess made them lose their bearings. */
  undock = () => {
    const { docked } = this.state;
    if (docked === null) return;
    clearTimeout(this.leaving);
    this.controls.still = false;
    this.controls.release();
    this.controls.yaw = SHELVES[docked].yaw;
    this.backing = { shelf: docked, left: SHELF.leaveSeconds };
    this.controls.pitch = TILT.level;
    this.tilt.reset();
    this.canDock = false;
    this.view.racks!.hover(-1);
    this.set({ docked: null, chosen: null });
    if (this.wasCaptured) void this.controls.capture();
    this.guide();
    this.save();
    if (!this.told) this.remind();
  };

  /** Mentions the register, or failing that a repair, if there is money for it. */
  private remind() {
    const { game } = this.state;
    const job = repairsLeft(game).find(({ id }) => canFix(game, id));
    const at = TRACKS.some((u) => canBuy(game, u)) || canBuyHat(game);
    this.told = at || !!job;
    this.quiet = 0;
    if (at) this.say(`You have $${game.money}. Go to the register and spend it.`, true, 4500);
    else if (job) this.say(`You can afford to ${job.does[0].toLowerCase()}${job.does.slice(1)}.`, true);
  }

  /** How far the player is in front of a shelf, or Infinity if they are off to one side or behind it. */
  private before(shelf: number, slack = 0): number {
    const p = this.playback!.player;
    const s = SHELVES[shelf];
    const [across, out] = toLocal(s, p.x, p.z);
    return out > 0 && Math.abs(across) < widthOf(s) / 2 + 0.1 + slack ? out : Infinity;
  }
  /** The shelf the player is standing at, or -1. */
  private nearShelf(slack = 0): number {
    return SHELVES.findIndex((_, shelf) => this.before(shelf, slack) < SHELF.dockDistance + slack);
  }
  /** The shelf that a tap from the floor landed on, if it is close enough to step up to. */
  private shelfUnder(x: number, y: number): number {
    const { from, dir } = this.look(x, y);
    const blocked = furnitureAt(this.room.fixtures, from, dir);
    return SHELVES.findIndex((_, shelf) => {
      if (this.before(shelf, 0.9) > SHELF.dockDistance + 0.9) return false;
      const at = this.onShelf(x, y, shelf);
      return !!at && slotAt(shelf, at[0], at[1]) >= 0 && (from[1] - at[1]) / -dir[1] <= blocked + 0.02;
    });
  }

  /** The slot that a tap landed on from anywhere it can be read, or -1. */
  private slotSeen(x: number, y: number): number {
    const { from, dir } = this.look(x, y);
    const blocked = furnitureAt(this.room.fixtures, from, dir);
    for (let shelf = 0; shelf < SHELVES.length; shelf++) {
      const at = this.onShelf(x, y, shelf);
      if (!at || toLocal(SHELVES[shelf], from[0], from[2])[1] <= 0) continue;
      const [ax, az] = toWorld(SHELVES[shelf], at).filter((_, i) => i !== 1);
      const far = Math.hypot(ax - from[0], at[1] - from[1], az - from[2]);
      const slot = far < 5 && far <= blocked + 0.1 ? slotAt(shelf, at[0], at[1]) : -1;
      if (slot >= 0) return slot;
    }
    return -1;
  }
  /** Sets the nose and the powers on to what a slot is for. Returns whether there was any point. */
  private lookFor(slot: number): boolean {
    const { game } = this.state;
    const variety = slot < 0 ? -1 : game.claims[slot];
    return variety >= 0 && this.seek(variety);
  }
  private seek(variety: number): boolean {
    const { game } = this.state;
    if (!(['radar', 'reveal', 'summon'] as const).some((u) => valueOf(game, u))) return false;
    this.scent = variety;
    this.say(`Looking for ${varietyName(variety)}.`, true);
    this.guide();
    return true;
  }

  /** The point just in front of a shelf that a place on the screen is over, in the shelf's directions. */
  private onShelf(x: number, y: number, shelf = this.state.docked): Vec | null {
    if (shelf === null) return null;
    const { from, dir } = this.look(x, y);
    const s = SHELVES[shelf];
    const [fx, fz] = toLocal(s, from[0], from[2]);
    const [tx, tz] = toLocal(s, from[0] + dir[0], from[2] + dir[2]);
    const far = (0.05 - fz) / (tz - fz);
    return far > 0 && far < 12 ? [fx + (tx - fx) * far, from[1] + dir[1] * far, 0.05] : null;
  }
  /** The slot that is there, or -1. */
  private slotUnder(at: Vec | null): number {
    return at && this.state.docked !== null ? slotAt(this.state.docked, at[0], at[1]) : -1;
  }

  /** Tapped in the basket. At a shelf, the next tap on a slot places it. */
  choose(item: number) {
    if (this.state.out.includes(item) || this.busy) return;
    this.set({ chosen: this.state.chosen === item ? null : item });
    this.guide();
    sounds.lift();
  }

  /** Under a finger, which may be a little lower than the place given. */
  drag(item: number, x: number, y: number) {
    const at = this.onShelf(x, y);
    if (!at) return;
    if (!this.state.out.includes(item)) {
      const start = this.onShelf(...this.cellPlace(item));
      this.set({ out: [...this.state.out, item], chosen: item });
      this.guide();
      sounds.lift();
      if (start) this.view.show(item, start);
    }
    this.view.show(item, at);
    this.view.racks!.hover(this.slotUnder(at));
  }

  /** Let go of. Anywhere off the shelf just puts it back in the basket. */
  drop(item: number, x: number, y: number) {
    if (!this.state.out.includes(item)) return;
    this.view.racks!.hover(-1);
    const slot = this.slotUnder(this.onShelf(x, y));
    if (slot >= 0) return this.offer(item, slot);
    if (this.besides(x, y) >= 0) this.say('Tap that rack to move over to it.');
    this.goHome(item, []);
  }

  private tapShelf(x: number, y: number) {
    const slot = this.slotUnder(this.onShelf(x, y));
    if (slot < 0) {
      const next = this.besides(x, y);
      if (next >= 0) this.slide(next);
      return;
    }
    const { chosen } = this.state;
    if (chosen === null) return this.lookFor(slot) || this.say('Pick something from the basket first.');
    const start = this.onShelf(...this.cellPlace(chosen));
    if (!start) return;
    this.view.show(chosen, start);
    this.set({ out: [...this.state.out, chosen] });
    this.offer(chosen, slot);
  }

  /** Puts a piece in a slot, or bounces it back into the basket. */
  private offer(item: number, slot: number) {
    const variety = this.varieties[item];
    const from = this.view.storeAt(item);
    if (!from) return;
    const { game } = this.state;
    if (homes(this.ahead, variety, [slot]).length) {
      // It stays on the finger's spot until the worker's copy sets off from there. See play().
      this.view.show(item, this.view.shownAt(item)!);
      this.sent.add(item);
      this.coming[slot]++;
      this.where[item] = SHELVED;
      this.send({ type: 'shelve', item, slot, from });
      // Taken from now, so the next one cannot go and claim another before this one lands.
      this.set({ game: { ...game, claims: game.claims.map((v, i) => (i === slot ? variety : v)) } });
      const { cells, out, chosen } = this.state;
      const next = cells.find((c) => c !== null && c !== item && this.varieties[c] === variety && !out.includes(c));
      if (chosen === item) this.set({ chosen: next ?? null });
      this.guide();
      return;
    }
    // The right idea, but there is no room. That is nobody's mistake.
    if (game.claims[slot] === variety) this.say('That slot is full.');
    else if (game.claims[slot] < 0 && kindAt(slot) === kindOf(variety)) this.say(`${varietyName(variety)} has all the slots it needs. Find one with room.`);
    else {
      this.count({ wrong: game.tally.wrong + 1, run: 0 });
      // What it says on the rack, which cannot be seen from here. Not what the piece is.
      this.say(`${game.claims[slot] < 0 || kindAt(slot) !== kindOf(variety) ? KINDS.find((k) => k.id === kindAt(slot))!.name : varietyName(game.claims[slot])} only.`, true);
    }
    this.view.racks!.flash(slot, '#e0344f', 0.6);
    sounds.wrong();
    buzz([18, 40, 18]);
    const { x, board } = SLOTS[slot];
    this.goHome(item, [[x, board + 0.16, 0.03], [x, board + 0.28, 0.3]]);
  }

  /** Where a held piece's place in the basket is on the screen. The page says, since only it knows. */
  cellPlace: (item: number) => [number, number] = () => [this.canvas.clientWidth / 2, this.canvas.clientHeight];

  private goHome(item: number, via: Vec[]) {
    const home = this.onShelf(...this.cellPlace(item));
    this.view.fly(item, home ? [...via, home] : via, via.length ? 0.42 : 0.16, () => this.backIn(item));
  }
  private backIn(item: number) {
    this.set({ out: this.state.out.filter((i) => i !== item) });
  }

  private placed(slot: number, count: number) {
    const variety = this.state.game.claims[slot];
    this.coming[slot]--;
    const { progress, money, finished } = pay(this.state.game, slot, variety, count, ++this.haul);
    this.update(progress);
    const racks = this.view.racks!;
    racks.label(slot, variety, count);
    const big = finished === 'slot' || finished === 'shelf';
    racks.flash(slot, big ? '#2fb8a0' : finished === 'claim' ? '#ffd34d' : '#ffffff', finished === 'piece' ? 0.3 : 1);
    // Goes up as the slot fills.
    sounds.place(Math.floor(((count - 1) / slotful(kindOf(variety))) * 10));
    sounds.handle(VARIETIES[variety].kind.shape);
    if (big) {
      const { shelf, x, board } = SLOTS[slot];
      const rack = SHELVES[shelf];
      const whole = finished === 'shelf';
      this.view.confetti.throw(toWorld(rack, [whole ? 0 : x, board + 0.18, 0.04]), [Math.sin(rack.yaw), Math.cos(rack.yaw)], whole ? widthOf(rack) : SHELF.slotWidth, whole ? 90 : 34);
    }
    buzz(big ? [20, 30, 40] : finished === 'claim' ? [12, 30, 22] : 9);
    if (finished === 'claim') sounds.claim();
    if (finished === 'slot') sounds.slot();
    if (big) this.say(`${finished === 'shelf' ? 'Whole rack' : varietyName(variety)} done. $${money}.`, true);
    clearTimeout(this.leaving);
    if (allDone(progress)) return this.ending();
    if (finished === 'shelf') sounds.shelf();
    // Nothing left to place here, so back to the mess. After a beat, to enjoy the last one.
    const spent = () => this.state.docked !== null && !this.shownAt(this.state.docked).length;
    if (spent()) this.leaving = window.setTimeout(() => spent() && this.undock(), finished === 'piece' ? 420 : 900);
  }

  /** The last piece of all is away, wherever it went. */
  private ending() {
    sounds.finished();
    this.save();
    clearTimeout(this.leaving);
    this.leaving = window.setTimeout(() => this.watch(true, () => this.open({ finished: true })), 1800);
  }

  private key = (code: string) => {
    if (this.playing) {
      if (this.state.docked !== null) {
        if (['KeyS', 'ArrowDown', 'Escape'].includes(code)) this.undock();
      } else if (code === 'KeyG') {
        if (this.state.goals) this.carryOn();
        else if (!this.busy) this.showGoals();
      } else if (code === 'KeyE') {
        if (this.state.atTag) this.fix(this.state.atTag.id);
        else this.shop();
      }
      else if (code === 'KeyQ') this.discard();
      else if (code === 'KeyF') this.power('magnet');
      else if (code === 'KeyR') this.power('reveal');
      else if (code === 'KeyC') this.power('summon');
      else if (code === 'KeyV') this.scoop();
      else if (code === 'KeyX') this.power('split');
      return;
    }
    const power = (['reveal', 'magnet', 'summon', 'split'] as const)[Number(code.replace('Digit', '')) - 1];
    if (code.startsWith('Digit') && power) this.power(power);
    else if (code === 'KeyQ') this.tip();
    else if (code === 'KeyT') {
      const item = this.itemAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2);
      if (item >= 0) this.setTarget(this.varieties[item]);
    }
  };

  // Every frame

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const ms = now - this.lastFrame;
    this.lastFrame = now;
    if (!this.playback || document.hidden) return;
    this.keepShape();

    const meant = this.controls.wish();
    const wish = this.backwards(ms / 1000, meant);
    if (wish.x !== this.lastWish.x || wish.z !== this.lastWish.z) {
      this.lastWish = wish;
      this.send({ type: 'input', ...wish });
    }
    const { player } = this.playback;
    const fromX = player.x;
    const fromZ = player.z;
    this.playback.advance(Math.min(ms, 250) / 1000, this.view.place);
    if (this.state.job) this.faceForward(player.x - fromX, player.z - fromZ, ms / 1000);
    this.walked += Math.hypot(player.x - fromX, player.z - fromZ);
    if (this.playing) this.play(ms / 1000, meant);
    const eye = eyePose(player, this.controls.yaw, this.controls.pitch);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const s = this.swing;
    this.view.money = this.state.game.money;
    if (this.scene) this.watched(now);
    else if (s) {
      // Sideways, the buttons are beside the shelf. Upright, they are above it.
      const at = (shelf: number) => sortingPose(SHELVES[shelf], w / h, (w > h ? 8 : 150) / h, (w > h ? 100 : 136) / h, w > h ? 152 / w : 0);
      const u = this.from.at = Math.min(1, this.from.at + ms / 1000 / SHELF.dockSeconds);
      const pose = u < 1 ? between(at(this.from.shelf), at(this.sorting), u * u * (3 - 2 * u)) : at(this.sorting);
      this.view.draw(between(eye, pose, s * s * (3 - 2 * s)), player);
    } else this.view.draw(eye, player);

    // A frame after a hidden tab or a reload is not a frame time.
    if (ms > 0 && ms < 2000) {
      this.recentFrames.push({ at: now, ms });
      if (this.recording) {
        this.recording.frames.push(ms);
        this.recording.elapsed += ms;
        this.recording.draws = Math.max(this.recording.draws, this.view.drawCalls);
      }
    }
  };

  /** Where to walk: wherever the player says, or else back from the shelf they have just left, until all of it is in view. */
  private backwards(dt: number, wish: { x: number; z: number }) {
    const { backing } = this;
    if (backing.left <= 0) return wish;
    const { player } = this.playback!;
    const shelf = SHELVES[backing.shelf];
    backing.left -= dt;
    if (wish.x || wish.z || this.busy || this.state.docked !== null || toLocal(shelf, player.x, player.z)[1] >= SHELF.leaveDistance) backing.left = 0;
    return backing.left > 0 ? { x: Math.sin(shelf.yaw), z: Math.cos(shelf.yaw) } : wish;
  }

  /** The game's share of a frame: walking up to the shelf, and the camera's own ideas. */
  private play(dt: number, wish: { x: number; z: number }) {
    const { player, poses } = this.playback!;
    const { docked } = this.state;
    if (this.sent.size) {
      for (const item of this.sent) {
        if (poses[item * STRIDE + 1] < 0) continue;
        this.sent.delete(item);
        this.view.hide(item);
        this.backIn(item);
      }
    }
    if (!this.busy && dt < 1) this.playedMs += dt * 1000;
    if (docked !== null) this.sorting = docked;
    this.swing = Math.min(1, Math.max(0, this.swing + (docked !== null ? dt / SHELF.dockSeconds : -dt / SHELF.leaveSeconds)));
    this.ambience.update(dt, { ...player, yaw: this.controls.yaw, stirred: this.last?.moved ?? 0, round: this.round, fixed: this.state.game.fixed });
    this.teach(dt);
    if (docked !== null || this.busy) return;

    const gap = Math.hypot(
      Math.max(0, Math.abs(player.x - REGISTER.x) - REGISTER.halfX), Math.max(0, REGISTER.z - REGISTER.halfZ - player.z),
    );
    const { atRegister } = this.state;
    if (gap < REGISTER.near !== atRegister && (!atRegister || gap > REGISTER.near + 0.2)) this.set({ atRegister: !atRegister, shopping: false });
    // Somebody at the register does not need telling.
    this.quiet += dt;
    if (this.quiet > REGISTER.remind && !atRegister && !this.state.hint) this.remind();
    const tag = this.nearTag();
    if (tag !== this.state.atTag) this.set({ atTag: tag });

    const near = this.nearShelf();
    if (near < 0 && this.nearShelf(0.15) < 0) this.canDock = true;
    if (near >= 0 && this.canDock && this.held) {
      const { yaw } = SHELVES[near];
      // Has to be meant. The aisles are narrow, and people brush past.
      const into = -(wish.x * Math.sin(yaw) + wish.z * Math.cos(yaw));
      this.pushing = into > 0.6 ? this.pushing + dt : 0;
      if (this.pushing > 0.1) return this.dock(near);
    } else this.pushing = 0;
    // A mouse is quick enough to look down with. This is for thumbs.
    if (this.controls.captured) return;
    const { yaw, pitch, tilted } = this.controls;
    this.controls.tilted = 0;
    this.controls.pitch = this.tilt.update(dt, player, yaw, pitch, poses, wish.x !== 0 || wish.z !== 0, tilted, this.room.fixtures);
  }

  /** Turns the camera along the walk, looking down at whatever is about to get kicked. */
  private faceForward(dx: number, dz: number, dt: number) {
    if (Math.hypot(dx, dz) < 1e-4) return;
    let turn = Math.atan2(-dx, -dz) - this.controls.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const ease = Math.min(1, dt * 5);
    this.controls.yaw += turn * ease;
    this.controls.pitch += (-0.42 - this.controls.pitch) * ease;
  }

  /** A few times a second: the readout, and the automatic resolution. */
  private refresh = () => {
    const now = performance.now();
    this.recentFrames = this.recentFrames.filter((f) => now - f.at < 10_000);
    this.recentSteps = this.recentSteps.filter((s) => now - s.at < 1000);
    if (!this.playback || document.hidden || !this.last) return;
    const lastSecond = this.recentFrames.filter((f) => now - f.at < 1000).map((f) => f.ms);
    const { fps } = frameRates(lastSecond);
    this.set({
      readout: {
        fps,
        low: frameRates(this.recentFrames.map((f) => f.ms)).low,
        step: mean(this.recentSteps.map((s) => s.ms)),
        bodies: this.last.bodies,
        awake: this.last.awake,
        draws: this.view.drawCalls,
        speed: Math.min(1, this.recentSteps.length / PHYSICS.hz),
        resolution: this.sharpness.ratio,
      },
    });
    if (this.playing) {
      const { x, z } = this.playback.player;
      const radio = REPAIRS.find((r) => r.id === 'radio')!;
      this.radio.from(Math.hypot(radio.x - x, radio.z - z));
    }
    if (this.playing && this.walked > 1) {
      this.count({ walked: this.state.game.tally.walked + this.walked });
      this.walked = 0;
    }
    if (this.playing && this.state.docked === null) this.guide();
    if (lastSecond.length && this.sharpness.tick(fps)) this.redraw();
  };

  private resetResolution() {
    this.sharpness.reset();
    this.resize();
  }
  private resize() {
    this.shape = [this.canvas.clientWidth, this.canvas.clientHeight, window.devicePixelRatio || 1];
    this.sharpness.fit(...this.shape);
    this.redraw();
  }
  /** Looks for itself every frame. An iPhone being turned says so before the page has its new shape, and then never again. */
  private keepShape() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const [wide, high, device] = this.shape;
    if (w && h && (w !== wide || h !== high || (window.devicePixelRatio || 1) !== device)) this.resize();
  }
  private redraw() {
    this.view.resize(this.canvas.clientWidth, this.canvas.clientHeight, this.sharpness.ratio);
  }

  private visibility = () => {
    this.controls.release();
    this.send({ type: 'pause', on: document.hidden });
    rest(document.hidden);
    if (document.hidden) this.save();
    this.tuneIn();
    if (document.hidden) this.stopJob?.('The page was hidden, so the run was cut short. Finished rows are kept.');
  };

  // The harness

  cancel() {
    this.stopJob?.('Stopped. Finished rows are kept.');
  }

  /** Runs a job that can be cut short from outside, with the screen kept on. */
  private async job(kind: 'benchmark' | 'soak', body: () => Promise<void>) {
    if (this.state.job) return;
    let stop!: (reason: string) => void;
    const stopped = new Promise<never>((_, reject) => (stop = (reason) => reject(new Stopped(reason))));
    // Handled below, but only once something is waiting on it.
    stopped.catch(() => {});
    this.stopped = stopped;
    this.stopJob = stop;
    this.controls.locked = true;
    this.controls.release();
    if (document.pointerLockElement) document.exitPointerLock();
    this.set({ job: { kind, label: 'Starting', progress: 0 }, notice: null });
    try {
      // Without this a phone turns itself off half way through, because nobody is touching it.
      this.wakeLock = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null;
      this.set({ mayDoze: isPhone && !this.wakeLock });
      await body();
    } catch (error) {
      this.set({ notice: error instanceof Error ? error.message : String(error) });
    } finally {
      this.recording = null;
      this.stopJob = null;
      this.controls.locked = false;
      void this.wakeLock?.release().catch(() => {});
      this.wakeLock = null;
      this.set({ job: null });
      // Hands the store back with the player standing still in a fresh load.
      this.pick({});
    }
  }
  private stopped: Promise<never> = new Promise(() => {});

  private wait = (ms: number) => Promise.race([this.stopped, new Promise<void>((done) => setTimeout(done, ms))]);

  /** Walks the fixed path once and records it. `into` can span several laps. */
  private async lap(load: Load, into: Recording, onTick: (seconds: number) => void, until = Infinity): Promise<boolean> {
    await Promise.race([this.stopped, this.load(load)]);
    this.controls.pitch = -0.42;
    await this.wait(WALK.warmup * 1000);
    this.send({ type: 'walk' });
    this.recording = into;
    const from = performance.now();
    while (!this.walkDone) {
      await this.wait(100);
      const now = performance.now();
      onTick((now - from) / 1000);
      if (now - from > WALK.timeout * 1000 || now > until) break;
    }
    this.recording = null;
    return this.walkDone;
  }

  benchmark() {
    const { dormant } = this.state.load;
    return this.job('benchmark', async () => {
      const runs = LAYOUTS.flatMap((layout: Layout) => COUNTS.map((count) => ({ layout, count, dormant })));
      const seconds = walkSeconds();
      for (const [n, load] of runs.entries()) {
        this.resetResolution();
        const label = `${load.count.toLocaleString('en-US')} items, ${LAYOUT_NAMES[load.layout].toLowerCase()} (${n + 1} of ${runs.length})`;
        const show = (t: number) =>
          this.set({ job: { kind: 'benchmark', label, progress: (n + Math.min(1, t / seconds)) / runs.length } });
        show(0);
        const recording = new Recording();
        const finished = await this.lap(load, recording, show);
        const row: Row = { ...load, ...summarise(recording), resolution: this.sharpness.ratio, finished };
        const same = (r: Row) => r.count === row.count && r.layout === row.layout && r.dormant === row.dormant;
        const rows = [...this.state.rows.filter((r) => !same(r)), row];
        this.set({ rows });
        saveRows(rows);
      }
    });
  }

  clearResults() {
    clearRows();
    this.set({ rows: [], soak: [], soakLoad: null });
  }

  /** Laps of the same walk from the same start, so if the numbers slide it is heat and not a tidier floor. */
  soakTest(minutes: number = SOAK.minutes) {
    const load = this.state.load;
    return this.job('soak', async () => {
      this.resetResolution();
      this.set({ soak: [], soakLoad: load });
      const start = performance.now();
      for (let minute = 1; minute <= minutes; minute++) {
        const recording = new Recording();
        const until = start + minute * 60_000;
        while (performance.now() < until) {
          await this.lap(load, recording, () => {
            const done = performance.now() - start;
            this.set({ job: { kind: 'soak', label: `Minute ${minute} of ${minutes}`, progress: done / (minutes * 60_000) } });
          }, until);
        }
        this.set({ soak: [...this.state.soak, { minute, ...summarise(recording), resolution: this.sharpness.ratio }] });
      }
    });
  }

  get gpu() {
    return this.view.gpu;
  }
}

const STORE_LOAD: Load = { count: STORE_COUNT, layout: 'store', dormant: isPhone };
const emptyHands = (layout: Layout, game: Progress) => ({
  cells: new Array<number | null>(layout === 'store' ? valueOf(game, 'capacity') : roomFor(layout).capacity).fill(null),
  lessons: [] as Lesson[], cup: [] as number[], chosen: null, out: [], docked: null, intro: false, goals: false, finished: false, won: [], atRegister: false, shopping: false, atTag: null, watching: false,
});

const FULL = (playing: boolean) => `The basket is full. ${playing ? 'Take it to a shelf.' : 'Put something down.'}`;
const PREFERRED = 'aftershock-settings';
function preferred(): Pick<EngineState, 'sound' | 'music' | 'shadows'> {
  const said = { sound: true, music: true, shadows: true };
  try {
    const kept = JSON.parse(localStorage.getItem(PREFERRED) ?? '{}');
    said.sound = kept.sound !== false;
    said.music = kept.music !== false;
    said.shadows = kept.shadows !== false;
  } catch {
    // Then it is on.
  }
  setMuted(!said.sound);
  return said;
}
const CUP_FULL = 'The cup is full. Take it to the jar counter.';
/** A tap on the wrist from phones that can. iPhones cannot. */
function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not allowed in here.
  }
}

const FIZZLED: Record<Power, string> = {
  reveal: 'Nothing to reveal.',
  magnet: 'Nothing near enough to grab.',
  summon: 'None of those in the open nearby.',
  split: 'No jawbreakers there. Look at some.',
};

/** What the target button says. */
export const targetName = (target: number | null) => (target === null ? 'Pick a target' : varietyName(target));

/** How long the walk takes when the physics keeps up. */
export function walkSeconds(): number {
  let length = 0;
  for (let i = 1; i < WALK.points.length; i++) {
    length += Math.hypot(WALK.points[i][0] - WALK.points[i - 1][0], WALK.points[i][1] - WALK.points[i - 1][1]);
  }
  return length / WALK.speed;
}

export function summarise(r: Recording) {
  return {
    ...frameRates(r.frames),
    step: mean(r.steps),
    step95: percentile(r.steps, 0.95),
    bodies: r.bodies,
    awake: mean(r.awake),
    awakeMax: r.awake.reduce((a, b) => Math.max(a, b), 0),
    draws: r.draws,
    speed: r.elapsed ? Math.min(1, r.steps.length / ((r.elapsed / 1000) * PHYSICS.hz)) : 0,
  };
}
