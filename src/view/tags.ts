// The price tags hanging by everything that is broken. They turn to face the player, and brighten once there
// is money for them. All of them are one shape with one texture, so they cost one draw call.
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, ShaderMaterial, type Texture } from 'three';
import type { Job } from '../config.ts';
import { paint } from './paint.ts';

const W = 256;
const H = 320;
const COLUMNS = 7;
/** Metres. */
const SIZE = { w: 0.34, h: 0.425 };

export class Tags {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private any = false;
  private map: Texture | null = null;

  constructor() {
    this.mesh = new Mesh(new BufferGeometry(), new ShaderMaterial({
      uniforms: { map: { value: null }, money: { value: 0 }, time: { value: 0 }, dull: { value: new Color('#cdbfae') } },
      vertexShader: `
        attribute vec2 corner;
        attribute vec2 price;
        uniform float money;
        uniform float time;
        varying vec2 vUv;
        varying float lit;
        void main() {
          vUv = uv;
          lit = step(price.x, money);
          vec3 to = cameraPosition - position;
          vec3 right = normalize(vec3(to.z, 0.0, -to.x) + vec3(1e-5, 0.0, 0.0));
          // A bit bigger from across the store, so that they can still be read. They swing from the string.
          float big = price.y > 0.0 ? clamp(length(to) / 4.5, 1.0, 1.9) : 1.0;
          // And out of the way of anybody walking through them.
          big *= smoothstep(0.45, 1.1, length(to.xz));
          float swing = sin(time * 1.6 + position.x * 3.0 + position.z) * 0.05 * (1.0 + lit);
          vec2 c = corner * big;
          if (price.y > 0.0) c.x += swing * c.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(position + right * c.x + vec3(0.0, c.y, 0.0), 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform vec3 dull;
        varying vec2 vUv;
        varying float lit;
        void main() {
          vec4 c = texture2D(map, vUv);
          if (c.a < 0.5) discard;
          gl_FragColor = vec4(mix(c.rgb * dull, c.rgb, lit), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
  }

  /** Hangs up a tag for each job, on a string from the ceiling. */
  hang(jobs: Job[], ceiling: number) {
    this.map?.dispose();
    this.mesh.geometry.dispose();
    const rows = Math.max(1, Math.ceil(jobs.length / COLUMNS));
    this.map = paint(W * COLUMNS, H * rows, (g) => jobs.forEach((job, i) => {
      g.save();
      g.translate((i % COLUMNS) * W, Math.floor(i / COLUMNS) * H);
      g.beginPath();
      [[78, 8], [178, 8], [246, 82], [246, 312], [10, 312], [10, 82]].forEach(([x, y]) => g.lineTo(x, y));
      g.closePath();
      g.fillStyle = '#ffd34d';
      g.fill();
      g.lineWidth = 12;
      g.strokeStyle = g.fillStyle = '#c22f4b';
      g.stroke();
      g.beginPath();
      g.arc(128, 48, 17, 0, Math.PI * 2);
      g.fill();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#3b1f2b';
      g.font = "700 122px 'Barlow Condensed', sans-serif";
      g.fillText(`$${job.price}`, 128, 158, 206);
      g.font = "700 60px 'Barlow Condensed', sans-serif";
      g.fillText(job.name.toUpperCase(), 128, 262, 206);
      g.restore();
    }));
    const [position, corner, uv, price, index]: number[][] = [[], [], [], [], []];
    const quad = (job: Job, [l, b, r, t]: number[], [u0, v0, u1, v1]: number[], tag: number) => {
      const at = position.length / 3;
      for (const [x, y, u, v] of [[l, b, u0, v0], [r, b, u1, v0], [r, t, u1, v1], [l, t, u0, v1]]) {
        position.push(job.x, job.y, job.z);
        corner.push(x, y);
        uv.push(u, v);
        price.push(job.price, tag);
      }
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    };
    jobs.forEach((job, i) => {
      const [u, v] = [(i % COLUMNS) / COLUMNS, 1 - Math.floor(i / COLUMNS) / rows];
      const [du, dv] = [1 / COLUMNS, 1 / rows];
      // The string is a bit of the tag's own border.
      quad(job, [-0.004, 0.1, 0.004, ceiling - job.y], [u + du * 0.045, v - dv * 0.6, u + du * 0.05, v - dv * 0.5], 0);
      quad(job, [-SIZE.w / 2, -SIZE.h / 2, SIZE.w / 2, SIZE.h / 2], [u, v - dv, u + du, v], 1);
    });
    const geometry = new BufferGeometry();
    for (const [name, list, size] of [['position', position, 3], ['corner', corner, 2], ['uv', uv, 2], ['price', price, 2]] as const) {
      geometry.setAttribute(name, new Float32BufferAttribute(list, size));
    }
    geometry.setIndex(index);
    this.mesh.geometry = geometry;
    this.mesh.material.uniforms.map.value = this.map;
    this.any = jobs.length > 0;
  }

  update(now: number, money: number, shown: boolean) {
    this.mesh.visible = shown && this.any;
    this.mesh.material.uniforms.time.value = now / 1000;
    this.mesh.material.uniforms.money.value = money;
  }
}
