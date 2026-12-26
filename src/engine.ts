// Ties the worker, the picture and the thumbs together, and runs the benchmark and the soak.
// React reads `state` and calls the public methods. Nothing per-frame goes through React.
import {
  BARS, BUDGET, COUNTS, HANDS, LAYOUTS, LAYOUT_NAMES, PHYSICS, PLAYER, POWERS, SHELF, SOAK, TILT, VIEW, WALK, roomFor,
  type Layout, type Power,
} from './config.ts';
import { clearRows, loadRows, saveRows, type Row, type SoakRow } from './results.ts';
import { varietiesFor, varietyName } from './sim/items.ts';
import { PER_SLOT, ROW, SLOTS, slotAt, slotX } from './sim/shelf.ts';
import type { FromWorker, Load, StepMessage, ToWorker } from './sim/protocol.ts';
import { STRIDE } from './sim/stock.ts';
import { spawnWorker } from './sim/spawn.ts';
import { setMuted, sounds, unlock } from './view/audio.ts';
import { AutoTilt, between, eyePose, sortingPose } from './view/camera.ts';
import { Controls } from './view/controls.ts';
import { Recording, mean, percentile, rates } from './view/meter.ts';
import { cast, pick, type Vec } from './view/pick.ts';
import { Playback } from './view/playback.ts';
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

export interface EngineState {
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
  /** The basket, one place each, so a bar stays under the thumb that is reaching for it. */
  cells: (number | null)[];
  /** The held bar that the next tap on a slot will place. */
  chosen: number | null;
  /** Held bars that are out of the basket for the moment: on a finger, or in the air. */
  out: number[];
  /** At the shelf, with the camera square on to it. */
  docked: boolean;
  /** Bars in each slot. */
  shelf: number[];
  done: { seconds: number; wrong: number } | null;
}

export interface Stack {
  variety: number;
  items: number[];
}
const NOTHING_USED: Record<Power, number> = { reveal: 0, levitate: 0, summon: 0, split: 0 };

export const isPhone = window.matchMedia('(pointer: coarse)').matches;
export const budget = isPhone ? BUDGET.phone : BUDGET.computer;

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
  private resolution: number = VIEW.maxPixelRatio;
  /** Most recent frames and steps, for the live readout. */
  private recentFrames: { at: number; ms: number }[] = [];
  private recentSteps: { at: number; ms: number }[] = [];
  private last: StepMessage | null = null;
  private recording: Recording | null = null;
  private walkDone = false;
  private slowFor = 0;
  private onLoaded: ((error?: Error) => void) | null = null;
  private stopJob: ((reason: string) => void) | null = null;
  private varieties: Uint8Array = new Uint8Array(0);
  private hintTimer = 0;
  // Sorting
  private tilt = new AutoTilt();
  /** 0 is on the player's shoulders, 1 is square on to the shelf. */
  private swing = 0;
  /** The way the player will face on leaving the shelf. */
  private wayBack = 0;
  /** Off after leaving the shelf, until the player has walked away from it. */
  private canDock = true;
  private wasCaptured = false;
  private leaving = 0;
  private playedMs = 0;
  private wrong = 0;
  /** Where each held bar's cell is on the screen. */
  private cellAt = new Map<number, [number, number]>();
  /** Bars the worker has been asked to put on the shelf, still shown where they were let go. */
  private sent = new Set<number>();
  private wakeLock: { release(): Promise<void> } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.view = new StoreView(canvas);
    this.controls = new Controls(canvas);
    this.state = {
      load: BARS_LOAD,
      loading: true,
      readout: { fps: 0, low: 0, step: 0, bodies: 0, awake: 0, draws: 0, speed: 1, resolution: 1 },
      job: null, mayDoze: false, rows: loadRows(), soak: [], soakLoad: null, notice: null,
      basket: [], inHand: null, target: null, ready: NOTHING_USED, cooldowns: true, sound: true, hint: null,
      ...emptyShelf(BARS_LOAD.layout),
    };
    this.controls.onTap = this.tap;
    this.controls.onPut = this.putNext;
    this.controls.onKey = this.key;
    this.worker = spawnWorker();
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data);
    this.worker.onerror = (e) => this.set({ notice: `The physics worker died: ${e.message || 'it did not say why'}`, loading: false });
    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.visibility);
    for (const event of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(event, unlock, { passive: true });
    // Wrappers and labels are painted once, so the lettering has to be here first. But not for ever.
    const font = "'Barlow Condensed'";
    const fonts = Promise.all([document.fonts.load(`700 46px ${font}`), document.fonts.load(`500 36px ${font}`)]).catch(() => {});
    void Promise.race([fonts, new Promise((done) => setTimeout(done, 2000))]).then(() => this.pick({}));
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

  load(change: Partial<Load>): Promise<void> {
    const load = { ...this.state.load, ...change };
    this.set({ load, loading: true, basket: [], inHand: null, ready: NOTHING_USED, ...emptyShelf(load.layout) });
    this.varieties = varietiesFor(load.count, load.layout);
    this.controls.still = false;
    this.swing = 0;
    this.playedMs = 0;
    this.wrong = 0;
    this.canDock = true;
    this.tilt.reset();
    this.sent.clear();
    this.cellAt.clear();
    clearTimeout(this.leaving);
    this.onLoaded?.(new Stopped('Something else was loaded.'));
    this.playback = null;
    this.last = null;
    this.walkDone = false;
    this.send({ type: 'load', run: ++this.run, ...load });
    return new Promise((resolve, reject) => {
      this.onLoaded = (error) => {
        this.onLoaded = null;
        if (error) reject(error);
        else resolve();
      };
    });
  }

  /** Loads because a person pressed something, so failures go on screen instead of to a caller. */
  pick(change: Partial<Load>) {
    this.resetResolution();
    this.load(change).catch((error: Error) => {
      if (!(error instanceof Stopped)) this.set({ notice: error.message });
    });
  }

  get room() {
    return roomFor(this.state.load.layout);
  }
  /** True in the game, false in the stress test. */
  get playing() {
    return this.state.load.layout === 'bars';
  }
  /** The bars, from a fresh earthquake. */
  startGame = () => this.pick(BARS_LOAD);
  startTest = () => this.pick({ count: 3000, layout: 'heaps', dormant: isPhone });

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
      this.view.stock(this.varieties, data.transforms, this.room);
      this.controls.yaw = this.room.start.yaw;
      this.controls.pitch = -0.35;
      this.playback = new Playback(data.transforms, this.room.start, (buffer) => this.send({ type: 'recycle', buffer }, [buffer]));
      this.recentFrames = [];
      this.recentSteps = [];
      this.lastWish = { x: 0, z: 0 };
      this.set({ loading: false });
      this.onLoaded?.();
    } else if (data.type === 'cast') {
      if (data.count) return;
      // It fizzled, so it does not count as used.
      this.set({ ready: { ...this.state.ready, [data.power]: 0 } });
      this.say(FIZZLED[data.power]);
    } else if (data.type === 'placed') this.placed(data.slot, data.count);
    else {
      if (data.basket) this.fill(data.basket);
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
  private say(hint: string) {
    clearTimeout(this.hintTimer);
    this.set({ hint });
    sounds.refuse();
    this.hintTimer = window.setTimeout(() => this.set({ hint: null }), 2200);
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
    if (items.length > had) sounds.grab(items.length);
    const { inHand, target } = this.state;
    const cells = this.state.cells.map((item) => (item !== null && items.includes(item) ? item : null));
    if (this.playing) for (const item of items) if (!cells.includes(item)) cells[cells.indexOf(null)] = item;
    this.set({
      basket, cells,
      inHand: basket.some((s) => s.variety === inHand) ? inHand : null,
      // The first thing picked up is a fair guess at what the player is after.
      target: target ?? (items.length ? this.varieties[items[0]] : null),
    });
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
    const hit = cast(this.playback!.poses, this.varieties, from, dir, this.room.reach);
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
      const most = Math.sqrt(this.room.reach ** 2 - PLAYER.eye ** 2);
      const out = Math.min(most, Math.max(PLAYER.radius + 0.25, floor * flat));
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
  private itemAt(x: number, y: number, reach: number = this.room.reach): number {
    if (!this.playback) return -1;
    const ray = this.look(x, y);
    const slack = (HANDS.tapPixels / this.canvas.clientHeight) * 2 * Math.tan((VIEW.fov * Math.PI) / 360);
    return pick(this.playback.poses, this.varieties, ray.from, ray.dir, reach, slack);
  }

  private tap = (x: number, y: number) => {
    if (!this.playback || this.state.job || this.state.done) return;
    if (this.state.docked) return this.tapShelf(x, y);
    // Tapping the shelf with something in the basket walks up to it, if it is only a step away.
    if (this.playing && this.held && this.nearShelf(0.9)) {
      const at = this.onShelf(x, y);
      if (at && slotAt(at[0], at[1]) >= 0) return this.dock(this.controls.yaw + Math.PI);
    }
    if (this.state.inHand !== null) return this.putAt(x, y, this.state.inHand);
    const item = this.itemAt(x, y);
    if (item < 0) {
      if (this.itemAt(x, y, 40) >= 0) this.say('Too far. Walk closer.');
      return;
    }
    if (this.held >= this.room.capacity) {
      return this.say(this.playing ? 'The basket is full. Take it to the shelf.' : 'The basket is full. Put something down.');
    }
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

  setTarget(target: number) {
    this.set({ target });
  }

  power(power: Power) {
    const { ready, target, cooldowns, job } = this.state;
    const now = performance.now();
    if (job || !this.playback || now < ready[power]) return;
    if (target === null && (power === 'reveal' || power === 'summon')) {
      return this.say('Pick a target first, or grab one of what you want.');
    }
    if (power === 'summon' && this.held >= this.room.capacity) return this.say('The basket is full. Put something down.');
    const [x, , z] = this.aim();
    if (power === 'reveal') this.view.reveal(target!, now + POWERS.reveal.seconds * 1000);
    else this.send({ type: 'power', power, target, x, z });
    if (power === 'levitate') this.view.circle(x, z, POWERS.levitate.radius, now + POWERS.levitate.seconds * 1000);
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
  }

  // Sorting

  private dock(back: number) {
    this.wasCaptured = this.controls.captured;
    if (this.wasCaptured) document.exitPointerLock();
    this.controls.release();
    this.controls.still = true;
    this.wayBack = back;
    this.set({ docked: true, chosen: null });
  }

  /** Steps away from the shelf, turned round to face the mess again if `turn` is set. */
  undock = (turn = true) => {
    if (!this.state.docked) return;
    clearTimeout(this.leaving);
    this.controls.still = false;
    this.controls.release();
    if (turn) this.controls.yaw = this.wayBack;
    this.controls.pitch = TILT.level;
    this.tilt.reset();
    this.canDock = false;
    this.view.shelf?.hover(-1);
    this.set({ docked: false, chosen: null });
    if (this.wasCaptured) void this.controls.capture();
  };

  /** Whether the player is in front of the shelf, give or take. */
  private nearShelf(slack = 0): boolean {
    const p = this.playback!.player;
    return p.z < SHELF.front + SHELF.dockDistance + slack && Math.abs(p.x - SHELF.x) < 0.95 + slack;
  }

  /** The point just in front of the shelf that a place on the screen is over. */
  private onShelf(x: number, y: number): Vec | null {
    const { from, dir } = this.look(x, y);
    const z = SHELF.front + 0.05;
    const far = (z - from[2]) / dir[2];
    return far > 0 && far < 12 ? [from[0] + dir[0] * far, from[1] + dir[1] * far, z] : null;
  }

  /** Tapped in the basket: the next tap on a slot places it. */
  choose(item: number, x: number, y: number) {
    if (!this.state.docked || this.state.out.includes(item)) return;
    this.cellAt.set(item, [x, y]);
    this.set({ chosen: this.state.chosen === item ? null : item });
    sounds.lift();
  }

  /** Under a finger, which may be a little lower than the place given. `home` is its cell in the basket. */
  drag(item: number, x: number, y: number, home: [number, number]) {
    if (!this.state.docked) return;
    const at = this.onShelf(x, y);
    if (!at) return;
    if (!this.state.out.includes(item)) {
      this.cellAt.set(item, home);
      this.set({ out: [...this.state.out, item], chosen: null });
      sounds.lift();
      const start = this.onShelf(...home);
      if (start) this.view.show(item, start);
    }
    this.view.show(item, at);
    this.view.shelf?.hover(slotAt(at[0], at[1]));
  }

  /** Let go of. Anywhere off the shelf just puts it back in the basket. */
  drop(item: number, x: number, y: number) {
    this.view.shelf?.hover(-1);
    if (!this.state.out.includes(item)) return;
    const at = this.onShelf(x, y);
    const slot = at ? slotAt(at[0], at[1]) : -1;
    if (slot >= 0) this.offer(item, slot);
    else this.goHome(item, []);
  }

  private tapShelf(x: number, y: number) {
    const at = this.onShelf(x, y);
    const slot = at ? slotAt(at[0], at[1]) : -1;
    if (slot < 0) return;
    const { chosen } = this.state;
    if (chosen === null) return this.say('Pick a bar from the basket first.');
    const start = this.onShelf(...this.cellAt.get(chosen)!);
    if (!start) return;
    this.view.show(chosen, start);
    this.set({ out: [...this.state.out, chosen] });
    this.offer(chosen, slot);
  }

  /** Puts a bar in its slot, or bounces it back into the basket. */
  private offer(item: number, slot: number) {
    const variety = this.varieties[item];
    const from = this.view.shownAt(item);
    if (!from) return;
    if (SHELF.varieties[slot] === variety) {
      // It stays on the finger's spot until the worker's copy sets off from there. See frame().
      this.view.show(item, from);
      this.sent.add(item);
      this.send({ type: 'shelve', item, slot, from });
      const next = this.state.cells.find((c) => c !== null && c !== item && this.varieties[c] === variety && !this.state.out.includes(c));
      if (this.state.chosen === item) this.set({ chosen: next ?? null });
      if (next !== undefined && next !== null) this.cellAt.set(next, this.cellPlace(next));
      return;
    }
    this.wrong++;
    this.view.shelf?.flash(slot, '#e0344f', 0.6);
    sounds.wrong();
    buzz([18, 40, 18]);
    this.goHome(item, [[slotX(slot), SHELF.board + 0.16, SHELF.front + 0.03], [slotX(slot), SHELF.board + 0.3, SHELF.front + 0.3]]);
  }

  /** Where a cell of the basket is on the screen. The page says, since only it knows. */
  cellPlace: (item: number) => [number, number] = () => [this.canvas.clientWidth / 2, this.canvas.clientHeight];

  private goHome(item: number, via: Vec[]) {
    const home = this.onShelf(...(this.cellAt.get(item) ?? this.cellPlace(item)));
    this.view.fly(item, home ? [...via, home] : via, via.length ? 0.42 : 0.16, () => this.backIn(item));
  }
  private backIn(item: number) {
    this.set({ out: this.state.out.filter((i) => i !== item) });
  }

  private placed(slot: number, count: number) {
    const shelf = this.state.shelf.map((n, i) => (i === slot ? count : n));
    this.set({ shelf });
    this.view.shelf?.label(slot, count);
    const row = count % ROW === 0;
    const full = count === PER_SLOT;
    this.view.shelf?.flash(slot, full ? '#2fb8a0' : '#ffffff', full ? 1 : row ? 0.85 : 0.3);
    sounds.place((count - 1) % ROW);
    buzz(full ? [20, 30, 40] : row ? 25 : 9);
    if (shelf.every((n) => n === PER_SLOT)) {
      sounds.finished();
      this.leaving = window.setTimeout(() => this.set({ done: { seconds: this.playedMs / 1000, wrong: this.wrong } }), 1300);
    } else {
      if (full) sounds.slot();
      else if (row) sounds.row();
      // Nothing left to sort, so back to the mess. After a beat, to enjoy the last one.
      clearTimeout(this.leaving);
      if (!this.held) this.leaving = window.setTimeout(() => !this.held && this.undock(), row ? 900 : 420);
    }
  }

  private key = (code: string) => {
    if (this.playing) {
      if (this.state.docked && ['KeyS', 'ArrowDown', 'Escape'].includes(code)) this.undock(false);
      return;
    }
    const power = (['reveal', 'levitate', 'summon', 'split'] as const)[Number(code.replace('Digit', '')) - 1];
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

    const wish = this.controls.wish();
    if (wish.x !== this.lastWish.x || wish.z !== this.lastWish.z) {
      this.lastWish = wish;
      this.send({ type: 'input', ...wish });
    }
    const { player } = this.playback;
    const fromX = player.x;
    const fromZ = player.z;
    this.playback.advance(Math.min(ms, 250) / 1000, this.view.place);
    if (this.state.job) this.faceForward(player.x - fromX, player.z - fromZ, ms / 1000);
    if (this.playing) this.play(ms / 1000, wish);
    const eye = eyePose(player, this.controls.yaw, this.controls.pitch);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const s = this.swing;
    this.view.draw(s ? between(eye, sortingPose(w / h, 52 / h, 104 / h), s * s * (3 - 2 * s)) : eye);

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

  /** The game's share of a frame: walking up to the shelf, and the camera's own ideas. */
  private play(dt: number, wish: { x: number; z: number }) {
    const { player, poses } = this.playback!;
    const { docked, done } = this.state;
    if (this.sent.size) {
      for (const item of this.sent) {
        if (poses[item * STRIDE + 1] < 0) continue;
        this.sent.delete(item);
        this.view.hide(item);
        this.backIn(item);
      }
    }
    if (!done && dt < 1 && (this.held || this.state.shelf.some(Boolean))) this.playedMs += dt * 1000;
    this.swing = Math.min(1, Math.max(0, this.swing + (docked ? dt : -dt) / SHELF.dockSeconds));
    if (docked) return;
    const near = this.nearShelf();
    if (!near && !this.nearShelf(0.15)) this.canDock = true;
    if (near && this.canDock && this.held && wish.z < -0.3) return this.dock(Math.atan2(wish.x, wish.z));
    // A mouse is quick enough to look down with. This is for thumbs.
    if (this.controls.captured) return;
    const { yaw, pitch, tilted } = this.controls;
    this.controls.tilted = 0;
    this.controls.pitch = this.tilt.update(dt, player, yaw, pitch, poses, wish.x !== 0 || wish.z !== 0, tilted);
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
    const { fps } = rates(lastSecond);
    this.set({
      readout: {
        fps,
        low: rates(this.recentFrames.map((f) => f.ms)).low,
        step: mean(this.recentSteps.map((s) => s.ms)),
        bodies: this.last.bodies,
        awake: this.last.awake,
        draws: this.view.drawCalls,
        speed: Math.min(1, this.recentSteps.length / PHYSICS.hz),
        resolution: this.resolution,
      },
    });
    this.slowFor = lastSecond.length > 5 && fps < VIEW.dropBelowFps ? this.slowFor + 1 : 0;
    if (this.slowFor >= 5 && this.resolution > VIEW.minPixelRatio) {
      this.slowFor = 0;
      this.resolution = Math.max(VIEW.minPixelRatio, this.resolution - 0.2);
      this.resize();
    }
  };

  private resetResolution() {
    this.slowFor = 0;
    this.resolution = Math.min(window.devicePixelRatio || 1, VIEW.maxPixelRatio);
    this.resize();
  }
  private resize = () => {
    this.view.resize(this.canvas.clientWidth, this.canvas.clientHeight, this.resolution);
  };

  private visibility = () => {
    this.controls.release();
    this.send({ type: 'pause', on: document.hidden });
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
        const row: Row = { ...load, ...summarise(recording), resolution: this.resolution, finished };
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
        this.set({ soak: [...this.state.soak, { minute, ...summarise(recording), resolution: this.resolution }] });
      }
    });
  }

  get gpu() {
    return this.view.gpu;
  }
}

const BARS_LOAD: Load = { count: BARS.count, layout: 'bars', dormant: false };
const emptyShelf = (layout: Layout) => ({
  cells: new Array<number | null>(roomFor(layout).capacity).fill(null),
  chosen: null, out: [], docked: false, shelf: new Array<number>(SLOTS).fill(0), done: null,
});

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
  levitate: 'Nothing there to lift. Look at a heap.',
  summon: 'None of those in the open nearby.',
  split: 'No spheres there. Look at some.',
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
    ...rates(r.frames),
    step: mean(r.steps),
    step95: percentile(r.steps, 0.95),
    bodies: r.bodies,
    awake: mean(r.awake),
    awakeMax: r.awake.reduce((a, b) => Math.max(a, b), 0),
    draws: r.draws,
    speed: r.elapsed ? Math.min(1, r.steps.length / ((r.elapsed / 1000) * PHYSICS.hz)) : 0,
  };
}
