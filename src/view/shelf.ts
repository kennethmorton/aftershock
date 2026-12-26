// Draws the furniture, a shelf's labels and lights, and the piece on the end of the player's finger.
import {
  CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, Quaternion, Shape, ShapeGeometry, Vector2, Vector3, type BufferGeometry, type Camera, type CanvasTexture, type Material, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHELF, SHELVES, type Room } from '../config.ts';
import { KINDS, slotful, varietyName } from '../sim/items.ts';
import { SLOTS, kindAt, slotsOf, widthOf } from '../sim/shelf.ts';
import type { Atlas, Picture } from './atlas.ts';
import { slabs, type Slab } from './solids.ts';
import { props, type Fixed } from './decor.ts';
import { emblem } from './emblem.ts';
import { paint } from './paint.ts';
import type { Vec } from './pick.ts';
import { drawing } from './wrappers.ts';

const INK = '#3b1f2b';
const CREAM = '#fff6ea';
const WOOD = '#cfa98a';
const PALE = '#ead5bf';
const LINING = '#fff1d6';
const MINT = '#bfdfd2';

/** The boards over the racks: a picture of what goes there, and the word for it. */
export function rackSigns(atlas: Atlas) {
  const height = 0.46;
  const h = 256;
  const made = new Map<string, Picture>();
  for (const s of SHELVES) {
    const width = widthOf(s);
    const kind = KINDS.find((k) => k.id === s.kind)!;
    const name = `${s.kind} ${s.columns}`;
    if (!made.has(name)) {
      const w = Math.round((h * width) / height);
      made.set(name, atlas.picture(w, h, (g) => {
        g.fillStyle = kind.colour;
        g.fillRect(0, 0, w, h);
        emblem(g, kind.id, w / 2, 88, 74, CREAM, kind.colour);
        g.fillStyle = CREAM;
        g.font = "700 76px 'Barlow Condensed', sans-serif";
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(kind.name.toUpperCase(), w / 2, 212, w - 24);
      }));
    }
    const [x, z] = [s.x + Math.sin(s.yaw) * 0.004, s.z + Math.cos(s.yaw) * 0.004];
    atlas.hang(made.get(name)!, x, (SHELF.height + SHELF.boards[0] + 0.36) / 2, z, s.yaw, width);
  }
}

/** Everything that stands on the floor: the shelves, the register, the inside walls and the counters. */
export function furniture(room: Room, fixed: Fixed): Mesh {
  const { fixtures, wallHeight } = room;
  const all: BufferGeometry[] = SHELVES.map((s) => {
    const { depth, height, boards: [top, bottom] } = SHELF;
    const width = widthOf(s);
    const middle = -depth / 2;
    const roof = top + 0.36;
    const list: Slab[] = [
      [width + 0.1, bottom, depth, 0, bottom / 2, middle, WOOD],
      [width, 0.03, depth, 0, top - 0.015, middle, WOOD],
      [width + 0.1, height - roof, depth, 0, (height + roof) / 2, middle, WOOD],
      [0.05, roof - bottom, depth, -width / 2 - 0.025, (roof + bottom) / 2, middle, WOOD],
      [0.05, roof - bottom, depth, width / 2 + 0.025, (roof + bottom) / 2, middle, WOOD],
      [width, 0.004, depth - 0.02, 0, bottom + 0.001, middle, PALE],
      [width, 0.004, depth - 0.02, 0, top + 0.001, middle, PALE],
      [width, roof - bottom, 0.02, 0, (roof + bottom) / 2, -depth + 0.01, LINING],
    ];
    for (let column = 1; column < s.columns; column++) {
      for (const board of [top, bottom]) list.push([0.006, 0.3, depth - 0.03, -width / 2 + column * SHELF.slotWidth, board + 0.15, middle, PALE]);
    }
    return slabs(list).rotateY(s.yaw).translate(s.x, 0, s.z);
  });
  all.push(slabs(fixtures.slice(SHELVES.length).flatMap((f): Slab[] => {
    const box = (grow: number, bottom: number, top: number, colour: string): Slab =>
      [(f.halfX + grow) * 2, top - bottom, (f.halfZ + grow) * 2, f.x, (top + bottom) / 2, f.z, colour];
    switch (f.look) {
      case 'wall': return fixed.has('paint')
        ? [box(0, 0, wallHeight, MINT), box(0.015, 0, 0.18, '#7d4a3c'), box(0.015, wallHeight - 0.45, wallHeight, '#d8485f')]
        : [box(0, 0, wallHeight, '#a8a296'), box(0.015, 0, 0.18, '#6b5a52'), box(0.015, wallHeight - 0.45, wallHeight, '#927572')];
      case 'counter': return [box(0, 0, f.height - 0.05, PALE), box(0.004, 0.12, 0.2, '#d8485f'), box(0.03, f.height - 0.05, f.height, WOOD)];
      case 'filler': return [box(0, 0, f.height, WOOD)];
      case 'register': return [
        box(0, 0, f.height - 0.05, '#c22f4b'), box(0.03, f.height - 0.05, f.height, CREAM),
        [0.42, 0.2, 0.34, f.x + 0.35, f.height + 0.1, f.z, '#4b6a74'],
        [0.36, 0.16, 0.05, f.x + 0.35, f.height + 0.28, f.z + 0.08, '#35505a'],
      ];
      default: return [];
    }
  })), ...props(room, fixed));
  return new Mesh(mergeGeometries(all), new MeshLambertMaterial({ vertexColors: true }));
}

/** A slot's label, in pixels. There are so many of them that they are small, except at the rack being sorted on to. */
const LABEL = { w: 192, h: 60, across: 10 };
const CLOSE = 3;
const PLATE = { w: SHELF.slotWidth - 0.02, h: 0.09 };

/** Paints a label, 256 by 80. One that nobody has claimed only shows what kind of thing the rack takes. */
function label(g: CanvasRenderingContext2D, slot: number, variety: number, count: number) {
  const [w, h] = [256, 80];
  const kind = kindAt(slot);
  const most = slotful(kind);
  const full = count >= most;
  g.fillStyle = full ? '#17685f' : variety < 0 ? '#e6d6c2' : CREAM;
  g.fillRect(0, 0, w, h);
  if (variety < 0) return emblem(g, kind, w / 2, h / 2, 30, '#c3a98f', '#e6d6c2');
  const image = drawing(variety);
  const scale = Math.min(66 / image.width, 48 / image.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 41 - (image.width * scale) / 2, 33 - (image.height * scale) / 2, image.width * scale, image.height * scale);
  g.fillStyle = full ? CREAM : INK;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.font = "700 40px 'Barlow Condensed', sans-serif";
  g.fillText(varietyName(variety), 82, 34, 122);
  g.font = "500 32px 'Barlow Condensed', sans-serif";
  g.textAlign = 'right';
  g.fillText(full ? 'Full' : String(count), 248, 35, 40);
  g.globalAlpha = 0.25;
  g.fillRect(10, 65, 236, 7);
  g.globalAlpha = 1;
  g.fillRect(10, 65, (236 * count) / most, 7);
}

/** The parts of the racks that change: the labels, and the lights in the slots. Slots start blank, and the first piece in one names it. */
export class Racks {
  readonly group = new Group();
  private said = SLOTS.map(() => ({ variety: -1, count: 0 }));
  /** All the labels in the store on one texture. Only the part with a changed one on it is sent again. */
  private all: CanvasTexture;
  private patch = paint(LABEL.w, LABEL.h, () => {});
  /** The labels of the rack that the player is at, painted properly. */
  private close: { shelf: number; mesh: Mesh<BufferGeometry, MeshBasicMaterial>; labels: CanvasTexture } | null = null;
  private lights = new Map<number, Mesh<PlaneGeometry, MeshBasicMaterial>>();
  private hovered = -1;
  /** Slots glowing because the piece in hand goes there. */
  private wanted: number[] = [];
  private renderer: WebGLRenderer;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    const { w, h, across } = LABEL;
    const rows = Math.ceil(SLOTS.length / across);
    this.all = paint(w * across, h * rows, (g) => SLOTS.forEach((_, slot) => this.paint(g, slot, (slot % across) * w, Math.floor(slot / across) * h, w / 256)));
    this.group.add(new Mesh(
      mergeGeometries(SLOTS.map((_, slot) => plate(slot, slot % across, across, Math.floor(slot / across), rows, 0.004))),
      new MeshBasicMaterial({ map: this.all }),
    ));
  }

  private paint(g: CanvasRenderingContext2D, slot: number, x: number, y: number, scale: number) {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    g.beginPath();
    g.rect(0, 0, 256, 80);
    g.clip();
    label(g, slot, this.said[slot].variety, this.said[slot].count);
    g.restore();
  }

  /** Writes a slot's label. */
  label(slot: number, variety: number, count: number) {
    const said = this.said[slot];
    if (said.variety === variety && said.count === count) return;
    this.said[slot] = { variety, count };
    const { w, h, across } = LABEL;
    const [x, y] = [(slot % across) * w, Math.floor(slot / across) * h];
    const canvas = this.all.image as HTMLCanvasElement;
    this.paint(canvas.getContext('2d')!, slot, x, y, w / 256);
    if (this.renderer.properties.has(this.all)) {
      this.paint((this.patch.image as HTMLCanvasElement).getContext('2d')!, slot, 0, 0, w / 256);
      this.patch.needsUpdate = true;
      this.renderer.copyTextureToTexture(this.patch, this.all, null, new Vector2(x, canvas.height - y - h));
    }
    if (this.close?.shelf === SLOTS[slot].shelf) this.closeUp(slot);
  }

  /** Swaps in proper labels for the rack that the player is at, or nowhere. */
  detail(shelf: number | null) {
    if ((this.close?.shelf ?? null) === shelf) return;
    if (this.close) {
      this.group.remove(this.close.mesh);
      this.close.mesh.geometry.dispose();
      this.close.mesh.material.dispose();
      this.close.labels.dispose();
      this.close = null;
    }
    if (shelf === null) return;
    const slots = slotsOf(shelf);
    const { columns } = SHELVES[shelf];
    const labels = paint(256 * CLOSE * columns, 80 * CLOSE * 2, () => {});
    const mesh = new Mesh(
      mergeGeometries(slots.map((slot, i) => plate(slot, i % columns, columns, Math.floor(i / columns), 2, 0.006))),
      new MeshBasicMaterial({ map: labels }),
    );
    this.close = { shelf, mesh, labels };
    slots.forEach((slot) => this.closeUp(slot));
    this.group.add(mesh);
  }
  private closeUp(slot: number) {
    const { shelf, labels } = this.close!;
    const { columns } = SHELVES[shelf];
    const i = slotsOf(shelf).indexOf(slot);
    this.paint((labels.image as HTMLCanvasElement).getContext('2d')!, slot, (i % columns) * 256 * CLOSE, Math.floor(i / columns) * 80 * CLOSE, CLOSE);
    labels.needsUpdate = true;
  }

  private light(slot: number) {
    let light = this.lights.get(slot);
    if (!light) {
      const { shelf, x, board } = SLOTS[slot];
      const s = SHELVES[shelf];
      const geometry = new PlaneGeometry(SHELF.slotWidth - 0.01, 0.35).translate(x, board + 0.175, 0.006).rotateY(s.yaw).translate(s.x, 0, s.z);
      light = new Mesh(geometry, new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      this.group.add(light);
      this.lights.set(slot, light);
    }
    return light.material;
  }
  /** Lights a slot up for a moment. */
  flash(slot: number, colour: string, strength: number) {
    const material = this.light(slot);
    material.color.set(colour);
    material.opacity = strength;
  }
  /** The slot under the player's finger, or -1. */
  hover(slot: number) {
    this.hovered = slot;
    if (slot >= 0) this.light(slot);
  }
  want(slots: number[]) {
    this.wanted = slots;
    for (const slot of slots) this.light(slot);
  }

  update(dt: number, now: number) {
    for (const [slot, light] of this.lights) {
      const m = light.material;
      m.opacity *= Math.exp(-dt * 5);
      const least = slot === this.hovered ? 0.3 : this.wanted.includes(slot) ? 0.32 + 0.16 * Math.sin(now / 160) : 0;
      if (m.opacity < least) {
        m.color.set(slot === this.hovered ? '#ffd34d' : '#ffb01f');
        m.opacity = least;
      }
      light.visible = m.opacity > 0.01;
    }
  }
}

/** The shape of a slot's label where it goes in the store, showing one cell of a grid of them. */
function plate(slot: number, column: number, columns: number, row: number, rows: number, out: number) {
  const { shelf, x, board } = SLOTS[slot];
  const s = SHELVES[shelf];
  const shape = new PlaneGeometry(PLATE.w, PLATE.h).translate(x, board - 0.05, out).rotateY(s.yaw).translate(s.x, 0, s.z);
  const { uv } = shape.attributes;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (column + uv.getX(k)) / columns, 1 - (row + 1 - uv.getY(k)) / rows);
  return shape;
}

/** Homing sense: a pillar of light on each shelf that something is for, and an arrow towards the nearest. */
export class Compass {
  readonly group = new Group();
  private pillars: Mesh[] = [];
  private light = new MeshBasicMaterial({ color: '#ffb01f', transparent: true, opacity: 0.4, depthTest: false, depthWrite: false });
  private arrow: Mesh;
  private aim: Vector3 | null = null;

  constructor() {
    const shape = new Shape([[0, 1], [0.7, 0.1], [0.25, 0.1], [0.25, -0.8], [-0.25, -0.8], [-0.25, 0.1], [-0.7, 0.1]].map(([x, y]) => new Vector2(x, y)));
    this.arrow = new Mesh(new ShapeGeometry(shape), new MeshBasicMaterial({ color: '#ffb01f', side: DoubleSide, depthTest: false, depthWrite: false, transparent: true }));
    this.arrow.scale.setScalar(0.085);
    this.arrow.renderOrder = 21;
    this.group.add(this.arrow);
    this.point([], null);
  }

  /** `towards` is the shelf the arrow is for, or null for no arrow. */
  point(shelves: number[], towards: number | null) {
    this.group.remove(...this.pillars);
    this.pillars = shelves.map((shelf) => {
      const { x, z } = SHELVES[shelf];
      const pillar = new Mesh(PILLAR, this.light);
      pillar.position.set(x, 1.5, z);
      pillar.renderOrder = 20;
      this.group.add(pillar);
      return pillar;
    });
    this.aim = towards === null ? null : new Vector3(SHELVES[towards].x, 0, SHELVES[towards].z);
    this.arrow.visible = !!this.aim;
  }

  update(camera: Camera, now: number, shown: boolean) {
    this.group.visible = shown;
    if (!shown) return;
    this.light.opacity = 0.34 + 0.1 * Math.sin(now / 260);
    if (!this.aim) return;
    // Floats ahead of the player, lying flat and tipped up a little so that it can be read.
    this.arrow.position.set(0, -0.3, -1).applyMatrix4(camera.matrixWorld);
    const facing = Math.atan2(camera.position.x - this.aim.x, camera.position.z - this.aim.z);
    this.arrow.quaternion.setFromAxisAngle(RIGHT, -1).premultiply(TURN.setFromAxisAngle(UP, facing - camera.rotation.y))
      .premultiply(TILTED.setFromAxisAngle(RIGHT, 0.5)).premultiply(TURN.setFromAxisAngle(UP, camera.rotation.y));
  }
}
const PILLAR = new CylinderGeometry(0.12, 0.12, 3, 12, 1, true);
const RIGHT = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const TURN = new Quaternion();
const TILTED = new Quaternion();

/** Frees everything under a group that this file or the room made. */
export function dispose(group: Group) {
  group.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    (o.material as MeshBasicMaterial).map?.dispose();
    (o.material as Material).dispose();
  });
}

interface Ghost {
  mesh: Mesh;
  upright: Quaternion;
  /** Where it is wanted: under the finger. */
  goal: Vector3;
  /** Set when it is flying by itself: the points it goes through, and how far along it is. */
  path: { points: Vector3[]; seconds: number; at: number; done: () => void } | null;
}
const LEAN = new Quaternion();
const FORWARD = new Vector3(0, 0, 1);

/**
 * Held pieces that can be seen: being dragged, or bouncing back from the wrong slot. They live in the
 * directions of whichever shelf the player is at, so `group` has to be put there first.
 */
export class Ghosts {
  readonly group = new Group();
  private ghosts = new Map<number, Ghost>();

  /** Shows an item at a place, or moves it there if it is already out. */
  hold(item: number, geometry: BufferGeometry, material: Material, upright: [number, number, number, number], at: Vec) {
    let ghost = this.ghosts.get(item);
    if (!ghost) {
      const mesh = new Mesh(geometry, material);
      ghost = { mesh, goal: new Vector3(), path: null, upright: new Quaternion(...upright) };
      mesh.position.set(...at);
      mesh.quaternion.copy(ghost.upright);
      this.group.add(mesh);
      this.ghosts.set(item, ghost);
    }
    ghost.goal.set(...at);
  }

  where(item: number): Vec | null {
    const p = this.ghosts.get(item)?.mesh.position;
    return p ? [p.x, p.y, p.z] : null;
  }

  /** Sends one through some places and then takes it away. */
  fly(item: number, points: Vec[], seconds: number, done: () => void) {
    const ghost = this.ghosts.get(item);
    if (!ghost) return done();
    ghost.path = { points: [ghost.mesh.position.clone(), ...points.map((p) => new Vector3(...p))], seconds, at: 0, done };
  }

  remove(item: number) {
    const ghost = this.ghosts.get(item);
    if (ghost) this.group.remove(ghost.mesh);
    this.ghosts.delete(item);
  }

  clear() {
    for (const item of [...this.ghosts.keys()]) this.remove(item);
  }

  update(dt: number) {
    for (const [item, { mesh, goal, path, upright }] of [...this.ghosts]) {
      const x = mesh.position.x;
      if (path) {
        path.at = Math.min(1, path.at + dt / path.seconds);
        const legs = path.points.length - 1;
        const leg = Math.min(legs - 1, Math.floor(path.at * legs));
        const u = path.at * legs - leg;
        mesh.position.lerpVectors(path.points[leg], path.points[leg + 1], u * u * (3 - 2 * u));
        if (path.at === 1) {
          this.remove(item);
          path.done();
          continue;
        }
      } else mesh.position.lerp(goal, 1 - Math.exp(-dt * 32));
      // Swings a little behind the finger, so it feels like it weighs something.
      const lean = Math.max(-0.5, Math.min(0.5, dt > 0 ? ((x - mesh.position.x) / dt) * 0.22 : 0));
      LEAN.setFromAxisAngle(FORWARD, lean).multiply(upright);
      mesh.quaternion.slerp(LEAN, 1 - Math.exp(-dt * 14));
    }
  }
}
