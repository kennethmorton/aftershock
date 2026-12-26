// The physics. No DOM and no worker in here, so scripts and tests run the same code the phone does.
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { DORMANT, PHYSICS, PLAYER, ROOM, WALK } from '../config.ts';
import { VARIETIES, type Shape } from './items.ts';
import { STRIDE } from './stock.ts';

let ready: Promise<void> | null = null;
export const initPhysics = () => (ready ??= RAPIER.init());

/** Where an item stands with physics. The other states in the design doc arrive with the gameplay. */
const OUT = 0; // dormant: no body, just a saved position
const PINNED = 1; // a fixed body, holding up its neighbours
const LIVE = 2; // a dynamic body, asleep or awake

/** Items in neighbouring cells of this size (m) count as touching. As long as the longest item. */
const TOUCHING = 0.14;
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
  readonly player = { x: PLAYER.start.x, z: PLAYER.start.z };
  /** Direction the player wants to go, in world space, length 0 to 1. */
  readonly wish = { x: 0, z: 0 };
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
  /** Where each awake item was when it last properly moved, and how many steps it has stayed there. */
  private anchor: Float32Array;
  private still: Uint8Array;
  private pos = { x: 0, y: 0, z: 0 };
  /** Where the player's body was last sent. */
  private pos0 = { x: PLAYER.start.x, z: PLAYER.start.z };
  private rot = { x: 0, y: 0, z: 0, w: 1 };

  constructor(varieties: Uint8Array, start: Float32Array, options: { asleep: boolean; dormant: boolean }) {
    const count = varieties.length;
    this.count = count;
    this.varieties = varieties;
    this.isBox = varieties.map((v) => (VARIETIES[v].kind.shape.kind === 'box' ? 1 : 0));
    this.transforms = start.slice(0, count * STRIDE);
    this.moved = new Uint16Array(count);
    this.awakeList = new Uint16Array(count);
    this.spareList = new Uint16Array(count);
    this.isAwake = new Uint8Array(count);
    this.wasAwake = new Uint8Array(count);
    this.state = new Uint8Array(count);
    this.anchor = this.transforms.slice();
    this.still = new Uint8Array(count);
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
      const ring = this.dormant ? this.ringFor(i, OUT) : LIVE;
      if (ring !== OUT) this.enter(i, ring, options.asleep);
    }
    if (options.asleep) this.disturbed = 2;
  }

  free() {
    this.world.free();
  }

  private buildRoom() {
    const { halfX, halfZ } = ROOM;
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
    const d = Math.hypot(this.transforms[o] - this.player.x, this.transforms[o + 2] - this.player.z);
    if (d < DORMANT.live + (now === LIVE ? DORMANT.hysteresis : 0)) return LIVE;
    if (d < DORMANT.pinned + (now !== OUT ? DORMANT.hysteresis : 0)) return PINNED;
    return OUT;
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
      p.x += this.wish.x * PLAYER.speed * dt;
      p.z += this.wish.z * PLAYER.speed * dt;
    }
    // An empty rectangular room needs no more collision than this. Shelves will.
    const mx = ROOM.halfX - PLAYER.radius - 0.05;
    const mz = ROOM.halfZ - PLAYER.radius - 0.05;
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
    this.movePlayer();
    this.sweep();
    this.world.step();
    this.collect();
  }

  /** Reads back the awake items, plus the ones that stopped this step so their last place is not lost. */
  private collect() {
    const { transforms: t, isAwake, moved, pos, rot } = this;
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
    if (this.disturbed) {
      this.disturbed--;
      awake = this.hush(now, awake, before, beforeCount);
    }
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
      const lost = pos.y < 0 || Math.abs(pos.x) > ROOM.halfX || Math.abs(pos.z) > ROOM.halfZ;
      t[o] = lost ? Math.min(ROOM.halfX - 0.05, Math.max(0.05 - ROOM.halfX, pos.x)) : pos.x;
      t[o + 1] = lost ? Math.max(0.03, pos.y) : pos.y;
      t[o + 2] = lost ? Math.min(ROOM.halfZ - 0.05, Math.max(0.05 - ROOM.halfZ, pos.z)) : pos.z;
      t[o + 3] = rot.x;
      t[o + 4] = rot.y;
      t[o + 5] = rot.z;
      t[o + 6] = rot.w;
      if (lost) {
        // Its middle is inside the floor or a wall. Moving the body back is not enough: once Rapier has
        // lost a contact it stays lost, and the item falls again. A new body gets new contacts.
        this.leave(i);
        this.enter(i, LIVE, false);
        this.rescued++;
        continue;
      }
      if (isAwake[i]) this.settle(i, o, body);
    }
    this.movedCount = n;
    this.stats.awake = awake;
    if (this.steps % PHYSICS.settle.every === 0) this.rest();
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
   * already moving, or that the player could be touching, keeps everything it touches awake.
   */
  private hush(now: Uint16Array, count: number, before: Uint16Array, beforeCount: number): number {
    const { isAwake, wasAwake } = this;
    for (let k = 0; k < beforeCount; k++) wasAwake[before[k]] = 1;
    let keep = 0;
    this.groups(now, count, (group) => {
      if (group.some((i) => wasAwake[i] || this.byPlayer(i))) {
        for (const i of group) now[keep++] = i;
        return;
      }
      for (const i of group) {
        this.bodies[i]!.sleep();
        isAwake[i] = 0;
      }
    });
    for (let k = 0; k < beforeCount; k++) wasAwake[before[k]] = 0;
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
