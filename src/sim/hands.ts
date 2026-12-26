// Picking up, putting down, and the powers that move things. All scripted motion: an item leaves
// physics, follows a path, and goes back to physics or into the basket at the end. No DOM in here.
import { HANDS, JARS, PLAYER, POWERS, SHELF, SHELVES, STACK } from '../config.ts';
import { VARIETIES, extents, isRound, kindOf, rng, slotful, sphereCandy, sphereColour } from './items.ts';
import { BOWL, anyhow, inJar, jarAt } from './jars.ts';
import { SLOTS, facing, kindAt, spot } from './shelf.ts';
import { furnitureAt, insideAny, sees } from './sight.ts';
import { STRIDE } from './stock.ts';
import type { Restore } from './protocol.ts';
import type { StoreWorld } from './world.ts';

interface Script {
  item: number;
  /** In steps. Below zero it is still waiting its turn. */
  age: number;
  life: number;
  /** Writes where the item is into `p`, STRIDE floats. */
  move(age: number, p: Float32Array): void;
  end(): void;
}

/** Where held items are kept: out of sight, and past where the camera can see. */
const NOWHERE = -100;
/** Where an item is, as far as a save is concerned. Anything else is lying about. */
export const HELD = 1;
export const SHELVED = 2;
const ease = (u: number) => u * u * (3 - 2 * u);
/** The nth of a round patch of points, each about `gap` from its neighbours. */
const patch = (n: number, gap: number): [number, number] => {
  const r = gap * 0.6 * Math.sqrt(n);
  return [r * Math.cos(n * 2.39996), r * Math.sin(n * 2.39996)];
};

/**
 * Whether a variety may go in a slot holding `count`: one of its own that has room, or a free one on a rack
 * for its kind, as long as it has not had its share. Nobody can use the slots up wrongly, because every slot
 * of a kind holds the same, and every variety's share of them holds exactly all of it.
 */
export function fits(claims: ArrayLike<number>, count: number, slot: number, variety: number): boolean {
  const kind = kindOf(variety);
  if (kindAt(slot) !== kind) return false;
  if (claims[slot] === variety) return count < slotful(kind);
  if (claims[slot] >= 0) return false;
  let has = 0;
  for (let i = 0; i < claims.length; i++) if (claims[i] === variety) has++;
  return has < STACK[kind].slots;
}

export class Hands {
  /** Item numbers, oldest first. */
  readonly basket: number[] = [];
  /** Items the basket holds. */
  capacity: number;
  /** Set when `basket` has changed since somebody last cleared it. */
  basketChanged = false;
  /** The jawbreakers in the player's cup, oldest first, and how many it holds. None in the stress test, where they go in the basket. */
  readonly cup: number[] = [];
  cupSize = 0;
  cupChanged = false;
  /** How many the scoop takes. */
  scoopful = 0;
  /** What Split goes by: 1 is colour, 2 is candy too. */
  finesse = 1;
  /** Jawbreakers that have landed in a jar since somebody last emptied this. */
  poured: { jar: number; count: number; item: number }[] = [];
  private jars = Array.from({ length: JARS.count }, () => ({ variety: -1, given: 0, landed: 0, items: [] as number[] }));
  /** The bowl has been filled, so the jars are open. */
  private bowlDone = false;
  /** Pieces that have landed on the shelf since somebody last emptied this. */
  placed: { slot: number; count: number }[] = [];
  /** The variety each slot belongs to, or -1. */
  private claims = SLOTS.map(() => -1);
  /** How many each slot has been given, and how many have arrived. */
  private given = SLOTS.map(() => 0);
  private landed = SLOTS.map(() => 0);
  /** How far the player can get at things, and how many the magnet takes. */
  reach = Infinity;
  pull: number = POWERS.magnet.most;
  /** How many come when called. */
  call: number = POWERS.summon.most;
  private world: StoreWorld;
  private varieties: Uint8Array;
  private scripts = new Map<number, Script>();
  /** Items on their way in, to the basket and to the cup. They already have a place. */
  private incoming = 0;
  private cupIncoming = 0;
  private random = rng(1);

  constructor(world: StoreWorld, varieties: Uint8Array) {
    this.world = world;
    this.capacity = world.room.capacity;
    this.varieties = varieties;
  }

  get room() {
    return this.capacity - this.basket.length - this.incoming;
  }

  /** Whether an item goes in the cup and not the basket. */
  private cupped(item: number) {
    return this.cupSize > 0 && isRound(this.varieties[item]);
  }
  get cupRoom() {
    return this.cupSize - this.cup.length - this.cupIncoming;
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
    if ((this.cupped(item) ? this.cupRoom : this.room) <= 0 || !this.world.lying(item)) return false;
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

  /** Puts a held item in a slot, setting off from wherever the player's finger had it. Claims a free one. */
  shelve(item: number, slot: number, [x, y, z]: [number, number, number]): boolean {
    const at = this.basket.indexOf(item);
    const variety = this.varieties[item];
    if (at < 0 || !fits(this.claims, this.given[slot], slot, variety)) return false;
    this.basket.splice(at, 1);
    this.basketChanged = true;
    this.claims[slot] = variety;
    const { yaw } = SHELVES[SLOTS[slot].shelf];
    const [tx, ty, tz] = spot(slot, this.given[slot]++);
    const turned = facing(variety, slot);
    const p = this.pose(item);
    p.set([x, y, z, ...turned]);
    this.world.touch(item);
    // Swings over to just in front of its place, then goes in with a push.
    const over = SHELF.placeSteps * 0.7;
    this.scripts.set(item, {
      item, age: 0, life: SHELF.placeSteps,
      move: (age, out) => {
        const u = ease(Math.min(1, age / over));
        const left = 1 - Math.max(0, (age - over) / (SHELF.placeSteps - over)) ** 2;
        out[0] = x + (tx + Math.sin(yaw) * 0.11 * left - x) * u;
        out[1] = y + (ty + 0.012 * left - y) * u + Math.sin(u * Math.PI) * 0.04;
        out[2] = z + (tz + Math.cos(yaw) * 0.11 * left - z) * u;
      },
      end: () => {
        p.set([tx, ty, tz, ...turned]);
        this.world.touch(item);
        this.placed.push({ slot, count: ++this.landed[slot] });
      },
    });
    return true;
  }

  /** Picks up from a save: which items are held, which are on the racks, and how many are in each slot. The world must agree. */
  restore({ where, claims, counts, jars, jarred, bowl }: Pick<Restore, 'where' | 'claims' | 'counts' | 'jars' | 'jarred' | 'bowl'>) {
    claims.forEach((variety, slot) => (this.claims[slot] = variety));
    this.bowlDone = bowl;
    where.forEach((place, item) => {
      if (place && this.cupped(item)) {
        const jar = place === HELD ? -1 : jars.indexOf(this.varieties[item]);
        if (jar < 0) {
          this.cup.push(item);
          this.pose(item)[1] = NOWHERE;
        } else {
          const j = this.jars[jar];
          j.variety = jars[jar];
          this.pose(item).set([...inJar(jar, j.given++, !bowl), ...anyhow(item)]);
          j.landed = j.given;
          j.items.push(item);
        }
      } else if (place === HELD) {
        this.basket.push(item);
        this.pose(item)[1] = NOWHERE;
      } else if (place === SHELVED) {
        const variety = this.varieties[item];
        const slot = claims.findIndex((v, i) => v === variety && this.given[i] < counts[i]);
        this.pose(item).set([...spot(slot, this.given[slot]++), ...facing(variety, slot)]);
      }
    });
    if (this.jars.some((j, jar) => j.given !== jarred[jar])) throw new Error('That save has the wrong things in its jars.');
    this.landed = [...this.given];
    this.basketChanged = this.cupChanged = true;
  }

  /** Tips the basket out onto a place, or only some of what is in it. */
  tip(x: number, z: number, only?: number[]): number {
    const items = this.basket.filter((item) => !only || only.includes(item));
    for (const item of items) this.basket.splice(this.basket.indexOf(item), 1);
    this.basketChanged = true;
    return this.scatter(items, x, z);
  }
  /** The same with the cup. */
  spill(x: number, z: number): number {
    this.cupChanged = true;
    return this.scatter(this.cup.splice(0), x, z);
  }
  private scatter(items: number[], x: number, z: number): number {
    const near = new Nearby(this.world, x, z, 1);
    items.forEach((item, n) => {
      const [dx, dz] = patch(n, isRound(this.varieties[item]) ? 0.07 : 0.13);
      const [px, pz] = this.inside(x + dx, z + dz);
      this.send(item, px, near.surface(px, pz, 0.09) + this.standing(item) + 0.06, pz, HANDS.putSteps + 6, n * 2);
    });
    return items.length;
  }

  /** Pulls in the nearest target items that nothing is lying on. Returns how many. */
  summon(target: number): number {
    const { player, transforms: t } = this.world;
    const { radius } = POWERS.summon;
    const { fixtures } = this.world.room;
    const near = new Nearby(this.world, player.x, player.z, radius + 0.1);
    const found: { item: number; d: number }[] = [];
    for (const item of near.items) {
      if (this.varieties[item] !== target) continue;
      const d = Math.hypot(t[item * STRIDE] - player.x, t[item * STRIDE + 2] - player.z);
      if (d < radius && !near.covered(item)) found.push({ item, d });
    }
    found.sort((a, b) => a.d - b.d);
    const space = found.length && this.cupped(found[0].item) ? this.cupRoom : this.room;
    const taken = found.slice(0, Math.min(this.call, Math.max(0, space)));
    taken.forEach(({ item, d }, n) => {
      // Up and over, if there is something in the way.
      const o = item * STRIDE;
      const open = sees(fixtures, [player.x, PLAYER.eye, player.z], [t[o], t[o + 1], t[o + 2]]);
      this.fetch(item, n * 2, HANDS.grabSteps + Math.round(d * 5), open ? 0.25 : 1.9);
    });
    return taken.length;
  }

  /** Grabs whatever is nearest to where the player is looking, target or not. Not jawbreakers, which have a scoop. Returns how many. */
  magnet(x: number, z: number): number {
    const { reach } = this.world.room;
    const taken = this.nearest(x, z, Math.max(POWERS.magnet.radius, Math.min(reach, this.reach)), Math.min(this.pull, this.room), (item) => !this.cupped(item));
    taken.forEach((item, n) => this.fetch(item, n, HANDS.grabSteps + 4));
    return taken.length;
  }

  /** Fills the cup with the jawbreakers nearest to where the player is looking, whatever they are. Returns how many. */
  scoop(x: number, z: number): number {
    const { player } = this.world;
    const away = Math.hypot(x - player.x, z - player.z);
    const taken = this.nearest(x, z, Math.max(this.reach, away) + 0.4, Math.min(this.scoopful, this.cupRoom), (item) => this.cupped(item), 0.9);
    taken.forEach((item, n) => this.fetch(item, n >> 2, HANDS.grabSteps));
    return taken.length;
  }

  /**
   * Tips the whole cup into a jar. Its own sort stays in, for as long as there is room, and everything else
   * bounces off the rim and on to the floor in front of the counter. Returns how many stayed, or -1 if it was refused.
   */
  pour(jar: number, variety: number): number {
    const j = this.jars[jar];
    const bowl = !this.bowlDone;
    if (!j || !this.cup.length || (bowl && jar) || !isRound(variety)) return -1;
    if (j.variety >= 0 ? j.variety !== variety : this.jars.some((other) => other.variety === variety)) return -1;
    const most = bowl ? JARS.bowl : JARS.holds;
    if (j.given >= most) return -1;
    j.variety = variety;
    const items = this.cup.splice(0);
    this.cupChanged = true;
    const { x, z } = this.world.player;
    const [jx, jy, jz] = bowl ? BOWL : jarAt(jar);
    const mouth = jy + (bowl ? 0.14 : JARS.height + 0.07);
    let kept = 0;
    let back = 0;
    items.forEach((item, n) => {
      const p = this.pose(item);
      p.set([x, 1.05, z, ...anyhow(item)]);
      this.world.touch(item);
      const stays = this.varieties[item] === variety && j.given < most;
      const nth = stays ? j.given++ : 0;
      const [tx, ty, tz] = stays ? inJar(jar, nth, bowl)
        // Spread out in front, so that they do not land on each other.
        : [jx + ((back % 6) - 2.5) * 0.09 + (this.random() - 0.5) * 0.04, 0.35 + Math.floor(back / 6) * 0.07, JARS.z - 0.56 - (back++ % 4) * 0.08 - this.random() * 0.04];
      const [over, drop] = [15, stays ? 7 : 13];
      this.scripts.set(item, {
        item, age: -Math.floor(n * 1.5), life: over + drop,
        move: (age, out) => {
          if (age <= over) {
            const u = age / over;
            out[0] = x + (jx - x) * u;
            out[1] = 1.05 + (mouth - 1.05) * u + Math.sin(u * Math.PI) * 0.22;
            out[2] = z + (jz - z) * u;
          } else {
            const u = (age - over) / drop;
            out[0] = jx + (tx - jx) * u;
            out[1] = mouth + (ty - mouth) * u * u + (stays ? 0 : Math.sin(u * Math.PI) * 0.16);
            out[2] = jz + (tz - jz) * u;
          }
        },
        end: () => {
          p[0] = tx;
          p[1] = ty;
          p[2] = tz;
          this.world.touch(item);
          if (!stays) return this.world.giveBack(item);
          j.items.push(item);
          this.poured.push({ jar, count: ++j.landed, item });
          if (bowl && j.landed === most) this.empty();
        },
      });
      if (stays) kept++;
    });
    // Wherever the player is standing, what bounces off has to have something to land on.
    if (back) this.world.stir(jx, JARS.z - 0.68, 0.4, 3);
    return kept;
  }
  /** The bowl is full, so what is in it goes in the first jar, and the lids come off. */
  private empty() {
    this.bowlDone = true;
    this.jars[0].items.forEach((item, n) => {
      const to = inJar(0, n);
      this.fly(item, this.pose(item).slice(), () => to, 24, 40 + n * 3, 0.42, () => this.world.touch(item));
    });
  }

  /** The nearest items to a place that the player can get at, off the top first. */
  private nearest(x: number, z: number, radius: number, most: number, only: (item: number) => boolean, within = Infinity): number[] {
    const { player, transforms: t } = this.world;
    const { fixtures } = this.world.room;
    const near = new Nearby(this.world, player.x, player.z, radius);
    // So a heap is skimmed and not hollowed out.
    const far = (i: number) => Math.hypot(t[i * STRIDE] - x, t[i * STRIDE + 2] - z) - t[i * STRIDE + 1] * 3;
    const taken: number[] = [];
    // Not through walls. Checked last, because it is the dear part.
    for (const { item, d } of near.items.filter(only).map((item) => ({ item, d: far(item) })).sort((a, b) => a.d - b.d)) {
      if (taken.length >= most || d > within) break;
      const o = item * STRIDE;
      if (sees(fixtures, [player.x, PLAYER.eye, player.z], [t[o], t[o + 1], t[o + 2]])) taken.push(item);
    }
    return taken;
  }

  /** Sorts the spheres in a circle into five patches, one per colour, on the player's side of it. Once it knows the two candies apart, ten. */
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
    const patchOf = (item: number) => sphereColour(this.varieties[item]) + (this.finesse > 1 ? sphereCandy(this.varieties[item]) * colours : 0);
    const counts = new Array<number>(this.finesse > 1 ? colours * 2 : colours).fill(0);
    for (const item of spheres) counts[patchOf(item)]++;
    // As far apart as the biggest patch needs.
    const apart = Math.max(0.5, Math.hypot(...patch(Math.max(...counts), 0.043)) * 2 + 0.12);
    const rows = counts.map((_, c) => {
      const side = ((c % colours) - (colours - 1) / 2) * apart;
      const out = ahead + Math.floor(c / colours) * apart;
      return this.inside(player.x + ax * out - az * side, player.z + az * out + ax * side, 0.3);
    });
    counts.fill(0);
    const floor = new Nearby(world, player.x + ax * ahead, player.z + az * ahead, 2);
    const moving = new Set(spheres);
    const places = spheres.map((item) => {
      const c = patchOf(item);
      const [dx, dz] = patch(counts[c]++, 0.043);
      const [px, pz] = this.inside(rows[c][0] + dx, rows[c][1] + dz);
      const top = floor.surface(px, pz, 0.09, moving);
      // On the bare floor they are where they would come to rest anyway, which saves waking hundreds at once.
      return { item, px, pz, flat: !top, y: top + this.standing(item) + (top ? 0.005 : 0) };
    });
    for (const { item, px, pz, y, flat } of places) {
      const from = this.pose(item).slice();
      world.take(item);
      this.fly(item, from, () => [px, y, pz], 50, Math.round(this.random() * 30), 0.7, () => world.giveBack(item, flat && this.cupSize > 0));
    }
    world.stir(x, z, radius, 1);
    for (const [px, pz] of rows) world.stir(px, pz, 0.45, 3);
    return spheres.length;
  }

  // The parts those are made of.

  private pose(item: number) {
    return this.world.transforms.subarray(item * STRIDE, (item + 1) * STRIDE);
  }

  /** Keeps a place off the walls, and on the player's side of any furniture, by bringing it back towards them. */
  private inside(x: number, z: number, margin = 0.1): [number, number] {
    const { room, player } = this.world;
    const mx = room.halfX - margin;
    const mz = room.halfZ - margin;
    x = Math.min(mx, Math.max(-mx, x));
    z = Math.min(mz, Math.max(-mz, z));
    const free = Math.min(1, furnitureAt(room.fixtures, [player.x, 0.3, player.z], [x - player.x, 0, z - player.z]));
    x = player.x + (x - player.x) * free;
    z = player.z + (z - player.z) * free;
    const d = Math.hypot(player.x - x, player.z - z);
    for (let gone = 0; gone < d && insideAny(room.fixtures, x, z, margin); gone += 0.05) {
      x += ((player.x - x) / Math.max(0.05, d - gone)) * 0.05;
      z += ((player.z - z) / Math.max(0.05, d - gone)) * 0.05;
    }
    return [x, z];
  }

  /** How high an item's middle is when it lies flat. */
  private standing(item: number) {
    const { shape } = VARIETIES[this.varieties[item]].kind;
    return shape.kind === 'capsule' ? shape.radius : extents(shape)[1];
  }

  /** Flies an item to the basket. */
  private fetch(item: number, delay: number, steps = HANDS.grabSteps, arc = 0.25) {
    const { world } = this;
    const from = this.pose(item).slice();
    const lying = world.lying(item);
    // Something with nothing round it in physics has nothing round it to disturb.
    if (lying) {
      world.take(item);
      if (Math.hypot(from[0] - world.player.x, from[2] - world.player.z) < Math.max(world.room.reach, Math.min(9, this.reach))) world.stir(from[0], from[2], 0.25, 1.5);
    }
    const cupped = this.cupped(item);
    if (cupped) this.cupIncoming++;
    else this.incoming++;
    this.fly(item, from, () => [world.player.x, 0.95, world.player.z], steps, delay, arc, () => {
      if (cupped) {
        this.cupIncoming--;
        this.cup.push(item);
        this.cupChanged = true;
      } else {
        this.incoming--;
        this.basket.push(item);
        this.basketChanged = true;
      }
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
      item, age: -delay, life: steps,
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
