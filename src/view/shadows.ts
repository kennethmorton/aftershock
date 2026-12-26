// Shadows on the floor, and only there. Everything is drawn a second time, squashed flat along the light by
// the graphics chip, from the same positions as the first time. So they cost a few draw calls and nothing else.
import {
  CapsuleGeometry, IcosahedronGeometry, InstancedMesh, KeepStencilOp, Mesh, NotEqualStencilFunc, ReplaceStencilOp, ShaderMaterial, Vector2, Vector3,
  type BufferGeometry,
} from 'three';
import type { Room } from '../config.ts';
import type { Shape } from '../sim/items.ts';

/** Just above everything painted on the floor. */
const UP = 0.006;

const material = (each: string) => new ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  // Every spot on the floor is darkened once, however many shadows fall on it.
  stencilWrite: true, stencilRef: 1, stencilFunc: NotEqualStencilFunc, stencilZPass: ReplaceStencilOp, stencilZFail: KeepStencilOp, stencilFail: KeepStencilOp,
  uniforms: { lamp: { value: new Vector3(0, 1, 0) }, room: { value: new Vector2(1, 1) }, dark: { value: 0.2 } },
  vertexShader: `
    uniform vec3 lamp;
    varying vec2 at;
    varying float from;
    void main() {
      ${each}
      from = place.y;
      // Down the light to the floor.
      place.xz -= lamp.xz / lamp.y * (place.y - ${UP});
      place.y = ${UP};
      at = place.xz;
      gl_Position = on ? projectionMatrix * viewMatrix * vec4(place, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
    }`,
  fragmentShader: `
    uniform vec2 room;
    uniform float dark;
    varying vec2 at;
    varying float from;
    void main() {
      // Flags and cables up by the ceiling would only leave odd lines about.
      if (abs(at.x) > room.x || abs(at.y) > room.y || from > 2.1) discard;
      gl_FragColor = vec4(0.23, 0.12, 0.2, dark);
    }`,
});

export class Shadows {
  // Not the ones on the racks, which have a rack's shadow already, or in the basket.
  private loose = material(`
      float high = instanceMatrix[3].y;
      bool on = high > 0.0 && high < 0.62;
      vec3 place = (instanceMatrix * vec4(position, 1.0)).xyz;
      place.y = max(place.y, ${UP});`);
  private still = material(`
      bool on = true;
      vec3 place = (modelMatrix * vec4(position, 1.0)).xyz;`);

  /** Where the light comes from, how dark it leaves things, and how far the floor goes. */
  light(from: Vector3, dark: number, room: Room) {
    // Lower than the lamp really is. Candy is flat, and would hide the whole of its own shadow.
    const low = new Vector3(from.x, from.y * 0.62, from.z).normalize();
    for (const { uniforms } of [this.loose, this.still]) {
      uniforms.lamp.value.copy(low);
      uniforms.dark.value = dark;
      uniforms.room.value.set(room.halfX, room.halfZ);
    }
  }

  /** The shadows of a whole kind of candy. Shares its places with the candy itself, so it is never out of step. */
  under(candy: InstancedMesh, shape: Shape): InstancedMesh {
    const mesh = new InstancedMesh(rough(shape) ?? candy.geometry, this.loose, 0);
    mesh.instanceMatrix = candy.instanceMatrix;
    mesh.count = candy.count;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }
  /** The shadow of something that never moves. */
  behind(geometry: BufferGeometry): Mesh {
    const mesh = new Mesh(geometry, this.still);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }
}

/** Something with fewer sides, for shapes where nobody could tell. Null for a box, which has few enough. */
function rough(shape: Shape): BufferGeometry | null {
  switch (shape.kind) {
    case 'box': return null;
    case 'capsule': return new CapsuleGeometry(shape.radius, shape.half * 2, 1, 6);
    case 'sphere': return new IcosahedronGeometry(shape.radius * 1.08, 0);
  }
}
