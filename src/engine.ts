// Ties the worker, the picture and the thumbs together, and runs the benchmark and the soak.
// React reads `state` and calls the public methods. Nothing per-frame goes through React.
import {
  BUDGET, COUNTS, HANDS, LAYOUTS, LAYOUT_NAMES, PHYSICS, PLAYER, POWERS, ROOM, SOAK, VIEW, WALK, type Layout, type Power,
} from './config.ts';
import { clearRows, loadRows, saveRows, type Row, type SoakRow } from './results.ts';
import { varietiesFor, varietyName } from './sim/items.ts';
import type { FromWorker, Load, StepMessage, ToWorker } from './sim/protocol.ts';
import { spawnWorker } from './sim/spawn.ts';
import { setMuted, sounds } from './view/audio.ts';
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
  private wakeLock: { release(): Promise<void> } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.view = new StoreView(canvas);
    this.controls = new Controls(canvas);
    this.controls.yaw = PLAYER.start.yaw;
    this.state = {
      load: { count: 3000, layout: 'heaps', dormant: isPhone },
      loading: true,
      readout: { fps: 0, low: 0, step: 0, bodies: 0, awake: 0, draws: 0, speed: 1, resolution: 1 },
      job: null, mayDoze: false, rows: loadRows(), soak: [], soakLoad: null, notice: null,
      basket: [], inHand: null, target: null, ready: NOTHING_USED, cooldowns: true, sound: true, hint: null,
    };
    this.controls.onTap = this.tap;
    this.controls.onPut = this.putNext;
    this.controls.onKey = this.key;
    this.worker = spawnWorker();
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data);
    this.worker.onerror = (e) => this.set({ notice: `The physics worker died: ${e.message || 'it did not say why'}`, loading: false });
    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.visibility);
    this.pick({});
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
    this.set({ load, loading: true, basket: [], inHand: null, ready: NOTHING_USED });
    this.varieties = varietiesFor(load.count);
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
      this.view.stock(this.varieties, data.transforms);
      this.playback = new Playback(data.transforms, PLAYER.start, (buffer) => this.send({ type: 'recycle', buffer }, [buffer]));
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
    } else {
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
    this.set({
      basket,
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
    const hit = cast(this.playback!.poses, this.varieties, from, dir, HANDS.reach);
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
      const most = Math.sqrt(HANDS.reach ** 2 - PLAYER.eye ** 2);
      const out = Math.min(most, Math.max(PLAYER.radius + 0.25, floor * flat));
      x = from[0] + (dir[0] / flat) * out;
      z = from[2] + (dir[2] / flat) * out;
    }
    const mx = ROOM.halfX - 0.1;
    const mz = ROOM.halfZ - 0.1;
    return [Math.min(mx, Math.max(-mx, x)), y, Math.min(mz, Math.max(-mz, z))];
  }

  /** Where the middle of the screen is looking. Powers go off here. */
  private aim(): Vec {
    return this.landing(this.look(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2));
  }

  /** The item a tap at a point on the screen means, or -1. */
  private itemAt(x: number, y: number, reach: number = HANDS.reach): number {
    if (!this.playback) return -1;
    const ray = this.look(x, y);
    const slack = (HANDS.tapPixels / this.canvas.clientHeight) * 2 * Math.tan((VIEW.fov * Math.PI) / 360);
    return pick(this.playback.poses, this.varieties, ray.from, ray.dir, reach, slack);
  }

  private tap = (x: number, y: number) => {
    if (!this.playback || this.state.job) return;
    if (this.state.inHand !== null) return this.putAt(x, y, this.state.inHand);
    const item = this.itemAt(x, y);
    if (item < 0) {
      if (this.itemAt(x, y, 40) >= 0) this.say('Too far. Walk closer.');
      return;
    }
    if (this.held >= HANDS.capacity) return this.say('The basket is full. Put something down.');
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
    if (variety === undefined || this.state.job) return;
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
    if (power === 'summon' && this.held >= HANDS.capacity) return this.say('The basket is full. Put something down.');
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

  private key = (code: string) => {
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
    this.view.draw(player, this.controls.yaw, this.controls.pitch);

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
    this.controls.yaw = PLAYER.start.yaw;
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
