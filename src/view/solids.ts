// Plain coloured shapes, for merging into one.
import { BoxGeometry, Color, Float32BufferAttribute, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Gives a shape one colour all over. */
export function solid(shape: BufferGeometry, colour: string): BufferGeometry {
  const { r, g, b } = new Color(colour);
  shape.setAttribute('color', new Float32BufferAttribute(Array.from({ length: shape.attributes.position.count }, () => [r, g, b]).flat(), 3));
  return shape;
}

export type Slab = [w: number, h: number, d: number, x: number, y: number, z: number, colour: string];
/** Any number of plain boxes as one shape, so they cost one draw call between them. */
export const slabs = (list: Slab[]): BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z, colour]) => solid(new BoxGeometry(w, h, d).translate(x, y, z), colour)));

/** Takes most of the colour out of a shape, for things that have not been mended yet. */
export function drab(shape: BufferGeometry, much = 0.8): BufferGeometry {
  const { color } = shape.attributes;
  for (let i = 0; i < color.count; i++) {
    const [r, g, b] = [color.getX(i), color.getY(i), color.getZ(i)];
    const grey = (r * 0.3 + g * 0.59 + b * 0.11) * 0.7;
    color.setXYZ(i, r + (grey * 1.05 - r) * much, g + (grey - g) * much, b + (grey * 0.92 - b) * much);
  }
  return shape;
}
