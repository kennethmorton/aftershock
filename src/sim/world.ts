// The physics. No DOM and no worker in here, so scripts and tests run the same code the phone does.
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { DORMANT, PHYSICS, PLAYER, ROOM, STORE, WALK, type Room } from '../config.ts';
import { VARIETIES, type Shape } from './items.ts';
import { insideAny } from './sight.ts';
import { STRIDE } from './stock.ts';

let ready: Promise<void> | null = null;
export const initPhysics = () => (ready ??= RAPIER.init());

/** Where an item stands with physics. */
const OUT = 0; // dormant: no body, just a saved position
const PINNED = 1; // a fixed body, holding up its neighbours
const LIVE = 2; // a dynamic body, asleep or awake
const AWAY = 3; // no body: held, flying, or being moved by a script. See hands.ts

/** Items in neighbouring cells of this size (m) count as touching. As long as the longest item. */
const TOUCHING = 0.14;
/** The same for two jawbreakers in the store, and for one and anything else. They lie close together without touching, so near is not enough. */
const FLAT_TOUCHING = 0.044;
const FLAT_TO_BOX = 0.115;
/** Width of the pinned ring round a spot, in metres. */
const SPOT_MARGIN = 0.8;
const SETTLE_DISTANCE_SQ = PHYSICS.settle.distance ** 2;
/** The dot product of two rotations that far apart. */
const SETTLE_DOT = Math.cos(PHYSICS.settle.angle / 2);

function colliderFor(shape: Shape) {
  switch (shape.kind) {
    case 'box': return RAPIER.ColliderDesc.cuboid(shape.x, shape.y, shape.z);
    case 'capsule': return RAPIER.ColliderDesc.capsule(shape.half, shape.radius);
    case 'sphere': return RAPIER.ColliderDesc.ball(shape.radius);
  }
}

export interface Stats {
  /** Items with a body, awake, asleep or pinned. */
  bodies: number;
  awake: number;
}

export class StoreWorld {
  readonly count: number;
  /** The last known place of every item, STRIDE floats each. */
  readonly transforms: Float32Array;
  /** Items that moved in the last step, or have just stopped. The first `movedCount` are valid. */
  readonly moved: Uint16Array;
  movedCount = 0;
  readonly stats: Stats = { bodies: 0, awake: 0 };
  /** Times an item was found inside the floor or a wall and put back. Should be rare. */
  rescued = 0;
  readonly room: Room;
  readonly player: { x: number; z: number };
  /** Direction the player wants to go, in world space, length 0 to 1. */
  readonly wish = { x: 0, z: 0 };
  /** Metres per second. */
  speed: number = PLAYER.speed;
  /** Next waypoint of the benchmark walk, or -1 when a person is driving. */
  walking = -1;
  dormant: boolean;

  private world: RAPIER.World;
  /** One description per variety, reused for every item of it. */
  private colliders = VARIETIES.map(({ kind }) =>
    colliderFor(kind.shape).setFriction(PHYSICS.friction).setRestitution(PHYSICS.restitution).setDensity(600));
  private playerBody: RAPIER.RigidBody;
  private varieties: Uint8Array;
  private isBox: Uint8Array;
  /** Lies on the floor in one layer, so there is no edge to slump and nothing to pin. */
  private flat: Uint8Array;
  private anyFlat: boolean;
  private bodies: (RAPIER.RigidBody | null)[];
  private state: Uint8Array;
  private itemOf = new Map<number, number>();
  private isAwake: Uint8Array;
  private wasAwake: Uint8Array;
  private awakeList: Uint16Array;
  private spareList: Uint16Array;
  private awakeCount = 0;
  /** Steps left in which bodies this class added, removed or pinned may wake others by mistake. */
  private disturbed = 0;
  private steps = 0;
  /** Places where something was just taken, dropped or cast. Kept in physics however far off they are. */
  private spots: { x: number; z: number; r: number; until: number }[] = [];
  /** Items a script moved since the last step. */
  private touched: Uint16Array;
  private touchedCount = 0;
  private isTouched: Uint8Array;
  /** Where each awake item was when it last properly moved, and how many steps it has stayed there. */
  private anchor: Float32Array;
  private still: Uint8Array;
  private pos = { x: 0, y: 0, z: 0 };
  /** Where the player's body was last sent. */
  private pos0: { x: number; z: number };
  private rot = { x: 0, y: 0, z: 0, w: 1 };

  constructor(varieties: Uint8Array, start: Float32Array, options: {
    asleep: boolean; dormant: boolean; room?: Room;
    /** Items that start off out of physics: held, or on a shelf. */
    away?: (i: number) => boolean;
  }) {
    const room = (this.room = options.room ?? ROOM);
    this.player = { x: room.start.x, z: room.start.z };
    this.pos0 = { ...this.player };
    const count = varieties.length;
    this.count = count;
    this.varieties = varieties;
    this.isBox = varieties.map((v) => (VARIETIES[v].kind.shape.kind === 'box' ? 1 : 0));
    this.flat = varieties.map((v) => (room === STORE && VARIETIES[v].kind.shape.kind === 'sphere' ? 1 : 0));
    this.anyFlat = this.flat.includes(1);
    this.transforms = start.slice(0, count * STRIDE);
    this.moved = new Uint16Array(count);
    this.awakeList = new Uint16Array(count);
    this.spareList = new Uint16Array(count);
    this.isAwake = new Uint8Array(count);
    this.wasAwake = new Uint8Array(count);
    this.state = new Uint8Array(count);
    this.anchor = this.transforms.slice();
    this.still = new Uint8Array(count);
    this.touched = new Uint16Array(count);
    this.isTouched = new Uint8Array(count);
    this.bodies = new Array(count).fill(null);
    this.dormant = options.dormant;

    const world = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
    world.timestep = 1 / PHYSICS.hz;
    world.lengthUnit = PHYSICS.lengthUnit;
    world.numSolverIterations = PHYSICS.solverIterations;
    this.world = world;
    this.buildRoom();

    // The capsule's round end is sunk into the floor. Its straight side meets the candy, so items get
    // shoved along instead of being crushed underneath.
    const half = PLAYER.height / 2;
    this.playerBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.player.x, half, this.player.z),
    );
    world.createCollider(RAPIER.ColliderDesc.capsule(half, PLAYER.radius).setFriction(0.2), this.playerBody);

    for (let i = 0; i < count; i++) {
      if (options.away?.(i)) {
        this.state[i] = AWAY;
        continue;
      }
      const ring = this.dormant ? this.ringFor(i, OUT) : LIVE;
      if (ring !== OUT) this.enter(i, ring, options.asleep);
    }
    if (options.asleep) this.disturbed = 2;
  }

  free() {
    this.world.free();
  }

  private buildRoom() {
    const { halfX, halfZ, fixtures } = this.room;
    const fixed = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(PHYSICS.friction),
      );
    // Thick, and the walls much taller than they look, so nothing gets out.
    fixed(halfX + 2, 1, halfZ + 2, 0, -1, 0);
    fixed(1, 10, halfZ + 2, halfX + 1, 9, 0);
    fixed(1, 10, halfZ + 2, -halfX - 1, 9, 0);
    fixed(halfX + 2, 10, 1, 0, 9, halfZ + 1);
    fixed(halfX + 2, 10, 1, 0, 9, -halfZ - 1);
    for (const f of fixtures) fixed(f.halfX, f.height / 2, f.halfZ, f.x, f.height / 2, f.z);
  }

  private enter(i: number, ring: number, asleep: boolean) {
    const o = i * STRIDE;
    const t = this.transforms;
    const desc = (ring === LIVE ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed())
      .setTranslation(t[o], t[o + 1], t[o + 2])
      .setRotation({ x: t[o + 3], y: t[o + 4], z: t[o + 5], w: t[o + 6] })
      .setLinearDamping(PHYSICS.linearDamping)
      .setAngularDamping(this.isBox[i] ? PHYSICS.angularDamping : PHYSICS.sphereAngularDamping)
      .setSleeping(asleep);
    const body = this.world.createRigidBody(desc);
    this.world.createCollider(
      this.colliders[this.varieties[i]],
      body,
    );
    this.bodies[i] = body;
    this.state[i] = ring;
    this.itemOf.set(body.handle, i);
    this.stats.bodies++;
  }

  private leave(i: number) {
    const body = this.bodies[i]!;
    this.itemOf.delete(body.handle);
    this.world.removeRigidBody(body);
    this.bodies[i] = null;
    this.state[i] = OUT;
    this.stats.bodies--;
  }

  /** Which ring an item belongs in, given the one it is in now. */
  private ringFor(i: number, now: number): number {
    const o = i * STRIDE;
    const x = this.transforms[o];
    const z = this.transforms[o + 2];
    const d = Math.hypot(x - this.player.x, z - this.player.z);
    if (d < (this.flat[i] ? DORMANT.flat : DORMANT.live) + (now === LIVE ? DORMANT.hysteresis : 0)) return LIVE;
    let pinned = !this.flat[i] && d < DORMANT.pinned + (now !== OUT ? DORMANT.hysteresis : 0);
    for (const spot of this.spots) {
      const gap = Math.hypot(x - spot.x, z - spot.z) - spot.r;
      if (gap < 0) return LIVE;
      if (gap < SPOT_MARGIN) pinned = true;
    }
    return pinned ? PINNED : OUT;
  }

  /**
   * Moves items between rings.
   *
   * In and out of the pinned ring happens a few items at a time, every step, because making bodies is
   * slow. Nothing out there can be woken by it. Pinned to live and back is different: each change
   * disturbs the whole heap, so those happen all together, once in a while.
   */
  private sweep() {
    const every = DORMANT.sweepSteps;
    const batch = this.steps % every === 0;
    const share = this.steps % every;
    let changed = false;
    for (let i = batch ? 0 : share; i < this.count; i += batch ? 1 : every) {
      const now = this.state[i];
      if (now === AWAY) continue;
      const ring = this.dormant ? this.ringFor(i, now) : LIVE;
      if (ring === now) continue;
      const touchesLive = ring === LIVE || now === LIVE;
      if (touchesLive ? !batch : i % every !== share) continue;
      // Something still rolling about stays in until it stops.
      if (now === LIVE && this.isAwake[i]) continue;
      changed ||= touchesLive;
      if (now === OUT) this.enter(i, ring, true);
      else if (ring === OUT) this.leave(i);
      else {
        // Pinning or freeing. Far cheaper than a new body.
        const body = this.bodies[i]!;
        body.setBodyType(ring === LIVE ? RAPIER.RigidBodyType.Dynamic : RAPIER.RigidBodyType.Fixed, false);
        if (ring === LIVE) body.sleep();
        this.state[i] = ring;
      }
    }
    if (changed) this.disturbed = 2;
  }

  // What hands.ts needs to pick things up and move them about.

  /** True for an item lying in the store, rather than held or in the air. */
  lying(i: number) {
    return this.state[i] !== AWAY;
  }

  /** Takes an item out of physics so a script can move it. Follow it with stir() where it was. */
  take(i: number) {
    if (this.bodies[i]) this.leave(i);
    this.state[i] = AWAY;
  }

  /** Marks an item a script has just moved, by writing to `transforms`. */
  touch(i: number) {
    if (this.isTouched[i]) return;
    this.isTouched[i] = 1;
    this.touched[this.touchedCount++] = i;
  }

  /** Hands an item back to physics where it is. Awake, unless it has been put down exactly where it would come to rest. */
  giveBack(i: number, asleep = false) {
    this.enter(i, LIVE, asleep);
    if (asleep) this.disturbed = 2;
  }

  /**
   * Wakes everything within `r` of a place, because what it was resting on may have gone, and keeps the
   * place in physics for a while. Anything pinned or dormant there comes back first: a pinned item
   * would just hang in the air.
   */
  stir(x: number, z: number, r: number, seconds: number) {
    this.spots.push({ x, z, r, until: this.steps + seconds * PHYSICS.hz });
    const t = this.transforms;
    for (let i = 0; i < this.count; i++) {
      const now = this.state[i];
      if (now === AWAY) continue;
      const gap = Math.hypot(t[i * STRIDE] - x, t[i * STRIDE + 2] - z) - r;
      if (gap < 0) {
        if (now === OUT) this.enter(i, LIVE, false);
        else if (now === PINNED) {
          this.bodies[i]!.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
          this.state[i] = LIVE;
        } else this.bodies[i]!.wakeUp();
      } else if (gap < SPOT_MARGIN && now === OUT) this.enter(i, PINNED, true);
    }
  }

  private inSpot(i: number) {
    const o = i * STRIDE;
    return this.spots.some((s) => Math.hypot(this.transforms[o] - s.x, this.transforms[o + 2] - s.z) < s.r + TOUCHING);
  }

  private movePlayer() {
    const p = this.player;
    const dt = 1 / PHYSICS.hz;
    if (this.walking >= 0) {
      let left = WALK.speed * dt;
      while (left > 0 && this.walking < WALK.points.length) {
        const [tx, tz] = WALK.points[this.walking];
        const d = Math.hypot(tx - p.x, tz - p.z);
        if (d <= left) {
          p.x = tx;
          p.z = tz;
          left -= d;
          this.walking++;
        } else {
          p.x += ((tx - p.x) / d) * left;
          p.z += ((tz - p.z) / d) * left;
          left = 0;
        }
      }
    } else {
      p.x += this.wish.x * this.speed * dt;
      p.z += this.wish.z * this.speed * dt;
    }
    // A round player against upright boxes. Slides along whatever it runs into.
    for (const f of this.room.fixtures) {
      const nx = Math.min(f.x + f.halfX, Math.max(f.x - f.halfX, p.x));
      const nz = Math.min(f.z + f.halfZ, Math.max(f.z - f.halfZ, p.z));
      const d = Math.hypot(p.x - nx, p.z - nz);
      if (d >= PLAYER.radius || d === 0) continue;
      p.x = nx + ((p.x - nx) / d) * PLAYER.radius;
      p.z = nz + ((p.z - nz) / d) * PLAYER.radius;
    }
    const mx = this.room.halfX - PLAYER.radius - 0.05;
    const mz = this.room.halfZ - PLAYER.radius - 0.05;
    p.x = Math.min(mx, Math.max(-mx, p.x));
    p.z = Math.min(mz, Math.max(-mz, p.z));
    // A body that has been told to move is active, even if it goes nowhere, and that costs time.
    if (p.x === this.pos0.x && p.z === this.pos0.z) return;
    this.pos0.x = p.x;
    this.pos0.z = p.z;
    this.pos.x = p.x;
    this.pos.y = PLAYER.height / 2;
    this.pos.z = p.z;
    this.playerBody.setNextKinematicTranslation(this.pos);
  }

  startWalk() {
    this.walking = 0;
  }
  get walkDone() {
    return this.walking >= WALK.points.length;
  }

  step() {
    this.steps++;
    if (this.spots.length) this.spots = this.spots.filter((s) => s.until > this.steps);
    this.movePlayer();
    this.sweep();
    this.world.step();
    this.collect();
  }

  /** Reads back the awake items, plus the ones that stopped this step so their last place is not lost. */
  private collect() {
    const { transforms: t, isAwake, wasAwake, moved, pos, rot } = this;
    const before = this.awakeList;
    const beforeCount = this.awakeCount;
    const now = this.spareList;
    for (let k = 0; k < beforeCount; k++) isAwake[before[k]] = 0;
    let awake = 0;
    this.world.islands.forEachActiveRigidBodyHandle((handle) => {
      const i = this.itemOf.get(handle);
      if (i === undefined || this.state[i] !== LIVE) return;
      isAwake[i] = 1;
      now[awake++] = i;
    });
    for (let k = 0; k < beforeCount; k++) wasAwake[before[k]] = 1;
    if (this.disturbed) {
      this.disturbed--;
      awake = this.hush(now, awake);
    }
    for (let k = 0; k < awake; k++) {
      const i = now[k];
      if (wasAwake[i]) continue;
      // Woken just now. It has not been still for any time at all, whatever it was doing when it slept,
      // and it must not go back to sleep in mid-air.
      if (this.still[i] === PHYSICS.settle.steps) this.damp(i, this.bodies[i]!, false);
      this.still[i] = 0;
    }
    for (let k = 0; k < beforeCount; k++) wasAwake[before[k]] = 0;
    let n = 0;
    for (let k = 0; k < awake; k++) moved[n++] = now[k];
    for (let k = 0; k < beforeCount; k++) if (!isAwake[before[k]] && this.bodies[before[k]]) moved[n++] = before[k];
    this.awakeList = now;
    this.spareList = before;
    this.awakeCount = awake;
    for (let k = 0; k < n; k++) {
      const i = moved[k];
      const body = this.bodies[i]!;
      const o = i * STRIDE;
      body.translation(pos);
      body.rotation(rot);
      const lost = this.unstick(pos);
      t[o] = pos.x;
      t[o + 1] = pos.y;
      t[o + 2] = pos.z;
      t[o + 3] = rot.x;
      t[o + 4] = rot.y;
      t[o + 5] = rot.z;
      t[o + 6] = rot.w;
      if (lost) {
        // Its middle was inside something solid. Moving the body back is not enough: once Rapier has
        // lost a contact it stays lost, and the item falls again. A new body gets new contacts.
        this.leave(i);
        this.enter(i, LIVE, false);
        this.rescued++;
        continue;
      }
      if (isAwake[i]) this.settle(i, o, body);
    }
    // Scripts have already written where their items are.
    for (let k = 0; k < this.touchedCount; k++) {
      const i = this.touched[k];
      this.isTouched[i] = 0;
      if (this.state[i] === AWAY) moved[n++] = i;
    }
    this.touchedCount = 0;
    this.movedCount = n;
    this.stats.awake = awake;
    if (this.steps % PHYSICS.settle.every === 0) this.rest();
  }

  /** Moves a place out of the floor, the walls and the furniture. Returns whether it was in one of them. */
  private unstick(p: { x: number; y: number; z: number }): boolean {
    const { halfX, halfZ, fixtures } = this.room;
    let stuck = p.y < 0 || Math.abs(p.x) > halfX || Math.abs(p.z) > halfZ;
    const within = fixtures.find((f) => p.y < f.height && Math.abs(p.x - f.x) < f.halfX && Math.abs(p.z - f.z) < f.halfZ);
    if (within) {
      stuck = true;
      // Out of the nearest side that leads somewhere, and not into a wall or the back of another shelf.
      const { x, z, halfX: hx, halfZ: hz } = within;
      const ways = [[x - hx - 0.08, p.z], [x + hx + 0.08, p.z], [p.x, z - hz - 0.08], [p.x, z + hz + 0.08]]
        .filter(([wx, wz]) => Math.abs(wx) < halfX && Math.abs(wz) < halfZ && !insideAny(fixtures, wx, wz, 0))
        .sort((a, b) => Math.hypot(a[0] - p.x, a[1] - p.z) - Math.hypot(b[0] - p.x, b[1] - p.z));
      if (ways.length) [p.x, p.z] = ways[0];
    }
    if (!stuck) return false;
    p.x = Math.min(halfX - 0.05, Math.max(0.05 - halfX, p.x));
    p.y = Math.max(0.03, p.y);
    p.z = Math.min(halfZ - 0.05, Math.max(0.05 - halfZ, p.z));
    return true;
  }

  /** Splits a list of items into groups that could be touching: a flood fill over a grid of cells. */
  private groups(list: Uint16Array, count: number, visit: (group: number[]) => void) {
    const t = this.transforms;
    const cells = new Map<number, number[]>();
    for (let k = 0; k < count; k++) {
      const o = list[k] * STRIDE;
      const c = Math.floor(t[o] / TOUCHING) * 4096 + Math.floor(t[o + 2] / TOUCHING);
      const cell = cells.get(c);
      if (cell) cell.push(list[k]);
      else cells.set(c, [list[k]]);
    }
    if (this.anyFlat) return this.closeGroups(cells, list, count, visit);
    for (const start of cells.keys()) {
      const open = [start];
      const group: number[] = [];
      while (open.length) {
        const c = open.pop()!;
        const cell = cells.get(c);
        if (!cell) continue;
        cells.delete(c);
        for (const i of cell) group.push(i);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) open.push(c + dx * 4096 + dz);
      }
      if (group.length) visit(group);
    }
  }

  /** The same, where there are jawbreakers about. A whole spill of them would be one group by the cells alone. */
  private closeGroups(cells: Map<number, number[]>, list: Uint16Array, count: number, visit: (group: number[]) => void) {
    const { transforms: t, flat } = this;
    const seen = new Set<number>();
    for (let k = 0; k < count; k++) {
      if (seen.has(list[k])) continue;
      seen.add(list[k]);
      const group = [list[k]];
      for (const i of group) {
        const o = i * STRIDE;
        const c = Math.floor(t[o] / TOUCHING) * 4096 + Math.floor(t[o + 2] / TOUCHING);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          for (const j of cells.get(c + dx * 4096 + dz) ?? []) {
            if (seen.has(j)) continue;
            const near = flat[i] && flat[j] ? FLAT_TOUCHING : flat[i] || flat[j] ? FLAT_TO_BOX : Infinity;
            if (near < Infinity && Math.hypot(t[o] - t[j * STRIDE], t[o + 1] - t[j * STRIDE + 1], t[o + 2] - t[j * STRIDE + 2]) > near) continue;
            seen.add(j);
            group.push(j);
          }
        }
      }
      visit(group);
    }
  }

  private byPlayer(i: number) {
    const o = i * STRIDE;
    return Math.hypot(this.transforms[o] - this.player.x, this.transforms[o + 2] - this.player.z) < PLAYER.radius + TOUCHING;
  }

  /**
   * Rapier wakes everything touching a body that appears or vanishes, as if it had been hit. Left
   * alone, that makes dormant zones cost more than they save. This puts those items straight back to
   * sleep. Returns the new length of `now`.
   *
   * It judges whole touching groups, never single items. Sleeping part of a group while the rest is
   * awake breaks Rapier's contacts, and the group sinks through the floor. So one item that was
   * already moving, or that the player could be touching, or that was just stirred, keeps everything it touches awake.
   */
  private hush(now: Uint16Array, count: number): number {
    const { isAwake, wasAwake } = this;
    let keep = 0;
    this.groups(now, count, (group) => {
      if (group.some((i) => wasAwake[i] || this.byPlayer(i) || this.inSpot(i))) {
        for (const i of group) now[keep++] = i;
        return;
      }
      for (const i of group) {
        this.bodies[i]!.sleep();
        isAwake[i] = 0;
      }
    });
    return keep;
  }

  /**
   * Puts a touching group to sleep once everything in it is still. Rapier does this too, but only
   * after two seconds, and its idea of still is a velocity that the odd piece never gets below.
   */
  private rest() {
    this.groups(this.awakeList, this.awakeCount, (group) => {
      if (group.some((i) => this.still[i] < PHYSICS.settle.steps || this.byPlayer(i))) return;
      for (const i of group) this.bodies[i]!.sleep();
    });
  }

  private damp(i: number, body: RAPIER.RigidBody, stopped: boolean) {
    body.setLinearDamping(stopped ? PHYSICS.settle.damping : PHYSICS.linearDamping);
    body.setAngularDamping(
      stopped ? PHYSICS.settle.damping : this.isBox[i] ? PHYSICS.angularDamping : PHYSICS.sphereAngularDamping,
    );
  }

  /**
   * Counts how long an item has gone nowhere, and damps it heavily once that is long enough, which
   * stops pieces rattling in place inside a heap. Whole groups of still items then sleep, in rest().
   */
  private settle(i: number, o: number, body: RAPIER.RigidBody) {
    const { transforms: t, anchor: a, still } = this;
    const dx = t[o] - a[o];
    const dy = t[o + 1] - a[o + 1];
    const dz = t[o + 2] - a[o + 2];
    // Taffy and spheres can spin on the spot for ever, so only boxes have to stop turning.
    const turn = !this.isBox[i] ? 1 : Math.abs(t[o + 3] * a[o + 3] + t[o + 4] * a[o + 4] + t[o + 5] * a[o + 5] + t[o + 6] * a[o + 6]);
    if (dx * dx + dy * dy + dz * dz > SETTLE_DISTANCE_SQ || turn < SETTLE_DOT) {
      for (let k = 0; k < STRIDE; k++) a[o + k] = t[o + k];
      if (still[i] === PHYSICS.settle.steps) this.damp(i, body, false);
      still[i] = 0;
    } else if (still[i] < PHYSICS.settle.steps && ++still[i] === PHYSICS.settle.steps) this.damp(i, body, true);
  }
}
