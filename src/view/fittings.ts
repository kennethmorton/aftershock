// The parts of the store that move by themselves: lamps on their last legs, the disco floor, and Gary's hat.
import {
  CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshPhongMaterial, PlaneGeometry, ShaderMaterial, TorusGeometry, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Fixture } from '../config.ts';
import { CROWN, DISCO, LAMPS, lamp, type Fixed } from './decor.ts';
import { paint } from './paint.ts';
import { solid } from './solids.ts';

const still = matchMedia('(prefers-reduced-motion: reduce)');
/** The lamps that have not quite given up, by their place in LAMPS. */
const DYING = [2, 9, 15];

export class Fittings {
  readonly group = new Group();
  private lamps: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  private disco: { floor: Mesh<PlaneGeometry, ShaderMaterial>; ball: Mesh } | null = null;
  private hat: Group | null = null;
  /** When it was knocked, or null while it is still on straight. */
  private knocked: number | null = null;

  constructor(fixed: Fixed, ceiling: number, private bear: Fixture | undefined) {
    if (!fixed.has('lights')) {
      const map = paint(320, 160, lamp(true));
      this.lamps = DYING.map((n) => {
        const mesh = new Mesh(new PlaneGeometry(2, 1).rotateX(Math.PI / 2), new MeshBasicMaterial({ map }));
        mesh.position.set(LAMPS[n][0], ceiling - 0.02, LAMPS[n][1]);
        return mesh;
      });
      this.group.add(...this.lamps);
    }
    if (fixed.has('disco')) {
      const floor = new Mesh(new PlaneGeometry(DISCO.halfX * 2, DISCO.halfZ * 2).rotateX(-Math.PI / 2), new ShaderMaterial({
        uniforms: { time: { value: 0 } },
        vertexShader: 'varying vec2 at; void main() { at = uv * vec2(6.0, 5.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // Every tile drifts from one colour to the next in its own time. Nothing flashes.
        fragmentShader: `
          uniform float time;
          varying vec2 at;
          float luck(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
          void main() {
            vec2 tile = floor(at);
            vec2 in_ = abs(fract(at) - 0.5);
            float t = time * 0.45 + luck(tile) * 7.0;
            float n = floor(t);
            vec3 a = hue(luck(tile + n * 0.37));
            vec3 b = hue(luck(tile + (n + 1.0) * 0.37));
            vec3 c = mix(a, b, smoothstep(0.6, 1.0, fract(t)));
            float glow = 1.0 - 0.45 * dot(in_, in_) * 4.0;
            float edge = step(max(in_.x, in_.y), 0.465);
            gl_FragColor = vec4(mix(vec3(0.06, 0.03, 0.08), mix(c, vec3(1.0), 0.18) * glow, edge), 1.0);
            #include <colorspace_fragment>
          }`,
      }));
      floor.position.set(DISCO.x, 0.0035, DISCO.z);
      const ball = new Mesh(new IcosahedronGeometry(0.2, 3), new MeshPhongMaterial({ color: '#aeb9c9', specular: '#ffffff', shininess: 60, flatShading: true }));
      ball.position.set(DISCO.x, ceiling - 0.5, DISCO.ball);
      this.disco = { floor, ball };
      this.group.add(floor, ball);
    }
  }

  /** Puts the hat on him, or takes it off. */
  wear(on: boolean, crooked: boolean) {
    if (this.hat) {
      this.group.remove(this.hat);
      this.hat = null;
    }
    this.knocked = crooked ? -Infinity : null;
    if (!on || !this.bear) return;
    const gold = '#ffc21f';
    const shape: BufferGeometry[] = [
      solid(new CylinderGeometry(0.34, 0.34, 0.025, 36), gold), solid(new TorusGeometry(0.34, 0.02, 8, 36).rotateX(Math.PI / 2), gold),
      solid(new CylinderGeometry(0.235, 0.2, 0.36, 32).translate(0, 0.19, 0), gold), solid(new CylinderGeometry(0.21, 0.205, 0.075, 32).translate(0, 0.06, 0), '#8f1d38'),
    ];
    this.hat = new Group();
    this.hat.add(new Mesh(mergeGeometries(shape), new MeshPhongMaterial({ vertexColors: true, specular: '#fff2b8', shininess: 70 })));
    // He leans, so the top of his head is a little to one side of his feet.
    this.hat.position.set(this.bear.x - Math.sin(CROWN.lean) * CROWN.y, CROWN.y, this.bear.z);
    this.group.add(this.hat);
    this.tip(performance.now());
  }
  /** Something small and seismic happened. */
  knock() {
    this.knocked = performance.now();
  }
  private tip(now: number) {
    const mesh = this.hat?.children[0];
    if (!mesh) return;
    // Slides over one ear, goes too far, and thinks better of it.
    const t = this.knocked === null ? 0 : Math.min(1, (now - this.knocked) / 900);
    const u = t < 1 ? 1 - Math.exp(-5 * t) * Math.cos(9 * t) : 1;
    mesh.rotation.set(0.1 * u, 0, CROWN.lean - 0.4 * u);
    mesh.position.set(0.1 * u, 0.035 * u, 0.02 * u);
  }

  update(now: number) {
    this.lamps.forEach((lamp, i) => {
      // On for a while, off for a moment. Never quicker than twice a second, for the sake of whoever is looking.
      const n = Math.floor(now / 500 + i * 13.7);
      const luck = Math.abs(Math.sin(n * 127.1 + i * 311.7) * 43758.5453) % 1;
      lamp.visible = still.matches || luck > (i === 1 ? 0.55 : 0.25);
    });
    if (this.disco) {
      this.disco.floor.material.uniforms.time.value = still.matches ? 0 : now / 1000;
      this.disco.ball.rotation.y = still.matches ? 0 : now / 2600;
    }
    if (this.knocked !== null) this.tip(now);
  }
}
