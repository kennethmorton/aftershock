// A handful of paper for a slot, a jar or a rack that has been finished.
import { Color, DoubleSide, InstancedMesh, MeshBasicMaterial, Object3D, PlaneGeometry } from 'three';
import type { Vec } from './pick.ts';

const MOST = 90;
const SECONDS = 1.3;
const COLOURS = ['#d8485f', '#ffd34d', '#2fb8a0', '#2f74d6', '#ff8a2a', '#8d4cc4', '#fff6ea'].map((c) => new Color(c));
const calm = matchMedia('(prefers-reduced-motion: reduce)');

interface Bit {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  turn: number;
  spin: number;
}

export class Confetti {
  readonly mesh = new InstancedMesh(new PlaneGeometry(0.017, 0.011), new MeshBasicMaterial({ side: DoubleSide }), MOST);
  private bits: Bit[] = [];
  private age = Infinity;
  private put = new Object3D();

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < MOST; i++) this.mesh.setColorAt(i, COLOURS[i % COLOURS.length]);
  }

  /** Throws some up from a place, towards wherever `out` points, over this much width. */
  throw([x, y, z]: Vec, [outX, outZ]: [number, number], wide: number, many: number) {
    if (calm.matches) return;
    const some = () => Math.random() - 0.5;
    this.bits = Array.from({ length: Math.min(MOST, many) }, () => {
      const along = some() * wide;
      return {
        // Along the front of whatever it is, which is across the way it faces.
        x: x + along * outZ, y: y + some() * 0.05, z: z - along * outX,
        dx: outX * (0.25 + Math.random() * 0.5) + some() * 0.5, dy: 0.25 + Math.random() * 0.6, dz: outZ * (0.25 + Math.random() * 0.5) + some() * 0.5,
        turn: Math.random() * 6, spin: 5 + Math.random() * 9,
      };
    });
    this.age = 0;
    this.mesh.count = this.bits.length;
    this.mesh.visible = true;
  }

  update(dt: number) {
    if (!this.mesh.visible) return;
    this.age += dt;
    if (this.age > SECONDS) {
      this.mesh.visible = false;
      return;
    }
    const slow = Math.exp(-2.4 * dt);
    const size = Math.min(1, (SECONDS - this.age) * 4);
    this.bits.forEach((b, i) => {
      // Paper falls slowly.
      b.dy -= 2.6 * dt;
      b.dx *= slow;
      b.dy *= slow;
      b.dz *= slow;
      b.x += b.dx * dt;
      b.y += b.dy * dt;
      b.z += b.dz * dt;
      b.turn += b.spin * dt;
      this.put.position.set(b.x, b.y, b.z);
      this.put.rotation.set(b.turn, b.turn * 0.7, i);
      this.put.scale.setScalar(size);
      this.put.updateMatrix();
      this.mesh.setMatrixAt(i, this.put.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
