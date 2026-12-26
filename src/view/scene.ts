// Drawing. One InstancedMesh per variety, one directional light with no shadows, four walls and a floor.
import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, Color, DirectionalLight, DynamicDrawUsage, Fog, HemisphereLight,
  IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, RingGeometry, SRGBColorSpace, ShaderMaterial, Vector3, Scene, WebGLRenderer, type BufferGeometry,
} from 'three';
import { PLAYER, ROOM, VIEW } from '../config.ts';
import { VARIETIES, type Shape, type Variety } from '../sim/items.ts';
import { STRIDE } from '../sim/stock.ts';
import type { Vec } from './pick.ts';

const SKY = '#f7e6d3';

function draw2d(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  return canvas;
}

function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const texture = new CanvasTexture(draw2d(width, height, draw));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Stand-in wrappers. Enough to tell varieties apart, and as many textures as the real thing will need. */
function wrap(g: CanvasRenderingContext2D, { kind, index }: Variety) {
  const hue = (kind.id === 'sphere' ? (index % 5) * 72 : (index * 360) / kind.varieties) + 8;
  const main = `hsl(${hue} 78% 52%)`;
  const dark = `hsl(${hue} 80% 32%)`;
  const pale = `hsl(${hue + 40} 90% 88%)`;
  g.fillStyle = main;
  g.fillRect(0, 0, 64, 64);
  switch (kind.id) {
    case 'bar':
      g.fillStyle = dark;
      g.fillRect(0, 0, 7, 64);
      g.fillRect(57, 0, 7, 64);
      g.fillStyle = pale;
      g.fillRect(16, 20, 32, 24);
      break;
    case 'gum':
      g.fillStyle = pale;
      g.fillRect(0, 0, 18, 64);
      g.fillStyle = dark;
      g.fillRect(18, 0, 4, 64);
      break;
    case 'gummies':
      g.fillStyle = pale;
      g.beginPath();
      g.arc(32, 34, 19, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = dark;
      g.fillRect(0, 0, 64, 9);
      break;
    case 'taffy':
      // Similar wrappers, told apart by the stripe.
      g.fillStyle = '#fff6ea';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = main;
      g.fillRect(0, 22, 64, 20);
      break;
    case 'sphere':
      // Two near-identical candies share the five colours. One has a slightly paler band.
      if (index >= 5) {
        g.fillStyle = `hsl(${hue} 78% 62%)`;
        g.fillRect(0, 26, 64, 12);
      }
      break;
  }
}

const pictures: string[] = [];
/** A variety's wrapper as an image, for the basket and the target. */
export const picture = (v: number) => (pictures[v] ??= draw2d(64, 64, (g) => wrap(g, VARIETIES[v])).toDataURL());

function geometryFor(shape: Shape): BufferGeometry {
  switch (shape.kind) {
    case 'box': return new BoxGeometry(shape.x * 2, shape.y * 2, shape.z * 2);
    case 'capsule': return new CapsuleGeometry(shape.radius, shape.half * 2, 2, 8);
    case 'sphere': return new IcosahedronGeometry(shape.radius, 1);
  }
}

export class StoreView {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(VIEW.fov, 1, 0.05, 40);
  private scene = new Scene();
  private meshes: (InstancedMesh | null)[] = VARIETIES.map(() => null);
  private geometries = new Map<Shape, BufferGeometry>();
  private materials: (MeshLambertMaterial | null)[] = VARIETIES.map(() => null);
  private varieties: Uint8Array = new Uint8Array(0);
  /** Each item's place in its variety's mesh. */
  private slots = new Uint16Array(0);
  /** Lowest and highest slot written since the last draw, per variety. */
  private low = VARIETIES.map(() => Infinity);
  private high = VARIETIES.map(() => -1);

  /** Reveal: the target variety drawn again on top of everything, swollen so it shows across the room. */
  private glow = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { time: { value: 0 } },
    vertexShader: `
      varying float facing;
      void main() {
        vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float swell = max(1.25, -centre.z * 0.4);
        vec4 at = modelViewMatrix * instanceMatrix * vec4(position * swell, 1.0);
        facing = normalize(normalMatrix * mat3(instanceMatrix) * normal).z;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      uniform float time;
      varying float facing;
      void main() {
        float rim = 1.0 - abs(facing);
        gl_FragColor = vec4(mix(vec3(1.0, 0.86, 0.2), vec3(1.0), rim), 0.85 + 0.15 * sin(time * 7.0));
      }`,
  });
  /** Darkens everything else while Reveal is on. Covers the screen whatever the camera is doing. */
  private dim = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(0.14, 0.07, 0.12, 0.72); }',
  }));
  private revealed: { mesh: InstancedMesh; until: number } | null = null;
  /** Marks the circle a power is working on. */
  private ring = new Mesh(
    new RingGeometry(0.97, 1, 64), new MeshBasicMaterial({ color: '#c22f4b', transparent: true, depthWrite: false }),
  );
  private ringUntil = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene.background = new Color(SKY);
    this.scene.fog = new Fog(SKY, 14, 34);
    this.scene.add(new HemisphereLight('#fff8ee', '#b98f80', 2.4));
    const lamp = new DirectionalLight('#ffffff', 1.5);
    lamp.position.set(3, 8, 2);
    this.scene.add(lamp);
    this.camera.rotation.order = 'YXZ';
    this.buildRoom();
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.dim.visible = false;
    this.dim.frustumCulled = false;
    this.dim.renderOrder = 9;
    this.scene.add(this.ring, this.dim);
  }

  private buildRoom() {
    const { halfX, halfZ, wallHeight } = ROOM;
    const tiles = paint(128, 128, (g) => {
      g.fillStyle = '#f3e3cd';
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#e3cdb4';
      g.fillRect(0, 0, 64, 64);
      g.fillRect(64, 64, 64, 64);
    });
    tiles.wrapS = tiles.wrapT = RepeatWrapping;
    tiles.repeat.set(halfX, halfZ);
    const floor = new Mesh(new PlaneGeometry(halfX * 2, halfZ * 2), new MeshBasicMaterial({ map: tiles }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    // The light is painted on: darker towards the floor, awning stripes along the top.
    const wall = (length: number, x: number, z: number, turn: number, tint: string) => {
      const texture = paint(64, 256, (g) => {
        const shade = g.createLinearGradient(0, 0, 0, 256);
        shade.addColorStop(0, tint);
        shade.addColorStop(1, '#a9cbbd');
        g.fillStyle = shade;
        g.fillRect(0, 0, 64, 256);
        g.fillStyle = '#fff6ea';
        g.fillRect(0, 0, 64, 40);
        g.fillStyle = '#d8485f';
        g.fillRect(0, 0, 32, 40);
        g.fillStyle = '#7d4a3c';
        g.fillRect(0, 240, 64, 16);
      });
      texture.wrapS = RepeatWrapping;
      texture.repeat.set(length / 1.2, 1);
      const mesh = new Mesh(new PlaneGeometry(length, wallHeight), new MeshBasicMaterial({ map: texture }));
      mesh.position.set(x, wallHeight / 2, z);
      mesh.rotation.y = turn;
      this.scene.add(mesh);
    };
    wall(halfX * 2, 0, -halfZ, 0, '#d3ebe0');
    wall(halfX * 2, 0, halfZ, Math.PI, '#d3ebe0');
    wall(halfZ * 2, -halfX, 0, Math.PI / 2, '#c6e3d7');
    wall(halfZ * 2, halfX, 0, -Math.PI / 2, '#c6e3d7');
  }

  /** Shows every item of a variety through whatever is on top of it. Times are performance.now(). */
  reveal(variety: number, until: number) {
    this.endReveal();
    const under = this.meshes[variety];
    if (!under) return;
    const mesh = new InstancedMesh(under.geometry, this.glow, 0);
    mesh.instanceMatrix = under.instanceMatrix;
    mesh.count = under.count;
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    this.scene.add(mesh);
    this.revealed = { mesh, until };
    this.dim.visible = true;
  }
  private endReveal() {
    // Not disposed: its matrices belong to the mesh underneath.
    if (this.revealed) this.scene.remove(this.revealed.mesh);
    this.revealed = null;
    this.dim.visible = false;
  }

  circle(x: number, z: number, radius: number, until: number) {
    this.ring.position.set(x, 0.012, z);
    this.ring.scale.setScalar(radius);
    this.ring.visible = true;
    this.ringUntil = until;
  }

  /** Where a point on the screen looks, given as -1 to 1 across and up. */
  ray(x: number, y: number): { from: Vec; dir: Vec } {
    this.camera.updateMatrixWorld();
    const { position } = this.camera;
    const d = new Vector3(x, y, 0.5).unproject(this.camera).sub(position).normalize();
    return { from: [position.x, position.y, position.z], dir: [d.x, d.y, d.z] };
  }

  /** Swaps in a new load of items. */
  stock(varieties: Uint8Array, transforms: Float32Array) {
    this.endReveal();
    this.ring.visible = false;
    for (const mesh of this.meshes) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.dispose();
    }
    const counts = VARIETIES.map(() => 0);
    // Items are numbered heap by heap, so a heap's slots sit together and one small upload covers them.
    this.slots = Uint16Array.from(varieties, (v) => counts[v]++);
    this.varieties = varieties;
    this.meshes = VARIETIES.map((variety, v) => {
      if (!counts[v]) return null;
      const { shape } = variety.kind;
      let geometry = this.geometries.get(shape);
      if (!geometry) this.geometries.set(shape, (geometry = geometryFor(shape)));
      const material = (this.materials[v] ??= new MeshLambertMaterial({ map: paint(64, 64, (g) => wrap(g, variety)) }));
      const mesh = new InstancedMesh(geometry, material, counts[v]);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    });
    for (let i = 0; i < varieties.length; i++) this.place(i, transforms.subarray(i * STRIDE, (i + 1) * STRIDE));
  }

  /** Writes one item's matrix. Runs for every moving item every frame, so it allocates nothing. */
  place = (i: number, p: Float32Array) => {
    const v = this.varieties[i];
    const slot = this.slots[i];
    const m = this.meshes[v]!.instanceMatrix.array;
    const o = slot * 16;
    const x = p[3], y = p[4], z = p[5], w = p[6];
    const xx = x * (x + x), yy = y * (y + y), zz = z * (z + z);
    const xy = x * (y + y), xz = x * (z + z), yz = y * (z + z);
    const wx = w * (x + x), wy = w * (y + y), wz = w * (z + z);
    m[o] = 1 - yy - zz; m[o + 1] = xy + wz; m[o + 2] = xz - wy; m[o + 3] = 0;
    m[o + 4] = xy - wz; m[o + 5] = 1 - xx - zz; m[o + 6] = yz + wx; m[o + 7] = 0;
    m[o + 8] = xz + wy; m[o + 9] = yz - wx; m[o + 10] = 1 - xx - yy; m[o + 11] = 0;
    m[o + 12] = p[0]; m[o + 13] = p[1]; m[o + 14] = p[2]; m[o + 15] = 1;
    if (slot < this.low[v]) this.low[v] = slot;
    if (slot > this.high[v]) this.high[v] = slot;
  };

  resize(width: number, height: number, pixelRatio: number) {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  draw(player: { x: number; z: number }, yaw: number, pitch: number) {
    for (let v = 0; v < this.meshes.length; v++) {
      if (this.high[v] < 0) continue;
      const attribute = this.meshes[v]!.instanceMatrix;
      attribute.addUpdateRange(this.low[v] * 16, (this.high[v] - this.low[v] + 1) * 16);
      attribute.needsUpdate = true;
      this.low[v] = Infinity;
      this.high[v] = -1;
    }
    const now = performance.now();
    this.glow.uniforms.time.value = now / 1000;
    if (this.revealed && now > this.revealed.until) this.endReveal();
    if (this.ring.visible) {
      this.ring.visible = now < this.ringUntil;
      this.ring.material.opacity = Math.min(1, (this.ringUntil - now) / 600);
    }
    this.camera.position.set(player.x, PLAYER.eye, player.z);
    this.camera.rotation.set(pitch, yaw, 0);
    this.renderer.render(this.scene, this.camera);
  }

  get drawCalls() {
    return this.renderer.info.render.calls;
  }

  get gpu(): string {
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }
}
