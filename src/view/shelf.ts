// Draws the furniture, a shelf's labels and lights, and the piece on the end of the player's finger.
import {
  BoxGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry,
  Quaternion, Vector3, type BufferGeometry, type CanvasTexture, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SECTIONS, SHELF, type Fixture, type Section } from '../config.ts';
import { stockOf, varietyName } from '../sim/items.ts';
import { slotPlace, slotWidth, slotsOf } from '../sim/shelf.ts';
import { paint } from './paint.ts';
import type { Vec } from './pick.ts';
import { drawing } from './wrappers.ts';

const INK = '#3b1f2b';
const CREAM = '#fff6ea';
const WOOD = '#cfa98a';
const PALE = '#ead5bf';

type Slab = [w: number, h: number, d: number, x: number, y: number, z: number, colour: string];
/** Any number of plain boxes as one mesh, so they cost one draw call between them. */
function slabs(list: Slab[]): Mesh {
  const parts = list.map(([w, h, d, x, y, z, colour]) => {
    const box = new BoxGeometry(w, h, d).translate(x, y, z);
    const { r, g, b } = new Color(colour);
    box.setAttribute('color', new Float32BufferAttribute(Array.from({ length: box.attributes.position.count }, () => [r, g, b]).flat(), 3));
    return box;
  });
  return new Mesh(mergeGeometries(parts), new MeshLambertMaterial({ vertexColors: true }));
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

/** Everything that is not a shelf: low counters, and the register, which comes first. */
export function counters(fixtures: Fixture[]): Mesh {
  return slabs(fixtures.flatMap((f, i): Slab[] => [
    [f.halfX * 2, f.height - 0.05, f.halfZ * 2, f.x, (f.height - 0.05) / 2, f.z, i ? PALE : '#c22f4b'],
    [f.halfX * 2 + 0.06, 0.05, f.halfZ * 2 + 0.06, f.x, f.height - 0.025, f.z, i ? WOOD : CREAM],
    ...(i ? [] : [
      [0.42, 0.2, 0.34, f.x + 0.35, f.height + 0.1, f.z, '#4b6a74'],
      [0.36, 0.16, 0.05, f.x + 0.35, f.height + 0.28, f.z + 0.08, '#35505a'],
    ] as Slab[]),
  ]));
}

/** Pixels of a label. All of a shelf's labels share one picture. */
const LABEL = { w: 256, h: 80 };

export class ShelfView {
  /** In the shelf's own directions: x along it, z out of its front. */
  readonly group = new Group();
  private labels: CanvasTexture;
  private lights = new Map<number, Mesh<PlaneGeometry, MeshBasicMaterial>>();
  private back: MeshBasicMaterial;
  private mat: MeshBasicMaterial;
  private hovered = -1;
  private section: Section;

  constructor(section: number) {
    const s = (this.section = SECTIONS[section]);
    this.group.position.set(s.x, 0, s.z);
    this.group.rotation.y = s.yaw;
    const { width, depth, height, boards: [top, bottom] } = SHELF;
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
    ];
    for (let column = 1; column < s.columns; column++) {
      const x = -width / 2 + column * slotWidth(s);
      for (const board of [top, bottom]) list.push([0.006, 0.3, depth - 0.03, x, board + 0.15, middle, PALE]);
    }
    this.back = new MeshBasicMaterial();
    const back = new Mesh(new PlaneGeometry(width, roof - bottom), this.back);
    back.position.set(0, (roof + bottom) / 2, -depth + 0.02);
    const title = sign(s.name, s.colour, 1.1, 0.34);
    title.position.set(0, (height + roof) / 2, 0.004);
    this.mat = new MeshBasicMaterial({ color: s.colour, transparent: true, depthWrite: false });
    const mat = new Mesh(new PlaneGeometry(width, SHELF.dockDistance), this.mat);
    mat.rotation.x = -Math.PI / 2;
    mat.position.set(0, 0.006, SHELF.dockDistance / 2);
    this.group.add(slabs(list), back, title, mat);

    this.labels = paint(LABEL.w * s.columns, LABEL.h * 2, () => {});
    const slots = slotsOf(section);
    const wide = Math.min(0.32, slotWidth(s) - 0.02);
    const plates = slots.map((v, i) => {
      const { x, board } = slotPlace(v);
      const plate = new PlaneGeometry(wide, 0.09).translate(x, board - 0.05, 0.004);
      const uv = plate.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, ((i % s.columns) + uv.getX(k)) / s.columns, (uv.getY(k) + (i < s.columns ? 1 : 0)) / 2);
      }
      return plate;
    });
    this.group.add(new Mesh(mergeGeometries(plates), new MeshBasicMaterial({ map: this.labels })));
    for (const v of slots) {
      const { x, board } = slotPlace(v);
      const light = new Mesh(
        new PlaneGeometry(slotWidth(s) - 0.01, 0.35),
        new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      light.position.set(x, board + 0.175, 0.006);
      light.visible = false;
      this.group.add(light);
      this.lights.set(v, light);
      this.label(v, 0);
    }
    this.lit(false);
  }

  /** The section being worked on has its lights on. */
  lit(on: boolean) {
    this.back.color.set(on ? '#fff1d6' : '#b99f92');
    this.mat.opacity = on ? 0.34 : 0.1;
  }

  label(variety: number, count: number) {
    const i = slotsOf(SECTIONS.indexOf(this.section)).indexOf(variety);
    const g = (this.labels.image as HTMLCanvasElement).getContext('2d')!;
    const stock = stockOf(variety);
    const full = count >= stock;
    const { w, h } = LABEL;
    g.save();
    g.translate((i % this.section.columns) * w, i < this.section.columns ? 0 : h);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = full ? '#17685f' : CREAM;
    g.fillRect(0, 0, w, h);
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
    g.restore();
    this.labels.needsUpdate = true;
  }

  /** Lights a slot up for a moment. */
  flash(variety: number, colour: string, strength: number) {
    const material = this.lights.get(variety)?.material;
    if (!material) return;
    material.color.set(colour);
    material.opacity = strength;
  }

  /** The slot under the player's finger, or -1. */
  hover(variety: number) {
    this.hovered = variety;
  }

  update(dt: number) {
    for (const [variety, light] of this.lights) {
      const m = light.material;
      m.opacity *= Math.exp(-dt * 5);
      if (variety === this.hovered && m.opacity < 0.3) {
        m.color.set('#ffd34d');
        m.opacity = 0.3;
      }
      light.visible = m.opacity > 0.01;
    }
  }
}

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
