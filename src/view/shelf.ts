// Draws the furniture, a shelf's labels and lights, and the piece on the end of the player's finger.
import {
  BoxGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, Quaternion, Shape, ShapeGeometry, Vector2, Vector3, type BufferGeometry, type Camera, type CanvasTexture, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHELF, SHELVES, type Room } from '../config.ts';
import { KINDS, stockOf, varietyName, type Kind } from '../sim/items.ts';
import { SLOTS, slotsOf, widthOf } from '../sim/shelf.ts';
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

type Slab = [w: number, h: number, d: number, x: number, y: number, z: number, colour: string];
/** Any number of plain boxes as one shape, so they cost one draw call between them. */
function slabs(list: Slab[]): BufferGeometry {
  const parts = list.map(([w, h, d, x, y, z, colour]) => {
    const box = new BoxGeometry(w, h, d).translate(x, y, z);
    const { r, g, b } = new Color(colour);
    box.setAttribute('color', new Float32BufferAttribute(Array.from({ length: box.attributes.position.count }, () => [r, g, b]).flat(), 3));
    return box;
  });
  return mergeGeometries(parts);
}

/** A painted board with a word on it. */
export function sign(text: string, colour: string, width: number, height: number): Mesh {
  const h = 128;
  const w = Math.round((h * width) / height);
  return new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({
    map: paint(w, h, (g) => {
      g.fillStyle = colour;
      g.fillRect(0, 0, w, h);
      g.fillStyle = CREAM;
      g.font = "700 104px 'Barlow Condensed', sans-serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text.toUpperCase(), w / 2, 70, w - 24);
    }),
  }));
}

/** The board over a rack: a picture of what goes there, and the word for it. */
function rackSign(kind: Kind, width: number): Mesh {
  const height = 0.46;
  const h = 256;
  const w = Math.round((h * width) / height);
  return new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({
    map: paint(w, h, (g) => {
      g.fillStyle = kind.colour;
      g.fillRect(0, 0, w, h);
      emblem(g, kind.id, w / 2, 88, 74, CREAM, kind.colour);
      g.fillStyle = CREAM;
      g.font = "700 76px 'Barlow Condensed', sans-serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(kind.name.toUpperCase(), w / 2, 212, w - 24);
    }),
  }));
}

/** Everything that stands on the floor: the shelves, the register, the inside walls and the counters. */
export function furniture({ fixtures, wallHeight }: Room): Mesh {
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
  all.push(slabs(fixtures.slice(SHELVES.length).flatMap((f, i): Slab[] => {
    const box = (grow: number, bottom: number, top: number, colour: string): Slab =>
      [(f.halfX + grow) * 2, top - bottom, (f.halfZ + grow) * 2, f.x, (top + bottom) / 2, f.z, colour];
    if (f.height === wallHeight) return [box(0, 0, wallHeight, MINT), box(0.015, 0, 0.18, '#7d4a3c'), box(0.015, wallHeight - 0.45, wallHeight, '#d8485f')];
    if (i) return [box(0, 0, f.height - 0.05, PALE), box(0.03, f.height - 0.05, f.height, WOOD)];
    return [
      box(0, 0, f.height - 0.05, '#c22f4b'), box(0.03, f.height - 0.05, f.height, CREAM),
      [0.42, 0.2, 0.34, f.x + 0.35, f.height + 0.1, f.z, '#4b6a74'],
      [0.36, 0.16, 0.05, f.x + 0.35, f.height + 0.28, f.z + 0.08, '#35505a'],
    ];
  })));
  return new Mesh(mergeGeometries(all), new MeshLambertMaterial({ vertexColors: true }));
}

/** Pixels of a label. All of a shelf's labels share one picture. */
const LABEL = { w: 256, h: 80 };

/** The parts of a shelf that change. The rack says what kind it takes. The slots start blank, and the first piece in one names it. */
export class ShelfView {
  /** In the shelf's own directions: x along it, z out of its front. */
  readonly group = new Group();
  private labels: CanvasTexture;
  private lights = new Map<number, Mesh<PlaneGeometry, MeshBasicMaterial>>();
  private kind: Kind;
  private hovered = -1;
  /** Slots glowing because the piece in hand goes there. */
  private wanted: number[] = [];
  private slots: number[];
  private columns: number;

  constructor(shelf: number) {
    const s = SHELVES[shelf];
    this.kind = KINDS.find((k) => k.id === s.kind)!;
    this.slots = slotsOf(shelf);
    this.columns = s.columns;
    this.group.position.set(s.x, 0, s.z);
    this.group.rotation.y = s.yaw;
    const title = rackSign(this.kind, widthOf(s));
    title.position.set(0, (SHELF.height + SHELF.boards[0] + 0.36) / 2, 0.004);
    this.group.add(title);

    this.labels = paint(LABEL.w * s.columns, LABEL.h * 2, () => {});
    const plates = this.slots.map((slot, i) => {
      const { x, board } = SLOTS[slot];
      const plate = new PlaneGeometry(SHELF.slotWidth - 0.02, 0.09).translate(x, board - 0.05, 0.004);
      const uv = plate.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, ((i % s.columns) + uv.getX(k)) / s.columns, (uv.getY(k) + (i < s.columns ? 1 : 0)) / 2);
      }
      return plate;
    });
    this.group.add(new Mesh(mergeGeometries(plates), new MeshBasicMaterial({ map: this.labels })));
    for (const slot of this.slots) {
      const { x, board } = SLOTS[slot];
      const light = new Mesh(
        new PlaneGeometry(SHELF.slotWidth - 0.01, 0.35),
        new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      light.position.set(x, board + 0.175, 0.006);
      light.visible = false;
      this.group.add(light);
      this.lights.set(slot, light);
      this.label(slot, -1, 0);
    }
  }

  /** Writes a slot's label. One that nobody has claimed only shows what kind of thing the rack takes. */
  label(slot: number, variety: number, count: number) {
    const i = this.slots.indexOf(slot);
    const g = (this.labels.image as HTMLCanvasElement).getContext('2d')!;
    const { w, h } = LABEL;
    g.save();
    g.translate((i % this.columns) * w, i < this.columns ? 0 : h);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    const stock = variety < 0 ? 1 : stockOf(variety);
    const full = count >= stock;
    g.fillStyle = full ? '#17685f' : variety < 0 ? '#e6d6c2' : CREAM;
    g.fillRect(0, 0, w, h);
    if (variety < 0) emblem(g, this.kind.id, w / 2, h / 2, 30, '#c3a98f', '#e6d6c2');
    else {
      const image = drawing(variety);
      const scale = Math.min(66 / image.width, 48 / image.height);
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
      g.fillRect(10, 65, (236 * count) / stock, 7);
    }
    g.restore();
    this.labels.needsUpdate = true;
  }

  /** Lights a slot up for a moment. */
  flash(slot: number, colour: string, strength: number) {
    const material = this.lights.get(slot)?.material;
    if (!material) return;
    material.color.set(colour);
    material.opacity = strength;
  }

  /** The slot under the player's finger, or -1. */
  hover(slot: number) {
    this.hovered = slot;
  }
  want(slots: number[]) {
    this.wanted = slots;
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
