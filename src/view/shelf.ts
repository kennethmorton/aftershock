// Draws the furniture, the shelf's labels and lights, and the bar on the end of the player's finger.
import {
  BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3,
  type BufferGeometry, type CanvasTexture, type Material,
} from 'three';
import { SHELF, type Room } from '../config.ts';
import { varietyName } from '../sim/items.ts';
import { FACING, PER_SLOT, SLOTS, slotX } from '../sim/shelf.ts';
import { paint } from './paint.ts';
import type { Vec } from './pick.ts';

const INK = '#3b1f2b';
const slab = (w: number, h: number, d: number, x: number, y: number, z: number, material: Material) => {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
};

export class ShelfView {
  readonly group = new Group();
  private labels: { material: MeshBasicMaterial; map: CanvasTexture }[] = [];
  private lights: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  private hovered = -1;

  constructor(room: Room) {
    const wood = new MeshLambertMaterial({ color: '#cfa98a' });
    const pale = new MeshLambertMaterial({ color: '#ead5bf' });
    const inside = new MeshBasicMaterial({ color: '#fff1d6' });
    const width = SLOTS * SHELF.slotWidth;
    const { x, front, depth, board, height } = SHELF;
    const middle = front - depth / 2;
    const top = board + 0.42;
    const add = (...meshes: Mesh[]) => this.group.add(...meshes);
    add(
      slab(width + 0.1, board, depth, x, board / 2, middle, wood),
      slab(width + 0.1, height - top, depth, x, (height + top) / 2, middle, wood),
      slab(0.05, top - board, depth, x - width / 2 - 0.025, (top + board) / 2, middle, wood),
      slab(0.05, top - board, depth, x + width / 2 + 0.025, (top + board) / 2, middle, wood),
      // Lit from within, so the empty slots are what the eye goes to.
      slab(width, top - board, 0.02, x, (top + board) / 2, front - depth + 0.02, inside),
      slab(width, 0.004, depth - 0.02, x, board + 0.001, middle, pale),
    );
    const sign = new Mesh(new PlaneGeometry(0.9, 0.3), new MeshBasicMaterial({
      map: paint(384, 128, (g) => {
        g.fillStyle = '#c22f4b';
        g.fillRect(0, 0, 384, 128);
        g.fillStyle = '#fff6ea';
        g.font = "700 104px 'Barlow Condensed', sans-serif";
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('BARS', 192, 70);
      }),
    }));
    sign.position.set(x, (height + top) / 2, front + 0.004);
    add(sign);
    for (let slot = 0; slot < SLOTS; slot++) {
      if (slot) add(slab(0.008, 0.31, depth - 0.02, slotX(slot) - SHELF.slotWidth / 2, board + 0.155, middle, pale));
      const map = paint(256, 80, () => {});
      const material = new MeshBasicMaterial({ map });
      const label = new Mesh(new PlaneGeometry(0.28, 0.0875), material);
      label.position.set(slotX(slot), board - 0.05, front + 0.004);
      add(label);
      this.labels.push({ material, map });
      this.label(slot, 0);
      const light = new Mesh(
        new PlaneGeometry(SHELF.slotWidth - 0.01, 0.42),
        new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      light.position.set(slotX(slot), board + 0.21, front + 0.006);
      light.visible = false;
      add(light);
      this.lights.push(light);
    }
    // Where to stand.
    const mat = new Mesh(new PlaneGeometry(width, SHELF.dockDistance), new MeshBasicMaterial({ color: '#c22f4b', transparent: true, opacity: 0.22 }));
    mat.rotation.x = -Math.PI / 2;
    mat.position.set(x, 0.006, front + SHELF.dockDistance / 2);
    add(mat);
    for (const f of room.fixtures.slice(1)) add(
      slab(f.halfX * 2, f.height - 0.05, f.halfZ * 2, f.x, (f.height - 0.05) / 2, f.z, pale),
      slab(f.halfX * 2 + 0.06, 0.05, f.halfZ * 2 + 0.06, f.x, f.height - 0.025, f.z, wood),
    );
  }

  label(slot: number, count: number) {
    const { map } = this.labels[slot];
    const canvas = map.image as HTMLCanvasElement;
    const g = canvas.getContext('2d')!;
    const full = count >= PER_SLOT;
    g.fillStyle = full ? '#17685f' : '#fff6ea';
    g.fillRect(0, 0, 256, 80);
    g.fillStyle = full ? '#fff6ea' : INK;
    g.textBaseline = 'middle';
    g.font = "700 46px 'Barlow Condensed', sans-serif";
    g.textAlign = 'left';
    g.fillText(varietyName(SHELF.varieties[slot]), 12, 32, 176);
    g.font = "500 36px 'Barlow Condensed', sans-serif";
    g.textAlign = 'right';
    g.fillText(full ? 'Full' : String(count), 244, 33);
    g.globalAlpha = 0.25;
    g.fillRect(12, 64, 232, 7);
    g.globalAlpha = 1;
    g.fillRect(12, 64, (232 * count) / PER_SLOT, 7);
    map.needsUpdate = true;
  }

  /** Lights a slot up for a moment. */
  flash(slot: number, colour: string, strength: number) {
    this.lights[slot].material.color.set(colour);
    this.lights[slot].material.opacity = strength;
  }

  /** The slot under the player's finger, or -1. */
  hover(slot: number) {
    this.hovered = slot;
  }

  update(dt: number) {
    this.lights.forEach((light, slot) => {
      const m = light.material;
      m.opacity *= Math.exp(-dt * 5);
      if (slot === this.hovered && m.opacity < 0.3) {
        m.color.set('#ffd34d');
        m.opacity = 0.3;
      }
      light.visible = m.opacity > 0.01;
    });
  }

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as MeshBasicMaterial).map?.dispose();
      (o.material as Material).dispose();
    });
  }
}

interface Ghost {
  mesh: Mesh;
  /** Where it is wanted: under the finger. */
  goal: Vector3;
  /** Set when it is flying by itself: the points it goes through, and how far along it is. */
  path: { points: Vector3[]; seconds: number; at: number; done: () => void } | null;
}
const UPRIGHT = new Quaternion(...FACING);
const LEAN = new Quaternion();
const FORWARD = new Vector3(0, 0, 1);

/** Held bars that can be seen: being dragged, or bouncing back from the wrong slot. */
export class Ghosts {
  readonly group = new Group();
  private ghosts = new Map<number, Ghost>();

  /** Shows an item at a place, or moves it there if it is already out. */
  hold(item: number, geometry: BufferGeometry, material: Material, at: Vec) {
    let ghost = this.ghosts.get(item);
    if (!ghost) {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(...at);
      mesh.quaternion.copy(UPRIGHT);
      this.group.add(mesh);
      this.ghosts.set(item, (ghost = { mesh, goal: new Vector3(), path: null }));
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
    for (const [item, { mesh, goal, path }] of [...this.ghosts]) {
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
      LEAN.setFromAxisAngle(FORWARD, lean).multiply(UPRIGHT);
      mesh.quaternion.slerp(LEAN, 1 - Math.exp(-dt * 14));
    }
  }
}
