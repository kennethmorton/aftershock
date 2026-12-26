// Many pictures on one texture, stuck up around the store as one shape, so they cost one draw call between them.
import { Mesh, MeshBasicMaterial, PlaneGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from './paint.ts';

type Brush = CanvasRenderingContext2D;
export interface Picture {
  w: number;
  h: number;
  draw: (g: Brush) => void;
  x: number;
  y: number;
}

const WIDTH = 2048;
/** Clear space round each picture, so that they do not leak into each other from far away. */
const GAP = 8;

export class Atlas {
  private pictures: Picture[] = [];
  private quads: { picture: Picture; geometry: BufferGeometry }[] = [];

  picture(w: number, h: number, draw: (g: Brush) => void): Picture {
    const picture = { w, h, draw, x: 0, y: 0 };
    this.pictures.push(picture);
    return picture;
  }

  /** Puts a picture up. It faces south, and is then turned by `yaw`. Its height comes from its shape. */
  hang(picture: Picture, x: number, y: number, z: number, yaw: number, width: number, tilt = 0) {
    this.stick(picture, new PlaneGeometry(width, (width * picture.h) / picture.w).rotateZ(tilt).rotateY(yaw).translate(x, y, z));
  }
  /** Lays a picture on the floor. */
  lay(picture: Picture, x: number, z: number, yaw: number, width: number, y = 0.004) {
    this.stick(picture, new PlaneGeometry(width, (width * picture.h) / picture.w).rotateX(-Math.PI / 2).rotateY(yaw).translate(x, y, z));
  }
  /** Puts a picture on the ceiling. */
  raise(picture: Picture, x: number, y: number, z: number, yaw: number, width: number) {
    this.stick(picture, new PlaneGeometry(width, (width * picture.h) / picture.w).rotateX(Math.PI / 2).rotateY(yaw).translate(x, y, z));
  }
  private stick(picture: Picture, geometry: BufferGeometry) {
    this.quads.push({ picture, geometry });
  }

  build(): Mesh {
    // Tallest first, in rows.
    let x = GAP;
    let y = GAP;
    let tall = 0;
    for (const p of [...this.pictures].sort((a, b) => b.h - a.h)) {
      if (x + p.w + GAP > WIDTH) {
        x = GAP;
        y += tall + GAP;
        tall = 0;
      }
      p.x = x;
      p.y = y;
      x += p.w + GAP;
      tall = Math.max(tall, p.h);
    }
    const height = y + tall + GAP;
    const map = paint(WIDTH, height, (g) => {
      for (const p of this.pictures) {
        g.save();
        g.translate(p.x, p.y);
        g.beginPath();
        g.rect(0, 0, p.w, p.h);
        g.clip();
        p.draw(g);
        g.restore();
      }
    });
    for (const { picture: p, geometry } of this.quads) {
      const { uv } = geometry.attributes;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.x + uv.getX(i) * p.w) / WIDTH, 1 - (p.y + (1 - uv.getY(i)) * p.h) / height);
    }
    const material = new MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    return new Mesh(mergeGeometries(this.quads.map((q) => q.geometry)), material);
  }
}
