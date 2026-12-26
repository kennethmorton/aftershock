// Picking up, putting down, and the powers that move things. All scripted motion: an item leaves
// physics, follows a path, and goes back to physics or into the basket at the end. No DOM in here.
import { HANDS, PHYSICS, POWERS, SHELF } from '../config.ts';
import { VARIETIES, extents, rng, sphereColour } from './items.ts';
import { FACING, PER_SLOT, SLOTS, spot } from './shelf.ts';
import { STRIDE } from './stock.ts';
import type { StoreWorld } from './world.ts';

interface Script {
  item: number;
  /** In steps. Below zero it is still waiting its turn. */
  age: number;
  life: number;
  /** Writes where the item is into `p`, STRIDE floats. */
  move(age: number, p: Float32Array): void;
  end(): void;
  /** Can be snatched out of the air. */
  loose: boolean;
}

/** Where held items are kept: out of sight, and past where the camera can see. */
const NOWHERE = -100;
const ease = (u: number) => u * u * (3 - 2 * u);
/** The nth of a round patch of points, each about `gap` from its neighbours. */
const patch = (n: number, gap: number): [number, number] => {
  const r = gap * 0.6 * Math.sqrt(n);
  return [r * Math.cos(n * 2.39996), r * Math.sin(n * 2.39996)];
};

export class Hands {
  /** Item numbers, oldest first. */
  readonly basket: number[] = [];
  /** Set when `basket` has changed since somebody last cleared it. */
  basketChanged = false;
  /** Pieces that have landed on the shelf since somebody last emptied this. */
  placed: { slot: number; count: number }[] = [];
  /** How many each slot has been given, and how many have arrived. */
  private shelf = new Array<number>(SLOTS).fill(0);
  private landed = new Array<number>(SLOTS).fill(0);
  private world: StoreWorld;
  private varieties: Uint8Array;
  private scripts = new Map<number, Script>();
  /** Items on their way in. They already have a place. */
  private incoming = 0;
  private random = rng(1);

  constructor(world: StoreWorld, varieties: Uint8Array) {
    this.world = world;
    this.varieties = varieties;
  }

  get room() {
    return this.world.room.capacity - this.basket.length - this.incoming;
  }

  /** Call once before every world.step(). */
  step() {
    for (const script of [...this.scripts.values()]) {
      script.age++;
      if (script.age < 0) continue;
      if (script.age >= script.life) {
        this.scripts.delete(script.item);
        script.end();
      } else {
        script.move(script.age, this.pose(script.item));
        this.world.touch(script.item);
      }
    }
  }

  grab(item: number): boolean {
    const flying = this.scripts.get(item);
    if (this.room <= 0 || (flying ? !flying.loose : !this.world.lying(item))) return false;
    this.fetch(item, 0);
    return true;
  }

  /** Puts one held item down at a place, flat, turned any old way. `y` is the surface it goes on. */
  put(item: number, x: number, y: number, z: number): boolean {
    const at = this.basket.indexOf(item);
    if (at < 0) return false;
    this.basket.splice(at, 1);
    this.basketChanged = true;
    this.send(item, x, y + this.standing(item) + 0.01, z, HANDS.putSteps, 0);
    return true;
  }

  /**
   * Puts a held item on the shelf, starting from wherever the player's finger had it. Only its own
   * slot takes it. The page turns wrong ones away itself, so it can do it on the spot.
   */
  shelve(item: number, slot: number, [x, y, z]: [number, number, number]): boolean {
    const at = this.basket.indexOf(item);
    if (at < 0 || SHELF.varieties[slot] !== this.varieties[item] || this.shelf[slot] >= PER_SLOT) return false;
    this.basket.splice(at, 1);
    this.basketChanged = true;
    const [tx, ty, tz] = spot(slot, this.shelf[slot]++);
    const p = this.pose(item);
    p.set([x, y, z, ...FACING]);
    this.world.touch(item);
    // Swings over to just in front of its place, then goes in with a push.
    const over = SHELF.placeSteps * 0.7;
    this.scripts.set(item, {
      item, age: 0, life: SHELF.placeSteps, loose: false,
      move: (age, out) => {
        const u = ease(Math.min(1, age / over));
        const push = Math.max(0, (age - over) / (SHELF.placeSteps - over)) ** 2;
        out[0] = x + (tx - x) * u;
        out[1] = y + (ty + 0.012 * (1 - push) - y) * u + Math.sin(u * Math.PI) * 0.04;
        out[2] = z + (tz + 0.11 * (1 - push) - z) * u;
      },
      end: () => {
        p.set([tx, ty, tz, ...FACING]);
        this.world.touch(item);
        this.placed.push({ slot, count: ++this.landed[slot] });
      },
    });
    return true;
  }

  /** Empties the whole basket onto a place. */
  tip(x: number, z: number): number {
    const near = new Nearby(this.world, x, z, 1);
    const items = this.basket.splice(0);
    this.basketChanged = true;
    items.forEach((item, n) => {
      const [dx, dz] = patch(n, 0.13);
      const [px, pz] = this.inside(x + dx, z + dz);
      this.send(item, px, near.surface(px, pz, 0.09) + this.standing(item) + 0.06, pz, HANDS.putSteps + 6, n * 2);
    });
    return items.length;
  }

  /** Pulls in the nearest target items that nothing is lying on. Returns how many. */
  summon(target: number): number {
    const { player, transforms: t } = this.world;
    const { radius, most } = POWERS.summon;
    const near = new Nearby(this.world, player.x, player.z, radius + 0.1);
    const found: { item: number; d: number }[] = [];
    for (const item of near.items) {
      if (this.varieties[item] !== target) continue;
      const d = Math.hypot(t[item * STRIDE] - player.x, t[item * STRIDE + 2] - player.z);
      if (d < radius && !near.covered(item)) found.push({ item, d });
    }
    found.sort((a, b) => a.d - b.d);
    const taken = found.slice(0, Math.min(most, Math.max(0, this.room)));
    taken.forEach(({ item, d }, n) => this.fetch(item, n * 2, HANDS.grabSteps + Math.round(d * 5)));
    return taken.length;
  }

  /** Lifts everything but the target out of a circle, holds it up, then lowers it. */
  levitate(target: number | null, x: number, z: number): number {
    const { world } = this;
    const { radius, seconds, height } = POWERS.levitate;
    const near = new Nearby(world, x, z, radius);
    const items = near.items.filter((i) => this.varieties[i] !== target);
    if (!items.length) return 0;
    const hz = PHYSICS.hz;
    const up = 0.7 * hz;
    const down = 0.8 * hz;
    const life = seconds * hz;
    for (const item of items) {
      const from = this.pose(item).slice();
      const dx = from[0] - x;
      const dz = from[2] - z;
      const beat = this.random() * 6.28;
      world.take(item);
      this.scripts.set(item, {
        item, age: 0, loose: true,
        // Let go from the bottom up, a few at a time.
        life: life + Math.round(from[1] * 60 + this.random() * 6),
        move: (age, p) => {
          const lift = age < up ? ease(age / up) : age > life - down ? ease(Math.max(0, (life - age) / down)) : 1;
          // The heap keeps its shape but swells a little, so nothing overlaps when it is let go.
          const swell = 1 + 0.25 * Math.min(1, age / up);
          const turn = 0.25 * (age / hz);
          const c = Math.cos(turn);
          const s = Math.sin(turn);
          [p[0], p[2]] = this.inside(x + (dx * c + dz * s) * swell, z + (dz * c - dx * s) * swell);
          p[1] = from[1] * swell * (1 + lift) + 0.12 * Math.min(1, age / up) + lift * height
            + Math.sin(age * 0.06 + beat) * 0.03 * lift;
          spin(from, turn, p);
        },
        end: () => world.giveBack(item),
      });
    }
    world.stir(x, z, radius + 0.1, seconds + 2);
    return items.length;
  }

  /** Sorts the spheres in a circle into five patches, one per colour, on the player's side of it. */
  split(x: number, z: number): number {
    const { world } = this;
    const { player } = world;
    const { radius, colours } = POWERS.split;
    const near = new Nearby(world, x, z, radius);
    const spheres = near.items.filter((i) => VARIETIES[this.varieties[i]].kind.id === 'sphere');
    if (!spheres.length) return 0;
    // A row across the player's view, a step closer than where they are looking.
    let ax = x - player.x;
    let az = z - player.z;
    const away = Math.hypot(ax, az) || 1;
    ax /= away;
    az /= away;
    const ahead = Math.max(1, away - 0.9);
    const counts = new Array<number>(colours).fill(0);
    const rows = Array.from({ length: colours }, (_, c) => {
      const side = (c - (colours - 1) / 2) * 0.5;
      return this.inside(player.x + ax * ahead - az * side, player.z + az * ahead + ax * side, 0.3);
    });
    const floor = new Nearby(world, player.x + ax * ahead, player.z + az * ahead, 2);
    const moving = new Set(spheres);
    const places = spheres.map((item) => {
      const c = sphereColour(this.varieties[item]);
      const [dx, dz] = patch(counts[c]++, 0.05);
      const [px, pz] = this.inside(rows[c][0] + dx, rows[c][1] + dz);
      return { item, px, pz, y: floor.surface(px, pz, 0.06, moving) + this.standing(item) + 0.005 };
    });
    for (const { item, px, pz, y } of places) {
      const from = this.pose(item).slice();
      world.take(item);
      this.fly(item, from, () => [px, y, pz], 50, Math.round(this.random() * 30), 0.7, () => world.giveBack(item));
    }
    world.stir(x, z, radius, 1);
    for (const [px, pz] of rows) world.stir(px, pz, 0.45, 3);
    return spheres.length;
  }

  // The parts those are made of.

  private pose(item: number) {
    return this.world.transforms.subarray(item * STRIDE, (item + 1) * STRIDE);
  }

  /** Keeps a place off the walls. */
  private inside(x: number, z: number, margin = 0.1): [number, number] {
    const mx = this.world.room.halfX - margin;
    const mz = this.world.room.halfZ - margin;
    return [Math.min(mx, Math.max(-mx, x)), Math.min(mz, Math.max(-mz, z))];
  }

  /** How high an item's middle is when it lies flat. */
  private standing(item: number) {
    const { shape } = VARIETIES[this.varieties[item]].kind;
    return shape.kind === 'capsule' ? shape.radius : extents(shape)[1];
  }

  /** Flies an item to the basket. */
  private fetch(item: number, delay: number, steps = HANDS.grabSteps) {
    const { world } = this;
    const from = this.pose(item).slice();
    const lying = world.lying(item);
    // Something with nothing round it in physics has nothing round it to disturb.
    if (lying) {
      world.take(item);
      if (Math.hypot(from[0] - world.player.x, from[2] - world.player.z) < world.room.reach) world.stir(from[0], from[2], 0.25, 1.5);
    }
    this.incoming++;
    this.fly(item, from, () => [world.player.x, 0.95, world.player.z], steps, delay, 0.25, () => {
      this.incoming--;
      this.basket.push(item);
      this.basketChanged = true;
      this.pose(item)[1] = NOWHERE;
      world.touch(item);
    });
  }

  /** Flies a held item from the player to a place and lets go of it there. */
  private send(item: number, x: number, y: number, z: number, steps: number, delay: number) {
    const { world } = this;
    const turn = this.random() * 6.28;
    const { shape } = VARIETIES[this.varieties[item]].kind;
    // Boxes lie on their backs. A capsule's long side is up until it is laid over.
    const flat = shape.kind === 'capsule' ? [0, 0, 0, 0, 0, Math.SQRT1_2, Math.SQRT1_2] : [0, 0, 0, 0, 0, 0, 1];
    const from = new Float32Array(STRIDE);
    spin(Float32Array.from(flat), turn, from);
    from[0] = world.player.x;
    from[1] = 0.95;
    from[2] = world.player.z;
    this.fly(item, from, () => [x, y, z], steps, delay, 0.2, () => {
      world.giveBack(item);
      world.stir(x, z, 0.12, 1.5);
    });
  }

  private fly(
    item: number, from: Float32Array, to: () => [number, number, number],
    steps: number, delay: number, arc: number, done: () => void,
  ) {
    this.scripts.set(item, {
      item, age: -delay, life: steps, loose: false,
      move: (age, p) => {
        const u = ease(age / steps);
        const [x, y, z] = to();
        p[0] = from[0] + (x - from[0]) * u;
        p[1] = from[1] + (y - from[1]) * u + Math.sin(u * Math.PI) * arc;
        p[2] = from[2] + (z - from[2]) * u;
        for (let k = 3; k < STRIDE; k++) p[k] = from[k];
      },
      end: () => {
        const p = this.pose(item);
        [p[0], p[1], p[2]] = to();
        done();
      },
    });
  }
}

/** Turns the rotation in `from` about the vertical, into `out`. */
function spin(from: Float32Array, angle: number, out: Float32Array) {
  const s = Math.sin(angle / 2);
  const c = Math.cos(angle / 2);
  const [, , , x, y, z, w] = from;
  out[3] = c * x + s * z;
  out[4] = c * y + s * w;
  out[5] = c * z - s * x;
  out[6] = c * w - s * y;
}

const CELL = 0.1;

/** The items lying within a circle, in a grid, for asking what is on top of what. */
export class Nearby {
  readonly items: number[] = [];
  private cells = new Map<number, number[]>();
  private t: Float32Array;

  constructor(world: StoreWorld, x: number, z: number, r: number) {
    this.t = world.transforms;
    for (let i = 0; i < world.count; i++) {
      if (!world.lying(i)) continue;
      const ix = this.t[i * STRIDE];
      const iz = this.t[i * STRIDE + 2];
      if (Math.hypot(ix - x, iz - z) > r) continue;
      this.items.push(i);
      const c = Math.floor(ix / CELL) * 4096 + Math.floor(iz / CELL);
      const cell = this.cells.get(c);
      if (cell) cell.push(i);
      else this.cells.set(c, [i]);
    }
  }

  /** Every item whose middle is within `r` of a place. `r` is at most CELL. */
  private around(x: number, z: number, r: number, visit: (i: number, y: number) => void) {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const i of this.cells.get((cx + dx) * 4096 + cz + dz) ?? []) {
        const o = i * STRIDE;
        if (Math.hypot(this.t[o] - x, this.t[o + 2] - z) < r) visit(i, this.t[o + 1]);
      }
    }
  }

  /** Whether something is lying on an item. */
  covered(item: number): boolean {
    const o = item * STRIDE;
    let hit = false;
    this.around(this.t[o], this.t[o + 2], 0.045, (i, y) => {
      if (i !== item && y > this.t[o + 1] + 0.014) hit = true;
    });
    return hit;
  }

  /** About how high the mess is at a place. */
  surface(x: number, z: number, r: number, ignore?: Set<number>): number {
    let top = 0;
    this.around(x, z, r, (i, y) => {
      if (!ignore?.has(i)) top = Math.max(top, y + 0.025);
    });
    return top;
  }
}
