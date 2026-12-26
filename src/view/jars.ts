// The jar counter: the glass, the lids, the labels and the bowl. What is in them is drawn with the rest of the jawbreakers.
import {
  BufferGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Vector2, type CanvasTexture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { JARS } from '../config.ts';
import { varietyName } from '../sim/items.ts';
import { BOWL, jarAt } from '../sim/jars.ts';
import type { Atlas } from './atlas.ts';
import { emblem } from './emblem.ts';
import { paint } from './paint.ts';
import { slabs, solid } from './solids.ts';
import { drawing } from './wrappers.ts';

const INK = '#3b1f2b';
const CREAM = '#fff6ea';
const RED = '#c22f4b';
const GLASS = JARS.radius + 0.012;
/** One label, in pixels. */
const LABEL = { w: 384, h: 200 };
const PLATE = { w: 0.21, h: 0.1094 };

/** The sign over the counter, and one for people who come at it from behind. */
export function jarSigns(atlas: Atlas, height: number) {
  const sign = (words: string, small: string) => atlas.picture(900, 230, (g) => {
    g.fillStyle = INK;
    g.fillRect(0, 0, 900, 230);
    g.fillStyle = CREAM;
    g.fillRect(10, 10, 880, 210);
    emblem(g, 'sphere', 110, 115, 78, RED, CREAM);
    emblem(g, 'sphere', 790, 115, 78, RED, CREAM);
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = "700 104px 'Barlow Condensed', sans-serif";
    g.fillText(words, 450, 88, 540);
    g.font = "500 54px 'Barlow Condensed', sans-serif";
    g.fillText(small, 450, 174, 540);
  });
  const over = sign('JAWBREAKERS', 'Do not bite');
  for (const yaw of [0, Math.PI]) atlas.hang(over, JARS.x, height - 0.72, JARS.z - Math.cos(yaw) * -0.012, yaw, 1.5);
  atlas.hang(sign('JAWBREAKERS', 'Jars are round the other side'), JARS.x + 0.28, JARS.counter + JARS.step / 2, JARS.z + 0.292, 0, 1.08);
}

export class Jars {
  readonly group = new Group();
  private said = Array.from({ length: JARS.count + 1 }, () => ({ variety: -1, count: 0, open: false }));
  private labels: CanvasTexture;
  private lids = new Mesh<BufferGeometry, MeshLambertMaterial>(new BufferGeometry(), new MeshLambertMaterial({ vertexColors: true }));

  constructor(ceiling: number) {
    const { x, z, counter, step, pitch, count, height } = JARS;
    const middle = x - 0.25 + pitch * 2;
    this.group.add(new Mesh(slabs([
      [pitch * 5, step, 0.29, middle, counter + step / 2, z + 0.145, '#cfa98a'],
      [1.5, 0.384, 0.02, x, ceiling - 0.72, z, INK],
      [0.012, 0.55, 0.012, x - 0.6, ceiling - 0.27, z, INK], [0.012, 0.55, 0.012, x + 0.6, ceiling - 0.27, z, INK],
    ]), new MeshLambertMaterial({ vertexColors: true })));

    const glass = [...Array(count).keys()].flatMap((jar) => {
      const [jx, jy, jz] = jarAt(jar);
      return [
        solid(new CylinderGeometry(GLASS, GLASS, height, 20, 1, true).translate(jx, jy + height / 2, jz), '#a9d8d4'),
        // Thick at the lip and the foot, which is most of what anybody sees of a clean jar.
        ...[[GLASS * 0.92, GLASS, 0.02, height + 0.01], [GLASS + 0.004, GLASS + 0.004, 0.012, height + 0.02], [GLASS + 0.003, GLASS + 0.003, 0.014, 0.007]]
          .map(([top, foot, tall, up]) => solid(new CylinderGeometry(top, foot, tall, 20, 1, true).translate(jx, jy + up, jz), '#4f9d98')),
      ];
    });
    // Wide and shallow, like a cereal bowl.
    const bowl = new LatheGeometry([[0.045, 0], [0.05, 0.012], [0.1, 0.035], [0.14, 0.085], [0.145, 0.088]].map(([r, y]) => new Vector2(r, y)), 28).translate(...BOWL);
    const clear = new Mesh(mergeGeometries(glass.map((g) => g.toNonIndexed())), new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.3, side: DoubleSide, depthWrite: false }));
    clear.renderOrder = 2;
    this.group.add(clear, new Mesh(solid(bowl, '#fffdf6'), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), this.lids);

    this.labels = paint(LABEL.w * (count + 1), LABEL.h, () => {});
    const plates = this.said.map((_, jar) => {
      const [px, py, pz] = jar === count ? BOWL : jarAt(jar);
      const plate = jar === count
        // The bowl's stands in front of it, like a place card.
        ? new PlaneGeometry(PLATE.w * 1.1, PLATE.h * 1.1).rotateX(-0.35).rotateY(Math.PI).translate(px, py + 0.055, pz - 0.17)
        // The jars' go round the glass.
        : new CylinderGeometry(GLASS + 0.002, GLASS + 0.002, PLATE.h, 10, 1, true, Math.PI - PLATE.w / 2 / GLASS, PLATE.w / GLASS).translate(px, py + 0.07, pz);
      const { uv } = plate.attributes;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (jar + uv.getX(k)) / (count + 1));
      return plate.toNonIndexed();
    });
    const stuck = new Mesh(mergeGeometries(plates), new MeshBasicMaterial({ map: this.labels }));
    stuck.renderOrder = 3;
    this.group.add(stuck);
    this.said.forEach((_, jar) => this.write(jar));
    this.cap();
  }

  /** Writes a jar's label, and puts its lid on or takes it off. The bowl is the one after the last jar. */
  label(jar: number, variety: number, count: number, open: boolean) {
    const said = this.said[jar];
    if (said.variety === variety && said.count === count && said.open === open) return;
    const lid = this.closed(jar);
    this.said[jar] = { variety, count, open };
    this.write(jar);
    if (lid !== this.closed(jar)) this.cap();
  }
  private closed(jar: number) {
    return !this.said[jar].open || this.said[jar].count >= JARS.holds;
  }

  private write(jar: number) {
    const { w, h } = LABEL;
    const { variety, count, open } = this.said[jar];
    const bowl = jar === JARS.count;
    const most = bowl ? JARS.bowl : JARS.holds;
    const full = count >= most;
    const g = (this.labels.image as HTMLCanvasElement).getContext('2d')!;
    g.save();
    g.translate(jar * w, 0);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = full ? '#17685f' : variety < 0 ? '#ecdcc8' : CREAM;
    g.fillRect(0, 0, w, h);
    const ink = (g.fillStyle = full ? CREAM : INK);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const say = (text: string, x: number, y: number, size: number, most_: number, weight = 700) => {
      g.font = `${weight} ${size}px 'Barlow Condensed', sans-serif`;
      g.fillText(text, x, y, most_);
    };
    if (bowl && open) {
      say('Bowl', w / 2, 66, 84, w - 40);
      say('Done its bit', w / 2, 142, 58, w - 40, 500);
    } else if (variety < 0) {
      if (bowl) {
        say(`${JARS.bowl} of one kind`, w / 2, 66, 76, w - 30);
        say('By hand', w / 2, 142, 58, w - 40, 500);
      } else {
        g.globalAlpha = 0.6;
        say(open ? 'Empty' : 'Bowl first', w / 2, h / 2, 76, w - 40);
      }
    } else {
      g.drawImage(drawing(variety), 16, 22, 104, 104);
      say(varietyName(variety), 248, 50, 62, 244);
      say(full ? 'Full' : `${count} of ${most}`, 248, 108, 52, 244, 500);
      g.fillStyle = ink;
      g.globalAlpha = 0.25;
      g.fillRect(20, 156, w - 40, 20);
      g.globalAlpha = 1;
      g.fillRect(20, 156, ((w - 40) * count) / most, 20);
    }
    g.restore();
    this.labels.needsUpdate = true;
  }

  private cap() {
    this.lids.geometry.dispose();
    const lids = [...Array(JARS.count).keys()].filter((jar) => this.closed(jar)).flatMap((jar) => {
      const [x, y, z] = jarAt(jar);
      return [
        solid(new CylinderGeometry(GLASS * 0.95, GLASS * 0.95, 0.03, 20).translate(x, y + JARS.height + 0.03, z), RED),
        solid(new CylinderGeometry(0.016, 0.022, 0.026, 10).translate(x, y + JARS.height + 0.057, z), CREAM),
      ];
    });
    this.lids.geometry = lids.length ? mergeGeometries(lids) : new BufferGeometry();
    this.lids.visible = lids.length > 0;
  }
}
