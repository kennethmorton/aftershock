// Drawing. One InstancedMesh per kind of candy, one directional light, shadows on the floor, four walls and a floor.
import {
  BackSide, BoxGeometry, CapsuleGeometry, Color, DirectionalLight, DynamicDrawUsage, Fog, Group, HemisphereLight,
  InstancedBufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, RingGeometry, ShaderMaterial, Vector3, Scene, WebGLRenderer, type BufferGeometry,
} from 'three';
import { SHELVES, VIEW, type Job, type Repair, type Room } from '../config.ts';
import { KINDS, VARIETIES, rng, type Kind, type Shape } from '../sim/items.ts';
import { toWorld, upright } from '../sim/shelf.ts';
import { STRIDE } from '../sim/stock.ts';
import { Atlas } from './atlas.ts';
import type { Pose } from './camera.ts';
import { decorate, type Fixed } from './decor.ts';
import { Confetti } from './confetti.ts';
import { Fittings } from './fittings.ts';
import { Jars, jarSigns } from './jars.ts';
import { paint } from './paint.ts';
import type { Vec } from './pick.ts';
import { Shadows } from './shadows.ts';
import { Compass, Ghosts, Racks, dispose, furniture, rackSigns } from './shelf.ts';
import { Tags } from './tags.ts';
import { wrapperSheet, wrapperTexture } from './wrappers.ts';

const SKY = '#f7e6d3';

/** A cube blown up into a ball, so that all six sides of it have the picture on. */
function ball(radius: number): BufferGeometry {
  const shape = new BoxGeometry(1, 1, 1, 3, 3, 3);
  const { position, normal } = shape.attributes;
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).normalize();
    normal.setXYZ(i, v.x, v.y, v.z);
    position.setXYZ(i, v.x * radius, v.y * radius, v.z * radius);
  }
  return shape;
}

function geometryFor(shape: Shape): BufferGeometry {
  switch (shape.kind) {
    case 'box': return new BoxGeometry(shape.x * 2, shape.y * 2, shape.z * 2);
    case 'capsule': return new CapsuleGeometry(shape.radius, shape.half * 2, 2, 8);
    case 'sphere': return ball(shape.radius);
  }
}

/** Paints each item with its own layer of its kind's sheet of wrappers. */
function sheetMaterial(kind: Kind): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  const sheet = { value: wrapperSheet(kind) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sheet = sheet;
    shader.vertexShader = `attribute float layer;\nvarying vec3 vWrapper;\n${shader.vertexShader}`
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWrapper = vec3(uv.x, 1.0 - uv.y, layer);');
    shader.fragmentShader = `uniform highp sampler2DArray sheet;\nvarying vec3 vWrapper;\n${shader.fragmentShader}`
      .replace('#include <map_fragment>', 'diffuseColor *= texture(sheet, vWrapper);');
  };
  return material;
}

export class StoreView {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(VIEW.fov, 1, 0.05, 40);
  private scene = new Scene();
  /** One per kind, in the same order. */
  private meshes: (InstancedMesh | null)[] = KINDS.map(() => null);
  private sheets: (MeshLambertMaterial | null)[] = KINDS.map(() => null);
  private geometries = new Map<Shape, BufferGeometry>();
  /** For pieces drawn one at a time, on the end of a finger. */
  private materials: (MeshLambertMaterial | null)[] = VARIETIES.map(() => null);
  private varieties: Uint8Array = new Uint8Array(0);
  private kinds: Uint8Array = new Uint8Array(0);
  /** Each item's place in its kind's mesh. */
  private slots = new Uint16Array(0);
  /** Lowest and highest slot written since the last draw, per kind. */
  private low = KINDS.map(() => Infinity);
  private high = KINDS.map(() => -1);

  /** Reveal: the target variety drawn again on top of everything, swollen so it shows across the room. */
  private glow = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { time: { value: 0 }, only: { value: -1 }, top: { value: 1e3 } },
    vertexShader: `
      attribute float layer;
      uniform float only;
      uniform float top;
      varying float facing;
      void main() {
        vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float swell = max(1.25, -centre.z * 0.4);
        vec4 at = modelViewMatrix * instanceMatrix * vec4(position * swell, 1.0);
        facing = normalize(normalMatrix * mat3(instanceMatrix) * normal).z;
        // Not the ones in the basket, or already put away.
        float high = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y;
        gl_Position = layer == only && high > 0.0 && high < top ? projectionMatrix * at : vec4(0.0, 0.0, 2.0, 1.0);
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
  /**
   * The nose: a shell round every piece of one variety, a little bigger than it and inside out, so only
   * the rim shows. It is hidden by whatever is in front, which is what leaves out buried pieces.
   */
  private outline = new ShaderMaterial({
    side: BackSide,
    uniforms: { time: { value: 0 }, player: { value: new Vector3() }, radius: { value: 0 }, only: { value: -1 } },
    vertexShader: `
      attribute float layer;
      uniform float only;
      uniform vec3 player;
      uniform float radius;
      void main() {
        vec4 centre = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float d = distance(centre.xz, player.xz);
        // Not the ones out of range, on a shelf or in the basket.
        bool on = layer == only && d < radius && centre.y > 0.0 && centre.y < 0.6;
        float rim = 0.005 + 0.0022 * d;
        vec4 at = instanceMatrix * vec4(position + (abs(position.y) > 0.0 ? sign(position) : normal) * rim, 1.0);
        gl_Position = on ? projectionMatrix * viewMatrix * at : vec4(0.0, 0.0, 2.0, 1.0);
      }`,
    fragmentShader: `
      uniform float time;
      void main() { gl_FragColor = vec4(1.0, 0.62 + 0.2 * sin(time * 4.0), 0.0, 1.0); }`,
  });
  private outlined: InstancedMesh | null = null;
  private outlinedVariety: number | null = null;
  private revealed: { mesh: InstancedMesh; until: number } | null = null;
  /** Marks the circle a power is working on. */
  private ring = new Mesh(
    new RingGeometry(0.97, 1, 64), new MeshBasicMaterial({ color: '#c22f4b', transparent: true, depthWrite: false }),
  );
  private ringUntil = 0;
  /** Everything that repairs change, which is most of what is not candy. Made again after each of them. */
  private room = new Group();
  private roomIn: Room | null = null;
  private fittings: Fittings | null = null;
  private tags = new Tags();
  /** What the player has, for the tags to go by. */
  money = 0;
  private sky = new HemisphereLight('#fff8ee', '#b98f80', 2.4);
  private lamp = new DirectionalLight('#ffffff', 1.5);
  /** What changes on the racks. There are none in the stress test. */
  racks: Racks | null = null;
  jars: Jars | null = null;
  private dockedAt = 0;
  private ghosts = new Ghosts();
  private shadows = new Shadows();
  /** One under each of the meshes. */
  private under: InstancedMesh[] = [];
  /** And one behind the furniture. */
  private stands: Mesh | null = null;
  readonly confetti = new Confetti();
  private shaded = true;
  readonly compass = new Compass();
  /** Reaches the fronts of things on the shelves, which the lamp only grazes. It follows the player round. */
  private fill = new DirectionalLight('#fff4e4', 1.3);
  private lastDraw = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
    this.scene.background = new Color(SKY);
    this.scene.fog = new Fog(SKY, 14, 34);
    this.lamp.position.set(3, 8, 2);
    this.scene.add(this.sky, this.lamp);
    this.scene.add(this.fill);
    this.camera.rotation.order = 'YXZ';
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.dim.visible = false;
    this.dim.frustumCulled = false;
    this.dim.renderOrder = 9;
    this.scene.add(this.ring, this.dim, this.room, this.tags.mesh, this.ghosts.group, this.compass.group, this.confetti.mesh);
    this.tags.mesh.visible = false;
  }

  private dressed = '';
  private buildRoom(room: Room, done: Repair[], left: Job[]) {
    if (this.roomIn === room) {
      if (this.dressed !== [...done].sort().join()) this.dress(done, left);
      return;
    }
    this.roomIn = room;
    if (this.racks) {
      this.scene.remove(this.racks.group);
      dispose(this.racks.group);
    }
    if (this.jars) {
      this.scene.remove(this.jars.group);
      dispose(this.jars.group);
    }
    this.racks = room.fixtures.length ? new Racks(this.renderer) : null;
    this.jars = this.racks && new Jars(room.wallHeight);
    if (this.racks) this.scene.add(this.racks.group, this.jars!.group);
    this.dress(done, left);
  }

  /** Does the place up, or not, going by what has been mended, and hangs a tag on what can be paid for next. */
  dress(done: Repair[], left: Job[]) {
    this.dressed = [...done].sort().join();
    const room = this.roomIn!;
    const fixed: Fixed = new Set(done);
    dispose(this.room);
    this.room.clear();
    this.fittings = null;
    // The stress test has nothing in it to be broken.
    const lit = !this.racks || fixed.has('lights');
    const painted = !this.racks || fixed.has('paint');
    if (this.racks) {
      const atlas = new Atlas();
      rackSigns(atlas);
      jarSigns(atlas, room.wallHeight);
      decorate(atlas, room, fixed);
      this.fittings = new Fittings(fixed, room.wallHeight, room.fixtures.find((f) => f.look === 'bear'));
      const stands = furniture(room, fixed);
      this.stands = this.shadows.behind(stands.geometry);
      this.stands.visible = this.shaded;
      this.room.add(stands, atlas.build(), this.stands);
    }
    this.tags.hang(left, room.wallHeight);
    this.sky.intensity = lit ? 2.4 : 2;
    this.lamp.intensity = lit ? 1.5 : 1.15;
    this.shadows.light(this.lamp.position, lit ? 0.3 : 0.4, room);
    const { halfX, halfZ, wallHeight } = room;
    const tiles = paint(512, 512, (g) => {
      g.fillStyle = '#f3e3cd';
      g.fillRect(0, 0, 512, 512);
      g.fillStyle = '#e3cdb4';
      g.fillRect(0, 0, 256, 256);
      g.fillRect(256, 256, 256, 256);
      g.strokeStyle = '#d6bda3';
      g.lineWidth = 3;
      for (const at of [0, 256, 512]) {
        g.strokeRect(at, -4, 0.01, 520);
        g.strokeRect(-4, at, 520, 0.01);
      }
    });
    tiles.wrapS = tiles.wrapT = RepeatWrapping;
    tiles.repeat.set(halfX, halfZ);
    // In pieces, because two huge triangles do not quite agree on the tiles where they meet.
    const floor = new Mesh(new PlaneGeometry(halfX * 2, halfZ * 2, 8, 8), new MeshBasicMaterial({ map: tiles }));
    floor.rotation.x = -Math.PI / 2;
    this.room.add(floor);

    if (this.racks) {
      const good = fixed.has('ceiling');
      // Eight panels by eight, so that the stains do not repeat within sight of each other.
      const panels = paint(1024, 1024, (g) => {
        g.fillStyle = good ? '#fbeedd' : '#d9cbb9';
        g.fillRect(0, 0, 1024, 1024);
        if (!good) {
          // Something has been dripping.
          const random = rng(31);
          g.fillStyle = 'rgb(150 116 84 / 0.2)';
          for (let i = 0; i < 13; i++) {
            const [x, y] = [100 + random() * 824, 100 + random() * 824];
            for (let j = 0; j < 4; j++) {
              g.beginPath();
              g.arc(x + (random() - 0.5) * 80, y + (random() - 0.5) * 80, 14 + random() * 36, 0, Math.PI * 2);
              g.fill();
            }
          }
        }
        g.strokeStyle = good ? '#e2cfb8' : '#a8978a';
        g.lineWidth = 4.5;
        for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) g.strokeRect(x * 128, y * 128, 128, 128);
      });
      panels.wrapS = panels.wrapT = RepeatWrapping;
      panels.repeat.set(halfX / 4, halfZ / 4);
      const ceiling = new Mesh(new PlaneGeometry(halfX * 2, halfZ * 2, 8, 8), new MeshBasicMaterial({ map: panels }));
      ceiling.rotation.x = Math.PI / 2;
      ceiling.position.y = wallHeight;
      this.room.add(ceiling);
    }

    // The light is painted on: darker towards the floor, awning stripes along the top.
    const wall = (length: number, x: number, z: number, turn: number, tint: string) => {
      const texture = paint(256, 1024, (g) => {
        g.scale(4, 4);
        const shade = g.createLinearGradient(0, 0, 0, 256);
        shade.addColorStop(0, tint);
        shade.addColorStop(1, painted ? '#a9cbbd' : '#8f897f');
        g.fillStyle = shade;
        g.fillRect(0, 0, 64, 256);
        g.fillStyle = painted ? '#fff6ea' : '#cfc5b8';
        g.fillRect(0, 0, 64, 40);
        g.fillStyle = painted ? '#d8485f' : '#927572';
        g.fillRect(0, 0, 32, 40);
        g.fillStyle = painted ? '#7d4a3c' : '#6b5a52';
        g.fillRect(0, 240, 64, 16);
      });
      texture.wrapS = RepeatWrapping;
      texture.repeat.set(length / 1.2, 1);
      const mesh = new Mesh(new PlaneGeometry(length, wallHeight), new MeshBasicMaterial({ map: texture }));
      mesh.position.set(x, wallHeight / 2, z);
      mesh.rotation.y = turn;
      this.room.add(mesh);
    };
    wall(halfX * 2, 0, -halfZ, 0, painted ? '#d3ebe0' : '#bdb6a9');
    wall(halfX * 2, 0, halfZ, Math.PI, painted ? '#d3ebe0' : '#bdb6a9');
    wall(halfZ * 2, -halfX, 0, Math.PI / 2, painted ? '#c6e3d7' : '#b1aa9d');
    wall(halfZ * 2, halfX, 0, -Math.PI / 2, painted ? '#c6e3d7' : '#b1aa9d');
    if (!lit) {
      // The light is painted on, so when it is out everything flat has to be told.
      this.room.traverse((o) => o instanceof Mesh && o.material instanceof MeshBasicMaterial && o.material.color.set('#c3bcc6'));
    }
    if (this.fittings) this.room.add(this.fittings.group);
  }
  /** Turns the shadows on or off, for phones with enough on their plate. */
  shade(on: boolean) {
    this.shaded = on;
    for (const mesh of this.under) mesh.visible = on;
    if (this.stands) this.stands.visible = on;
  }
  /** Gary's hat: whether he has it, and whether it has slipped. */
  wear(on: boolean, crooked: boolean) {
    this.fittings?.wear(on, crooked);
  }
  knockHat() {
    this.fittings?.knock();
  }

  /** Shows every item of a variety through whatever is on top of it. Times are performance.now(). */
  reveal(variety: number, until: number) {
    this.endReveal();
    const mesh = this.again(variety, this.glow);
    if (!mesh) return;
    this.glow.uniforms.top.value = this.racks ? 0.6 : 1e3;
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    this.scene.add(mesh);
    this.revealed = { mesh, until };
    this.dim.visible = true;
  }
  endReveal() {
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

  /** Outlines the pieces of a variety round the player. */
  radar(variety: number | null, radius: number) {
    // Asked for a few times a second, and hardly ever anything new.
    const { only, radius: now } = this.outline.uniforms;
    if (this.outlined && variety !== null && this.outlinedVariety === variety && now.value === radius) return;
    only.value = -1;
    this.outlinedVariety = variety;
    if (this.outlined) this.scene.remove(this.outlined);
    this.outlined = null;
    if (variety === null || !radius) return;
    this.outline.uniforms.radius.value = radius;
    this.outlined = this.again(variety, this.outline);
    if (this.outlined) this.scene.add(this.outlined);
  }
  /** Draws a variety a second time, with something else for a wrapper. Shares everything with the first. */
  private again(variety: number, material: ShaderMaterial): InstancedMesh | null {
    const under = this.meshes[KINDS.indexOf(VARIETIES[variety].kind)];
    if (!under) return null;
    material.uniforms.only.value = VARIETIES[variety].index;
    const mesh = new InstancedMesh(under.geometry, material, 0);
    mesh.instanceMatrix = under.instanceMatrix;
    mesh.count = under.count;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** The shelf that show(), fly() and shownAt() are about. They all use its own directions. */
  dockAt(shelf: number) {
    const { x, z, yaw } = SHELVES[shelf];
    this.dockedAt = shelf;
    this.ghosts.group.position.set(x, 0, z);
    this.ghosts.group.rotation.y = yaw;
  }

  /** Shows a held item at a place in front of the shelf. */
  show(item: number, at: Vec) {
    const v = this.varieties[item];
    const material = (this.materials[v] ??= new MeshLambertMaterial({ map: wrapperTexture(v) }));
    this.ghosts.hold(item, this.shapeOf(VARIETIES[v].kind.shape), material, upright(v), at);
  }
  /** Where a shown item is in the store. */
  storeAt(item: number): Vec | null {
    const at = this.ghosts.where(item);
    return at && toWorld(SHELVES[this.dockedAt], at);
  }
  shownAt(item: number) {
    return this.ghosts.where(item);
  }
  hide(item: number) {
    this.ghosts.remove(item);
  }
  /** Flies a shown item through some places, then hides it. */
  fly(item: number, points: Vec[], seconds: number, done: () => void) {
    this.ghosts.fly(item, points, seconds, done);
  }

  /** Where a point on the screen looks, given as -1 to 1 across and up. */
  ray(x: number, y: number): { from: Vec; dir: Vec } {
    this.camera.updateMatrixWorld();
    const { position } = this.camera;
    const d = new Vector3(x, y, 0.5).unproject(this.camera).sub(position).normalize();
    return { from: [position.x, position.y, position.z], dir: [d.x, d.y, d.z] };
  }

  private shapeOf(shape: Shape): BufferGeometry {
    let geometry = this.geometries.get(shape);
    if (!geometry) this.geometries.set(shape, (geometry = geometryFor(shape)));
    return geometry;
  }

  /** Swaps in a new load of items. */
  stock(varieties: Uint8Array, transforms: Float32Array, room: Room, done: Repair[], left: Job[]) {
    this.buildRoom(room, done, left);
    this.ghosts.clear();
    this.radar(null, 0);
    this.compass.point([], null);
    this.endReveal();
    this.ring.visible = false;
    for (const mesh of this.meshes) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.dispose();
      mesh.geometry.dispose();
    }
    for (const mesh of this.under) {
      this.scene.remove(mesh);
      // The box ones are the candy's own shape, and have gone already.
      mesh.geometry.dispose();
    }
    const counts = KINDS.map(() => 0);
    this.varieties = varieties;
    this.kinds = varieties.map((v) => KINDS.indexOf(VARIETIES[v].kind));
    // Items are numbered heap by heap, so a heap's slots sit together and one small upload covers them.
    this.slots = Uint16Array.from(this.kinds, (k) => counts[k]++);
    const layers = counts.map((n) => new Float32Array(n));
    varieties.forEach((v, i) => (layers[this.kinds[i]][this.slots[i]] = VARIETIES[v].index));
    this.meshes = KINDS.map((kind, k) => {
      if (!counts[k]) return null;
      const geometry = this.shapeOf(kind.shape).clone();
      geometry.setAttribute('layer', new InstancedBufferAttribute(layers[k], 1));
      const mesh = new InstancedMesh(geometry, (this.sheets[k] ??= sheetMaterial(kind)), counts[k]);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    });
    this.under = this.meshes.flatMap((mesh, k) => (mesh ? [this.shadows.under(mesh, KINDS[k].shape)] : []));
    this.scene.add(...this.under);
    this.shade(this.shaded);
    for (let i = 0; i < varieties.length; i++) this.place(i, transforms.subarray(i * STRIDE, (i + 1) * STRIDE));
  }

  /** Writes one item's matrix. Runs for every moving item every frame, so it allocates nothing. */
  place = (i: number, p: Float32Array) => {
    const v = this.kinds[i];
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

  draw(pose: Pose, player: { x: number; z: number }) {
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
    const dt = Math.min(0.1, (now - this.lastDraw) / 1000);
    this.lastDraw = now;
    this.racks?.update(dt, now);
    this.fittings?.update(now);
    this.tags.update(now, this.money, pose.near < 0.1);
    this.outline.uniforms.time.value = now / 1000;
    this.outline.uniforms.player.value.set(player.x, 0, player.z);
    this.ghosts.update(dt);
    this.confetti.update(dt);
    this.camera.position.set(pose.x, pose.y, pose.z);
    this.camera.rotation.set(pose.pitch, pose.yaw, 0);
    this.fill.position.set(Math.sin(pose.yaw) * 6, 1, Math.cos(pose.yaw) * 6);
    this.camera.updateMatrixWorld();
    this.compass.update(this.camera, now, pose.near < 0.1);
    if (this.camera.fov !== pose.fov || this.camera.near !== pose.near) {
      this.camera.fov = pose.fov;
      this.camera.near = pose.near;
      this.camera.updateProjectionMatrix();
    }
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
