// Everything in the store that is only there to be looked at: posters, murals, things painted on the floor,
// the bear. Most of it comes in two states, broken and mended. The brands on the posters are real ones from the racks, and never say what sort of candy they are.
import { BufferGeometry, CapsuleGeometry, CylinderGeometry, Float32BufferAttribute, SphereGeometry, TorusGeometry } from 'three';
import { JARS, REGISTER, SHELF, SHELVES, type Fixture, type Repair, type Room } from '../config.ts';
import { rng } from '../sim/items.ts';
import { widthOf } from '../sim/shelf.ts';
import type { Atlas, Picture } from './atlas.ts';
import { drab, slabs, solid, type Slab } from './solids.ts';

type Brush = CanvasRenderingContext2D;
/** What has been mended. */
export type Fixed = ReadonlySet<Repair>;
const INK = '#3b1f2b';
const CREAM = '#fff6ea';
const RED = '#d8485f';
const TEAL = '#2f8f83';
const YELLOW = '#ffd34d';
const SWEETS = ['#e0344f', '#ff9d2e', '#ffd34d', '#4fb06d', '#3b8fd1', '#9a5fc4', '#ff7fa8'];

/** Lettering, no wider than `most`. */
function words(g: Brush, text: string, x: number, y: number, size: number, colour: string, most: number, align: CanvasTextAlign = 'center') {
  g.fillStyle = colour;
  g.font = `700 ${size}px 'Barlow Condensed', sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(text, x, y, most);
}
const disc = (g: Brush, x: number, y: number, rx: number, ry = rx, turn = 0) => {
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
};
function rays(g: Brush, x: number, y: number, far: number, n: number, colour: string) {
  g.fillStyle = colour;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    g.arc(x, y, far, a, a + Math.PI / n);
    g.fill();
  }
}
/** A jagged line that forks, from a point. */
function crack(g: Brush, x: number, y: number, angle: number, length: number, wide: number, random: () => number) {
  while (length > 0 && wide > 0.5) {
    const step = 7 + random() * 15;
    const a = angle + (random() - 0.5) * 2.1;
    g.lineWidth = wide;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo((x += Math.cos(a) * step), (y += Math.sin(a) * step));
    g.stroke();
    if (random() < 0.2) crack(g, x, y, angle + (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.6), length * 0.45, wide * 0.6, random);
    length -= step;
    wide *= 0.94;
  }
}
/** The bear's head and shoulders, about 200 across. */
function bearFace(g: Brush, x: number, y: number, size: number, colour: string, shade: string) {
  g.save();
  g.translate(x, y);
  g.scale(size, size);
  g.fillStyle = colour;
  disc(g, 0, 120, 82, 66);
  for (const side of [-1, 1]) {
    g.fillStyle = colour;
    disc(g, side * 54, -56, 30);
    g.fillStyle = shade;
    disc(g, side * 54, -56, 15);
  }
  g.fillStyle = colour;
  disc(g, 0, 0, 80, 74);
  g.fillStyle = shade;
  disc(g, 0, 26, 34, 26);
  g.fillStyle = INK;
  disc(g, -28, -12, 8, 10);
  disc(g, 28, -12, 8, 10);
  disc(g, 0, 14, 11, 7);
  g.strokeStyle = INK;
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-14, 36);
  g.lineTo(14, 36);
  g.stroke();
  g.restore();
}

// Posters. All 300 by 420.

const POSTER = { w: 300, h: 420 };
type Draw = (g: Brush) => void;
const sheet = (back: string, border: string, draw: Draw): Draw => (g) => {
  g.fillStyle = border;
  g.fillRect(0, 0, 300, 420);
  g.beginPath();
  g.rect(12, 12, 276, 396);
  g.clip();
  g.fillStyle = back;
  g.fillRect(12, 12, 276, 396);
  draw(g);
};
const POSTERS = {
  kaboomel: sheet('#ff9d2e', CREAM, (g) => {
    rays(g, 150, 190, 420, 14, '#ffbe4d');
    g.fillStyle = RED;
    g.beginPath();
    for (let i = 0; i < 24; i++) g.lineTo(150 + Math.cos((i / 12) * Math.PI) * (i % 2 ? 74 : 124), 185 + Math.sin((i / 12) * Math.PI) * (i % 2 ? 66 : 112));
    g.fill();
    words(g, 'KABOOMEL', 150, 188, 62, CREAM, 190);
    words(g, 'NOW 40% LOUDER', 150, 366, 44, INK, 250);
  }),
  oof: sheet('#3b8fd1', CREAM, (g) => {
    words(g, 'OOF', 150, 160, 210, YELLOW, 250);
    words(g, 'You will say it too.', 150, 320, 40, CREAM, 250);
  }),
  wobblox: sheet('#ffe9a8', TEAL, (g) => {
    ['#e0344f', '#3b8fd1', '#4fb06d', '#9a5fc4'].forEach((c, i) => {
      g.save();
      g.translate(150 + [-6, 14, -10, 22][i], 300 - i * 62);
      g.rotate([0.03, -0.09, 0.14, -0.22][i]);
      g.fillStyle = c;
      g.fillRect(-48, -29, 96, 58);
      g.restore();
    });
    words(g, 'WOBBLOX', 150, 48, 52, INK, 250);
    words(g, 'Stands up. Usually.', 150, 374, 36, INK, 250);
  }),
  tectonix: sheet('#4a2c40', CREAM, (g) => {
    [['#e0344f', 0], ['#ff9d2e', 46], ['#ffd34d', 92]].forEach(([c, down]) => {
      g.fillStyle = c as string;
      const y = 170 + (down as number);
      g.beginPath();
      [[0, y], [146, y - 26], [146, y + 16], [0, y + 42]].forEach(([x, z]) => g.lineTo(x, z));
      g.fill();
      g.beginPath();
      [[156, y - 62], [300, y - 88], [300, y - 46], [156, y - 20]].forEach(([x, z]) => g.lineTo(x, z));
      g.fill();
    });
    words(g, 'TECTONIX', 150, 56, 58, CREAM, 250);
    words(g, 'It shifts.', 150, 364, 48, YELLOW, 250);
  }),
  employee: sheet('#8a5a3c', '#5f3a26', (g) => {
    words(g, 'EMPLOYEE OF THE MONTH', 150, 44, 32, YELLOW, 250);
    g.fillStyle = '#cfe8f3';
    g.fillRect(45, 74, 210, 226);
    g.save();
    g.beginPath();
    g.rect(45, 74, 210, 226);
    g.clip();
    bearFace(g, 150, 190, 1, '#e0344f', '#f4788a');
    g.restore();
    g.fillStyle = YELLOW;
    g.fillRect(60, 320, 180, 62);
    words(g, 'GARY, AGAIN', 150, 352, 38, INK, 170);
  }),
  days: sheet(CREAM, TEAL, (g) => {
    words(g, 'THIS STORE HAS GONE', 150, 54, 34, INK, 250);
    g.fillStyle = INK;
    g.fillRect(85, 88, 130, 170);
    words(g, '0', 150, 178, 170, CREAM, 120);
    words(g, 'DAYS WITHOUT', 150, 296, 40, INK, 250);
    words(g, 'AN EARTHQUAKE', 150, 342, 40, RED, 250);
  }),
  hang: sheet('#bfdfd2', CREAM, (g) => {
    g.fillStyle = '#8a5a3c';
    g.fillRect(0, 70, 300, 16);
    g.strokeStyle = '#4fb06d';
    g.lineCap = 'round';
    g.lineWidth = 28;
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(150 + side * 52, 86);
      g.lineTo(150 + side * 40, 210);
      g.stroke();
    }
    bearFace(g, 150, 180, 0.72, '#4fb06d', '#8fd6a5');
    words(g, 'HANG IN THERE', 150, 344, 48, INK, 250);
    words(g, 'It is mostly aftershocks now.', 150, 384, 26, INK, 250);
  }),
  lick: sheet(YELLOW, INK, (g) => {
    g.strokeStyle = RED;
    g.lineWidth = 18;
    g.fillStyle = '#ff7fa8';
    g.beginPath();
    g.roundRect(112, 100, 76, 130, [8, 8, 38, 38]);
    g.fill();
    g.fillStyle = '#d95883';
    g.fillRect(147, 100, 6, 88);
    g.beginPath();
    g.arc(150, 164, 92, 0, Math.PI * 2);
    g.moveTo(85, 99);
    g.lineTo(215, 229);
    g.stroke();
    words(g, 'DO NOT LICK', 150, 306, 54, INK, 250);
    words(g, 'the displays. We can tell.', 150, 356, 32, INK, 250);
  }),
  dentist: sheet(CREAM, '#3b8fd1', (g) => {
    g.fillStyle = '#fff';
    g.strokeStyle = '#3b8fd1';
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(92, 110);
    g.bezierCurveTo(100, 60, 142, 82, 150, 92);
    g.bezierCurveTo(158, 82, 200, 60, 208, 110);
    g.bezierCurveTo(214, 160, 190, 170, 186, 230);
    g.bezierCurveTo(176, 250, 166, 200, 150, 190);
    g.bezierCurveTo(134, 200, 124, 250, 114, 230);
    g.bezierCurveTo(110, 170, 86, 160, 92, 110);
    g.fill();
    g.stroke();
    words(g, '4 OUT OF 5 DENTISTS', 150, 300, 36, INK, 250);
    words(g, 'RAN', 150, 354, 74, RED, 250);
  }),
  missing: sheet('#fffdf6', '#e8dcc8', (g) => {
    words(g, 'MISSING', 150, 58, 76, RED, 250);
    g.fillStyle = '#4b6a74';
    g.beginPath();
    [[70, 150], [130, 150], [146, 194], [226, 214], [232, 244], [70, 244]].forEach(([x, y]) => g.lineTo(x, y));
    g.fill();
    g.fillStyle = INK;
    g.fillRect(66, 244, 170, 12);
    words(g, 'One left shoe', 150, 300, 42, INK, 250);
    words(g, 'Last seen on a foot, aisle 2', 150, 344, 28, INK, 250);
  }),
  hiring: sheet(TEAL, CREAM, (g) => {
    words(g, 'NOW HIRING', 150, 70, 62, CREAM, 250);
    g.strokeStyle = '#e6b98a';
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(196, 112);
    g.lineTo(128, 254);
    g.stroke();
    g.fillStyle = YELLOW;
    g.beginPath();
    [[112, 240], [146, 256], [138, 316], [66, 282]].forEach(([x, y]) => g.lineTo(x, y));
    g.fill();
    words(g, 'Must own broom.', 150, 356, 42, YELLOW, 250);
  }),
  wash: sheet('#fff', '#3b8fd1', (g) => {
    words(g, 'STAFF', 150, 64, 64, '#3b8fd1', 250);
    words(g, 'WASH YOUR', 150, 146, 58, INK, 250);
    words(g, 'HANDS', 150, 208, 74, INK, 250);
    words(g, 'or at least', 150, 276, 32, INK, 250);
    words(g, 'look like you did', 150, 316, 38, RED, 250);
    g.fillStyle = '#9fd0ee';
    for (const [x, y, r] of [[60, 366, 16], [102, 380, 10], [196, 376, 13], [240, 360, 20]]) disc(g, x, y, r);
  }),
};

/** The same picture after a hard life. Only for pictures with no holes in them. */
const faded = (w: number, h: number, draw: Draw, seed: number, torn = 0): Draw => (g) => {
  g.save();
  draw(g);
  g.restore();
  g.save();
  g.globalCompositeOperation = 'saturation';
  g.fillStyle = 'rgb(128 128 128 / 0.8)';
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = '#cfc4b4';
  g.fillRect(0, 0, w, h);
  g.restore();
  // Where it has come off the wall.
  const random = rng(seed);
  for (let i = 0; i < torn; i++) {
    g.save();
    g.translate(random() * w, random() * h);
    flake(g, 40 + random() * h * 0.2, random);
    g.restore();
  }
};
/** A patch where something has come away and the plaster shows. */
function flake(g: Brush, size: number, random: () => number) {
  for (const [scale, colour] of [[1, '#efe8da'], [0.88, '#a99f92']] as const) {
    const wobble = rng(Math.floor(size * 7));
    g.fillStyle = colour;
    g.beginPath();
    for (let i = 0; i < 15; i++) {
      const r = size * scale * (0.6 + wobble() * 0.4);
      g.lineTo(Math.cos((i / 15) * Math.PI * 2) * r * 1.25, Math.sin((i / 15) * Math.PI * 2) * r);
    }
    g.fill();
  }
  g.save();
  g.clip();
  g.fillStyle = '#9b6a58';
  const [w, h] = [size * 0.42, size * 0.17];
  for (let row = -6; row < 6; row++) for (let c = -4; c < 4; c++) if (random() < 0.45) g.fillRect((c + (row % 2 ? 0.5 : 0)) * w * 1.1, row * h * 1.2, w, h);
  g.restore();
}
const peeling = (seed: number): Draw => (g) => {
  g.translate(200, 200);
  flake(g, 150, rng(seed));
};

// The big ones

/** The front of the store on a better day. */
const welcome: Draw = (g) => {
  g.fillStyle = '#ffcf8f';
  g.fillRect(0, 0, 1000, 480);
  rays(g, 500, 400, 760, 18, '#ffdca8');
  g.fillStyle = '#ff9d6b';
  disc(g, 500, 400, 170);
  const hills: [string, number, number, number, number][] = [
    ['#ff9fbb', 180, 470, 300, 170], ['#c58fe0', 800, 480, 330, 190], ['#7fcfae', 480, 540, 420, 160], ['#5bb48f', 80, 560, 300, 150], ['#ff7fa8', 930, 560, 260, 150],
  ];
  for (const [c, x, y, rx, ry] of hills) {
    g.fillStyle = c;
    disc(g, x, y, rx, ry);
  }
  // Lollipop trees.
  [[120, 330, 52], [250, 380, 36], [760, 330, 46], [880, 360, 60]].forEach(([x, y, r], i) => {
    g.fillStyle = CREAM;
    g.fillRect(x - 5, y, 10, 150);
    for (let ring = 0; ring < 4; ring++) {
      g.fillStyle = ring % 2 ? CREAM : SWEETS[(i * 2) % 7];
      disc(g, x, y, r * (1 - ring * 0.25));
    }
  });
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.lineWidth = 18;
  g.font = "700 150px 'Barlow Condensed', sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeText('AFTERSHOCK', 500, 130, 900);
  words(g, 'AFTERSHOCK', 500, 130, 150, YELLOW, 900);
  g.lineWidth = 12;
  g.font = "700 76px 'Barlow Condensed', sans-serif";
  g.strokeText('CANDY CO.', 500, 240, 900);
  words(g, 'CANDY CO.', 500, 240, 76, CREAM, 900);
};
/** What the ground has been up to. */
const wiggle: Draw = (g) => {
  g.fillStyle = '#f4efe0';
  g.fillRect(0, 0, 900, 360);
  g.strokeStyle = '#d9cfb6';
  g.lineWidth = 2;
  for (let x = 0; x < 900; x += 30) g.strokeRect(x, -5, 30, 370);
  for (let y = 0; y < 360; y += 30) g.strokeRect(-5, y, 910, 30);
  const random = rng(4);
  g.strokeStyle = RED;
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.beginPath();
  for (let x = 20; x < 880; x += 7) {
    const big = 6 + 120 * Math.exp(-(((x - 610) / 60) ** 2)) + 34 * Math.exp(-(((x - 770) / 26) ** 2));
    g.lineTo(x, 212 + (random() - 0.5) * 2 * big);
  }
  g.stroke();
  words(g, 'HOW TUESDAY WENT', 34, 50, 64, INK, 520, 'left');
  words(g, 'fine', 130, 160, 40, TEAL, 200);
  words(g, 'also fine', 330, 160, 40, TEAL, 200);
  words(g, 'not fine', 610, 62, 46, RED, 200);
  words(g, 'oh come on', 795, 140, 36, RED, 150);
};
const outside: Draw = (g) => {
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 720, 460);
  g.beginPath();
  g.rect(22, 22, 676, 416);
  g.clip();
  const sky = g.createLinearGradient(0, 0, 0, 460);
  sky.addColorStop(0, '#8fd0ee');
  sky.addColorStop(1, '#fdebc8');
  g.fillStyle = sky;
  g.fillRect(0, 0, 720, 460);
  const block = (x: number, w: number, h: number, colour: string, lean: number) => {
    g.save();
    g.translate(x, 350);
    g.rotate(lean);
    g.fillStyle = colour;
    g.fillRect(0, -h, w, h + 20);
    g.fillStyle = '#fff3c9';
    for (let row = 0; row < h / 46 - 1; row++) for (let c = 0; c < w / 40 - 1; c++) if ((row * 3 + c * 5) % 4) g.fillRect(16 + c * 38, 16 - h + row * 44, 18, 24);
    g.restore();
  };
  block(50, 120, 220, '#d99a86', 0.03);
  block(190, 100, 150, '#a7b8c9', -0.05);
  block(330, 140, 260, '#c9a7b8', 0.07);
  block(510, 130, 180, '#e3bf83', -0.03);
  g.fillStyle = '#8b8f96';
  g.fillRect(0, 350, 720, 110);
  g.fillStyle = '#f4efe0';
  for (let x = 30; x < 720; x += 110) g.fillRect(x, 402, 60, 8);
  g.strokeStyle = '#4b6a74';
  g.lineWidth = 10;
  g.beginPath();
  g.moveTo(270, 430);
  g.lineTo(330, 170);
  g.quadraticCurveTo(340, 140, 385, 152);
  g.stroke();
  g.fillStyle = YELLOW;
  disc(g, 392, 160, 16, 12);
  g.strokeStyle = CREAM;
  g.lineWidth = 14;
  g.strokeRect(22, 22, 676, 416);
  g.beginPath();
  g.moveTo(360, 22);
  g.lineTo(360, 438);
  g.stroke();
};
/** A plank with a nail in each end. */
function plank(g: Brush, x: number, y: number, long: number, wide: number, turn: number, colour: string) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.fillStyle = 'rgb(59 31 43 / 0.45)';
  g.fillRect(-long / 2, -wide / 2 + 6, long, wide);
  g.fillStyle = colour;
  g.fillRect(-long / 2, -wide / 2, long, wide);
  g.fillStyle = 'rgb(59 31 43 / 0.25)';
  g.fillRect(-long / 2, -wide * 0.12, long, 3);
  g.fillStyle = INK;
  for (const end of [-1, 1]) disc(g, end * (long / 2 - 16), 0, 5);
  g.restore();
}
const boarded: Draw = (g) => {
  g.fillStyle = '#8f867b';
  g.fillRect(0, 0, 720, 460);
  g.fillStyle = '#2b2630';
  g.fillRect(22, 22, 676, 416);
  // What is left of the glass.
  g.fillStyle = '#8fb4c2';
  for (const [x, y, u, v, w, z] of [[22, 22, 190, 22, 22, 150], [698, 438, 560, 438, 698, 300], [22, 438, 22, 330, 110, 438], [698, 22, 640, 22, 698, 120]]) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.lineTo(w, z);
    g.fill();
  }
  ([[360, 90, 730, 84, 0.05, '#b08a63'], [350, 208, 740, 80, -0.09, '#9c7852'], [365, 320, 730, 84, 0.07, '#b89670'], [350, 408, 700, 62, -0.02, '#a17d57']] as const)
    .forEach(([x, y, long, wide, turn, colour]) => plank(g, x, y, long, wide, turn, colour));
  words(g, 'BACK SOON', 350, 212, 58, CREAM, 500);
};
const door = (fixed: boolean): Draw => (g) => {
  g.fillStyle = fixed ? '#7d4a3c' : '#5b4640';
  g.fillRect(0, 0, 520, 640);
  g.fillStyle = fixed ? '#1e7a4a' : '#4c5650';
  g.fillRect(170, 14, 180, 66);
  words(g, 'EXIT', 260, 50, 60, fixed ? '#d9ffe6' : '#8d968f', 160);
  if (!fixed) {
    g.fillStyle = '#231d27';
    g.fillRect(24, 94, 472, 546);
  }
  for (const x of [24, 268]) {
    g.save();
    if (!fixed) {
      g.beginPath();
      g.rect(24, 94, 472, 546);
      g.clip();
      g.translate(x + 114, 640);
      g.rotate(x === 24 ? -0.03 : 0.17);
      g.translate(-x - 114, -640);
    }
    g.fillStyle = fixed ? RED : '#94726f';
    g.fillRect(x, 94, 228, 546);
    const glass = g.createLinearGradient(x, 120, x + 180, 420);
    glass.addColorStop(0, fixed ? '#bfe5f4' : '#8fa3aa');
    glass.addColorStop(0.5, fixed ? '#e9f8ff' : '#a9b8bc');
    glass.addColorStop(1, fixed ? '#a9d6ea' : '#8a9ca3');
    g.fillStyle = glass;
    g.fillRect(x + 26, 122, 176, 330);
    g.fillStyle = fixed ? YELLOW : '#a89a70';
    g.fillRect(x === 24 ? 226 : 276, 480, 16, 80);
    if (!fixed) {
      g.strokeStyle = 'rgb(59 45 55 / 0.8)';
      const random = rng(5 + x);
      for (let i = 0; i < 7; i++) crack(g, x + 120, 300, (i / 7) * Math.PI * 2 + 0.3, 120, 4, random);
    }
    g.restore();
  }
  if (!fixed) {
    plank(g, 260, 390, 540, 58, 0.3, '#b08a63');
    plank(g, 260, 400, 540, 58, -0.26, '#9c7852');
  }
  g.save();
  g.translate(138, 268);
  g.rotate(-0.09);
  g.fillStyle = CREAM;
  g.fillRect(-78, -52, 156, 104);
  words(g, fixed ? 'OPEN' : 'SORRY,', 0, -22, 40, INK, 140);
  words(g, fixed ? 'mind the bear' : "WE'RE SHAKEN", 0, 20, 36, RED, 140);
  g.restore();
};
/** Glass tubes spelling something out, with the electricity on or off. */
const neon = (on: boolean): Draw => (g) => {
  g.fillStyle = on ? '#33203f' : '#57505a';
  g.beginPath();
  g.roundRect(0, 0, 900, 420, 40);
  g.fill();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = g.lineCap = 'round';
  const tube = (colour: string, draw: () => void) => {
    for (const [wide, paint, glow] of on ? ([[11, colour, 44], [11, colour, 18], [4, '#fff', 0]] as const) : ([[10, '#8a838c', 0], [3, '#a9a3ab', 0]] as const)) {
      g.lineWidth = wide;
      g.strokeStyle = paint;
      g.shadowColor = colour;
      g.shadowBlur = glow;
      draw();
    }
    g.shadowBlur = 0;
  };
  tube('#ff4fa0', () => {
    g.font = "700 210px 'Barlow Condensed', sans-serif";
    'CANDY'.split('').forEach((letter, i) => {
      g.save();
      g.translate(170 + i * 118, 160 + (on || i !== 3 ? 0 : 34));
      if (!on && i === 3) g.rotate(0.5);
      g.strokeText(letter, 0, 0);
      g.restore();
    });
  });
  tube('#38e0ff', () => {
    g.font = "700 88px 'Barlow Condensed', sans-serif";
    g.strokeText('OPEN, MOSTLY', 406, 330, 620);
  });
  // A lollipop.
  tube('#ffd34d', () => {
    g.beginPath();
    for (let a = 0; a < Math.PI * 5; a += 0.15) g.lineTo(790 + Math.cos(a) * (8 + a * 4), 150 + Math.sin(a) * (8 + a * 4));
    g.moveTo(790, 226);
    g.lineTo(790, 370);
    g.stroke();
  });
};
/** What is left of the floor lights before anybody gets to them. */
const deadTiles: Draw = (g) => {
  const random = rng(9);
  for (let x = 0; x < 6; x++) for (let y = 0; y < 5; y++) {
    const n = 58 + random() * 34;
    g.fillStyle = `rgb(${n + 8} ${n} ${n + 10})`;
    g.fillRect(x * 100 + 4, y * 100 + 4, 92, 92);
    if (random() > 0.45) continue;
    g.strokeStyle = 'rgb(20 14 22 / 0.8)';
    for (let i = 0; i < 3; i++) crack(g, x * 100 + 50, y * 100 + 50, random() * 6.3, 44, 4, random);
  }
};
const clock: Draw = (g) => {
  g.fillStyle = INK;
  disc(g, 110, 110, 108);
  g.fillStyle = CREAM;
  disc(g, 110, 110, 94);
  g.strokeStyle = INK;
  g.lineCap = 'round';
  const hand = (turn: number, from: number, to: number, wide: number) => {
    g.lineWidth = wide;
    g.beginPath();
    g.moveTo(110 + Math.sin(turn) * from, 110 - Math.cos(turn) * from);
    g.lineTo(110 + Math.sin(turn) * to, 110 - Math.cos(turn) * to);
    g.stroke();
  };
  for (let i = 0; i < 12; i++) hand((i / 12) * Math.PI * 2, 76, 84, 7);
  hand(1.32, 0, 46, 11);
  hand(2.93, 0, 70, 8);
};
const board = (w: number, h: number, back: string, top: string, below = ''): Draw => (g) => {
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  words(g, top, w / 2, below ? h * 0.36 : h * 0.54, below ? h * 0.52 : h * 0.8, CREAM, w - 28);
  if (below) words(g, below, w / 2, h * 0.76, h * 0.32, YELLOW, w - 28);
};

// On the floor

const rug: Draw = (g) => {
  const bands = [RED, CREAM, TEAL, CREAM, YELLOW];
  bands.forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath();
    g.roundRect(i * 18, i * 18, 560 - i * 36, 340 - i * 36, 60 - i * 9);
    g.fill();
  });
  words(g, 'WIPE YOUR FEET', 280, 146, 74, INK, 380);
  words(g, 'look where you put them', 280, 212, 42, INK, 380);
};
const spill: Draw = (g) => {
  g.fillStyle = 'rgb(214 72 128 / 0.55)';
  for (const [x, y, rx, ry] of [[170, 150, 130, 84], [260, 200, 90, 60], [80, 200, 60, 40], [300, 90, 40, 26], [340, 250, 26, 18], [40, 90, 18, 14]]) disc(g, x, y, rx, ry, 0.2);
  g.fillStyle = 'rgb(255 255 255 / 0.5)';
  disc(g, 130, 118, 40, 12, -0.3);
  disc(g, 262, 182, 22, 7, -0.3);
};
const cracked = (seed: number): Draw => (g) => {
  const random = rng(seed);
  g.lineCap = 'round';
  g.strokeStyle = 'rgb(112 74 60 / 0.8)';
  for (let i = 0; i < 6; i++) crack(g, 200, 200, i * 1.05 + random() * 0.8, 120 + random() * 160, 5.5, random);
};
// On the ceiling

export const lamp = (on: boolean): Draw => (g) => {
  g.fillStyle = on ? '#d8c3a8' : '#a39789';
  g.fillRect(0, 0, 320, 160);
  g.fillStyle = on ? '#fffef6' : '#7c766f';
  g.fillRect(12, 12, 296, 136);
  g.fillStyle = on ? '#e9e4d2' : '#69635d';
  for (const x of [84, 158, 232]) g.fillRect(x, 12, 4, 136);
};
/** Where a panel used to be. */
const hole: Draw = (g) => {
  g.fillStyle = '#4a3540';
  g.fillRect(0, 0, 160, 160);
  g.lineWidth = 7;
  ['#d8485f', '#ffd34d', '#3b8fd1'].forEach((c, i) => {
    g.strokeStyle = c;
    g.beginPath();
    g.moveTo(20 + i * 30, 0);
    g.bezierCurveTo(60 + i * 40, 60, 10 + i * 30, 90, 70 + i * 34, 160);
    g.stroke();
  });
};

const hopscotch: Draw = (g) => {
  g.lineWidth = 9;
  const box = (n: string, x: number, y: number, i: number) => {
    g.strokeStyle = SWEETS[i % 7];
    g.strokeRect(x, y, 100, 100);
    words(g, n, x + 50, y + 54, 78, SWEETS[i % 7], 80);
  };
  box('1', 65, 608, 0);
  box('2', 65, 508, 1);
  box('3', 15, 408, 2);
  box('4', 115, 408, 3);
  box('5', 65, 308, 4);
  box('6', 15, 208, 5);
  box('7', 115, 208, 6);
  words(g, 'OW', 115, 130, 110, RED, 200);
};

const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const NORTH = Math.PI;

/** Puts all of it up. */
export function decorate(atlas: Atlas, { halfX, halfZ, wallHeight, fixtures }: Room, fixed: Fixed) {
  const signs = fixed.has('signs');
  const crooked = signs ? 1 : 2.6;
  const p = Object.fromEntries(Object.entries(POSTERS).map(([name, draw], i) => [name, atlas.picture(POSTER.w, POSTER.h, signs ? draw : faded(POSTER.w, POSTER.h, draw, i))])) as Record<keyof typeof POSTERS, Picture>;
  const [cracksA, cracksB, cracksC] = [3, 8, 21].map((seed) => atlas.picture(400, 400, cracked(seed)));
  const [peelA, peelB] = [5, 13].map((seed) => atlas.picture(400, 400, peeling(seed)));
  const time = atlas.picture(220, 220, clock);
  const [n, s, e, w] = [-halfZ + 0.012, halfZ - 0.012, halfX - 0.012, -halfX + 0.012];
  const north = (a: Picture, x: number, y: number, width: number, tilt = 0) => atlas.hang(a, x, y, n, 0, width, tilt * crooked);
  const south = (a: Picture, x: number, y: number, width: number, tilt = 0) => atlas.hang(a, x, y, s, NORTH, width, tilt * crooked);
  const east = (a: Picture, z: number, y: number, width: number, tilt = 0) => atlas.hang(a, e, y, z, WEST, width, tilt * crooked);
  const west = (a: Picture, z: number, y: number, width: number, tilt = 0) => atlas.hang(a, w, y, z, EAST, width, tilt * crooked);

  // Where the paint has gone. Behind everything else.
  if (!fixed.has('paint')) {
    for (const [x, y, w] of [[-5.6, 2.3, 1.3], [1.9, 1.9, 1.5], [7.1, 1.2, 1.2], [9.2, 1.9, 1.4]]) north(peelA, x, y, w);
    for (const [z, y, w] of [[-3.4, 2.3, 1.3], [2.8, 1.7, 1.5], [7, 2, 1.7], [-7.3, 1, 1.2]]) west(peelB, z, y, w, 0.6);
    for (const [x, y, w] of [[-8, 1.5, 1.8], [-5.4, 2.3, 1.2], [-2, 1.4, 1.2], [5.6, 2, 1]]) south(peelB, x, y, w, 0.3);
    for (const [z, y, w] of [[-7.4, 2.1, 1.3], [-2.9, 2.3, 1.2], [6.9, 1.6, 1.6], [2.9, 2, 1.2]]) east(peelA, z, y, w, 0.5);
    for (const [z, y] of [[4.9, 1.1], [7.3, 2.1]]) atlas.hang(peelA, 5.913, y, z, WEST, 1.2);
    south(cracksA, -7.6, 1.7, 1.9);
    north(cracksB, 9.3, 1.9, 1.6);
    east(cracksC, 6.7, 1.7, 1.7);
  }
  // North, from the left. A wall sticks out at x -1.4.
  north(p.kaboomel, -9.1, 1.45, 0.95, 0.04);
  north(p.dentist, -3.4, 1.5, 0.9, -0.05);
  north(atlas.picture(720, 460, fixed.has('window') ? outside : boarded), 0, 1.6, 2.1);
  north(p.wobblox, 6.1, 1.5, 0.95, -0.11);
  north(p.hang, 8.2, 1.45, 0.9);
  // West.
  west(p.oof, -6.7, 1.5, 1, 0.03);
  west(atlas.picture(1000, 480, fixed.has('mural') ? welcome : faded(1000, 480, welcome, 6, 9)), 0.15, 1.6, 2.9);
  west(p.missing, 7.05, 1.4, 0.8, 0.07);
  // South, either side of the register.
  south(p.tectonix, -9, 1.45, 0.95, -0.03);
  south(p.employee, -3.4, 1.5, 0.85, 0.08);
  south(time, -1.3, 2.05, 0.5, 0.2);
  south(atlas.picture(520, 640, door(fixed.has('door'))), 4.2, 1.2, 1.94);
  south(p.days, 2.6, 1.6, 0.8);
  south(atlas.picture(540, 128, board(540, 128, signs ? '#4b6a74' : DULL, signs ? 'REGISTER' : 'REG STER')), REGISTER.x, 2.05, 1.7, signs ? 0 : 0.04);
  // East, and the stockroom behind it.
  east(p.lick, -7.2, 1.45, 0.95, 0.05);
  east(atlas.picture(900, 360, wiggle), -0.75, 1.75, 2.9);
  east(p.wash, 2.4, 1.45, 0.85);
  // The inside walls, both sides.
  atlas.hang(p.hiring, -1.315, 1.5, -6.6, EAST, 0.9, -0.04);
  atlas.hang(p.tectonix, -1.485, 1.5, -6.2, WEST, 0.9, 0.05);
  atlas.hang(p.oof, 7.215, 1.5, -7.2, WEST, 0.85, 0.06);
  atlas.hang(p.days, 7.385, 1.5, -7.2, EAST, 0.85);
  atlas.hang(p.kaboomel, 7.4, 1.5, 1.115, NORTH, 0.9, 0.05);
  atlas.hang(p.lick, 8, 1.5, 1.285, 0, 0.8);
  atlas.hang(atlas.picture(420, 128, board(420, 128, signs ? RED : DULL, signs ? 'STOCKROOM' : 'STOCK OOM', 'staff and bears only')), 5.915, 2.2, 2, WEST, 1.3, signs ? -0.05 : -0.3);
  atlas.hang(atlas.picture(900, 420, neon(fixed.has('neon'))), 5.905, 1.7, 6.1, WEST, 2.7, fixed.has('neon') ? 0 : -0.07);

  // The ends of the aisles. An island is two lines of racks with their backs together.
  const ends: [Picture, number, number, number][] = [
    [p.oof, -7.4, -1.34, 0], [p.wobblox, -7.4, -5.46, NORTH], [p.hang, -4.7, -1.34, 0], [p.days, -4.7, -5.46, NORTH],
    [p.lick, -3.455, 2.7, EAST], [p.kaboomel, -6.545, 2.7, WEST], [p.hiring, 3.63, -4.6, EAST], [p.employee, 1.57, -4.6, WEST],
    [p.tectonix, 6.4, -2.57, 0], [p.dentist, 6.4, -4.63, NORTH],
  ];
  for (const [a, x, z, yaw] of ends) atlas.hang(a, x + Math.sin(yaw) * 0.006, 1.35, z + Math.cos(yaw) * 0.006, yaw, 0.52);
  AISLES.forEach(({ x, z, yaw, back }, i) => {
    const a = atlas.picture(400, 128, board(400, 128, signs ? back : DULL, signs ? `AISLE ${i + 1}` : ['A SLE 1', 'AI LE 2', 'AISL', 'AISLE ?', 'ISLE 5'][i], ['floor', 'more floor', 'also floor', 'floor, but further', 'you guessed it'][i]));
    for (const side of [0, Math.PI]) atlas.hang(a, x + Math.sin(yaw + side) * 0.022, SIGN, z + Math.cos(yaw + side) * 0.022, yaw + side, 1.1, (side ? -1 : 1) * (signs ? 0 : LEAN[i]));
  });
  const bear = fixtures.find((f) => f.look === 'bear')!;
  atlas.hang(atlas.picture(420, 128, board(420, 128, INK, 'GARY', PLAQUES[partsOf(fixed)])), bear.x, 0.19, bear.z + bear.halfZ + 0.006, 0, 0.9);

  const light = atlas.picture(320, 160, lamp(fixed.has('lights')));
  for (const [x, z] of LAMPS) atlas.raise(light, x, wallHeight - 0.01, z, (x + 8 + z) % 3 === 0 ? (fixed.has('lights') ? 0 : 0.2) : 0, 2);
  const gone = atlas.picture(160, 160, hole);
  if (!fixed.has('ceiling')) for (const [x, z] of HOLES) atlas.raise(gone, x, wallHeight - 0.01, z, 0, 1);

  atlas.lay(atlas.picture(560, 340, rug), 0, 6.1, 0, 1.7);
  atlas.lay(atlas.picture(230, 720, hopscotch), 3.5, -1.6, 0.35, 0.85);
  if (!fixed.has('floor')) {
    atlas.lay(atlas.picture(380, 290, spill), -8.7, 0.4, 0.4, 1.4);
    for (const [a, x, z, yaw, w] of [
      [cracksA, 0.9, 3.4, 0.4, 2.6], [cracksB, -2.6, -3.2, 2, 2.8], [cracksC, 8.2, -2, 1, 2.6], [cracksC, 8, 4.4, 2.6, 2.4],
      [cracksB, -5.6, 5, 0.9, 2.8], [cracksA, 4.6, 3.4, 2.2, 2.4], [cracksC, -8.4, 3.6, 0.2, 2.6], [cracksA, 1.5, -6.2, 1.2, 2.6], [cracksB, 5, -6.2, 2.9, 2.4],
    ] as const) atlas.lay(a, x, z, yaw, w);
  }
  if (!fixed.has('disco')) atlas.lay(atlas.picture(600, 500, deadTiles), DISCO.x, DISCO.z, 0, DISCO.halfX * 2, 0.0035);
}
/** Where the ceiling lights are, and where the ceiling is not. */
export const LAMPS = [-8, -4, 0, 4, 8].flatMap((x) => [-5.5, -1.5, 2.5, 6.5].map((z) => [x, z] as const));
const HOLES = [[-5.5, 0.5], [1.5, -3.5], [2.5, 4.5], [-1.5, -6.5], [7.5, -0.5], [-8.5, -3.5], [-1.5, 4.5], [4.5, -3.5], [8.5, 4.5], [-6.5, 4.5]] as const;
export const DISCO = { x: 0, z: 0.45, halfX: 1.5, halfZ: 1.25, /** Towards the front, so that it is not in Gary's picture. */ ball: 1.35 };
const DULL = '#8b827c';
const LEAN = [0.16, -0.12, 0.2, -0.17, 0.13];
const PLAQUES = ['Some assembly required.', 'Do not mention his head.', 'So close.', 'He saw everything.'];
const partsOf = (fixed: Fixed) => (['gary1', 'gary2', 'gary3'] as const).filter((id) => fixed.has(id)).length;

/** Boards standing on the ends of the islands. */
const AISLES = [
  { x: -7.4, z: -2, yaw: 0, back: RED }, { x: -4.7, z: -2, yaw: 0, back: TEAL }, { x: -4.2, z: 2.7, yaw: EAST, back: '#9a5fc4' },
  { x: 3, z: -4.6, yaw: EAST, back: '#3b8fd1' }, { x: 6.4, z: -3.1, yaw: 0, back: '#c2722c' },
];
const SIGN = SHELF.height + 0.34;

// Solid things

const ball = (r: number, x: number, y: number, z: number, colour: string, sy = 1, sz = 1, fine = 14) =>
  solid(new SphereGeometry(r, fine, Math.ceil(fine * 0.7)).scale(1, sy, sz).translate(x, y, z), colour);
const post = (r: number, height: number, x: number, bottom: number, z: number, colour: string, top = r) =>
  solid(new CylinderGeometry(top, r, height, 14).translate(x, bottom + height / 2, z), colour);

/** Where the top of Gary's head is, once it is on, and how much he leans. */
export const CROWN = { y: 2.12, lean: -0.03 };
/** Gary. Stands on a box, looking south at whoever has just come in, once somebody has stood him up. */
function gary(f: Fixture, parts: number): BufferGeometry[] {
  const red = '#e0344f';
  const pale = '#f4788a';
  const up = 0.4;
  const limb = (x: number, y: number, z: number, long: number, r: number, turn: number, tip: number) =>
    solid(new CapsuleGeometry(r, long, 4, 12).rotateX(tip).rotateZ(turn).translate(x, y, z), red);
  // Everything is made about its own middle, and then put where it is lying.
  const head = [
    ball(0.36, 0, 0, 0, red, 0.92, 0.9, 20), ball(0.16, 0, -0.08, 0.27, pale, 0.78, 0.7), ball(0.045, 0, -0.02, 0.38, INK),
    ball(0.04, -0.13, 0.08, 0.285, INK, 1.2), ball(0.04, 0.13, 0.08, 0.285, INK, 1.2),
    ...[-1, 1].flatMap((side) => [ball(0.14, side * 0.27, 0.3, 0, red, 1, 0.7), ball(0.075, side * 0.27, 0.3, 0.07, pale, 1, 0.6)]),
  ];
  const body = [ball(0.42, 0, 0, 0, red, 1.18, 0.86, 20), ball(0.28, 0, -0.04, 0.205, pale, 1.2, 0.72, 24)];
  const legs = [limb(-0.2, up + 0.18, 0.12, 0.12, 0.17, 0, 0.9), limb(0.2, up + 0.18, 0.12, 0.12, 0.17, 0, 0.9)];
  // One arm up, because he is friendly. The other holds on to something.
  const arms = [limb(-0.44, up + 1.12, 0.05, 0.24, 0.115, 0.7, 0), limb(0.42, up + 0.82, 0.14, 0.2, 0.115, 0.5, -0.5)];
  const all: BufferGeometry[] = [];
  if (!parts) {
    // Face down on his own box, with his head beside him looking the other way.
    all.push(
      ...body.map((g) => g.rotateX(Math.PI / 2).rotateY(0.35).translate(-0.22, up + 0.35, -0.02)),
      ...head.map((g) => g.rotateX(1.1).rotateZ(-0.35).rotateY(-0.5).translate(0.36, up + 0.36, 0.12)),
      limb(-0.42, up + 0.14, 0.36, 0.14, 0.15, 1.5, 0), limb(-0.05, up + 0.13, 0.42, 0.14, 0.15, 1.35, 0.2),
      limb(-0.2, up + 0.8, -0.04, 0.24, 0.115, 1.45, 0.3), limb(0.3, up + 0.12, -0.34, 0.24, 0.115, 1.5, 0),
    );
  } else {
    all.push(...legs, ...body.map((g) => g.translate(0, up + 0.72, 0)));
    if (parts > 1) all.push(...arms);
    // At his feet, looking up at where it used to be.
    if (parts < 3) all.push(...head.map((g) => g.scale(0.97, 0.97, 0.97).rotateX(-0.35).rotateZ(0.25).translate(0.12, up + 0.3, 0.5)));
    else all.push(...head.map((g) => g.translate(0, up + 1.42, 0)));
    if (parts === 1) all.push(limb(-0.44, up + 0.12, 0.34, 0.2, 0.11, 0.2, 1.4), limb(0.5, up + 0.12, -0.2, 0.2, 0.11, 0, 1.4));
  }
  return [
    ...all.map((g) => g.rotateZ(parts ? CROWN.lean : 0).translate(f.x, 0, f.z)),
    slabs([[f.halfX * 2, 0.36, f.halfZ * 2, f.x, 0.18, f.z, CREAM], [f.halfX * 2 - 0.08, 0.05, f.halfZ * 2 - 0.08, f.x, 0.385, f.z, RED]]),
  ];
}
/** The radio on the first counter, and what became of it. */
function radio(f: Fixture, fixed: boolean): BufferGeometry[] {
  const [w, h, d] = [0.46, 0.26, 0.16];
  const parts = [
    slabs([
      [w, h, d, 0, h / 2, 0, RED], [w - 0.04, 0.03, d + 0.01, 0, h - 0.03, 0, CREAM], [w * 0.3, 0.05, 0.02, 0, h * 0.62, d / 2, YELLOW],
      [w * 0.3, 0.05, 0.02, 0, h * 0.62, -d / 2, YELLOW], [0.012, 0.3, 0.012, w * 0.42, h + 0.14, 0, '#5f6a70'],
    ]),
    ...[-1, 1].flatMap((side) => [-1, 1].flatMap((face) => [
      solid(new CylinderGeometry(0.082, 0.082, 0.02, 20).rotateX(Math.PI / 2).translate(side * 0.14, 0.11, (face * d) / 2), INK),
      solid(new CylinderGeometry(0.035, 0.035, 0.03, 14).rotateX(Math.PI / 2).translate(side * 0.14, 0.11, (face * d) / 2), CREAM),
    ])),
  ];
  // Turned to where people come in. A broken one is on its back.
  return parts.map((g) => (fixed ? g.rotateY(0.5) : drab(g.rotateZ(0.22).rotateX(-1.25).rotateY(0.9).translate(0, 0.1, 0), 0.7)).translate(f.x, f.height, f.z));
}
function gumballs(f: Fixture, n: number, random: () => number, full: boolean): BufferGeometry[] {
  const colour = [RED, TEAL, '#3b8fd1'][n % 3];
  const parts = [
    post(0.2, 0.06, f.x, 0, f.z, INK), post(0.05, 0.5, f.x, 0.06, f.z, '#4b6a74'), post(0.13, 0.26, f.x, 0.56, f.z, colour, 0.17),
    ball(0.2, f.x, 1.0, f.z, '#dff1f5'), post(0.13, 0.06, f.x, 1.17, f.z, colour, 0.09), ball(0.04, f.x, 1.26, f.z, colour),
    slabs([[0.09, 0.1, 0.05, f.x, 0.7, f.z - 0.15, CREAM]]),
  ];
  if (!full) return parts.map((g) => drab(g.translate(-f.x, 0, -f.z).rotateZ([0.09, -0.12, 0.07][n % 3]).translate(f.x, 0, f.z)));
  // Only the ones against the glass can be seen.
  for (let i = 0; i < 100; i++) {
    const down = -0.9 + random() * 1.15;
    const turn = random() * Math.PI * 2;
    const out = Math.sqrt(Math.max(0, 1 - down * down)) * 0.176;
    parts.push(ball(0.034, f.x + Math.cos(turn) * out, 1.0 + down * 0.176, f.z + Math.sin(turn) * out, SWEETS[Math.floor(random() * 7)], 1, 1, 6));
  }
  return parts;
}
function barrel(f: Fixture, random: () => number): BufferGeometry[] {
  const parts = [post(0.26, 0.38, f.x, 0, f.z, '#a8693f', 0.31), post(0.31, 0.38, f.x, 0.38, f.z, '#a8693f', 0.26)];
  for (const [y, r] of [[0.12, 0.285], [0.38, 0.315], [0.64, 0.285]]) parts.push(post(r, 0.04, f.x, y - 0.02, f.z, '#5f6a70'));
  // Too big for any basket, and stuck together for years.
  for (let i = 0; i < 22; i++) {
    const turn = i * 2.4;
    const out = Math.sqrt(i / 22) * 0.21;
    parts.push(ball(0.075, f.x + Math.cos(turn) * out, 0.86 - out * 0.45, f.z + Math.sin(turn) * out, SWEETS[Math.floor(random() * 7)], 1, 1, 9));
  }
  return parts;
}
function lollipop(f: Fixture, n: number): BufferGeometry[] {
  const [a, b] = [[RED, CREAM], ['#9a5fc4', YELLOW], [TEAL, CREAM]][n % 3];
  // Turned towards the middle of the store.
  const yaw = Math.atan2(-f.x, -f.z);
  const parts: BufferGeometry[] = [solid(new CylinderGeometry(0.42, 0.42, 0.1, 28).rotateX(Math.PI / 2), a)];
  for (let i = 0; i < 3; i++) parts.push(solid(new TorusGeometry(0.1 + i * 0.12, 0.028, 6, 28).scale(1, 1, 2.1), b));
  return [
    ...parts.map((g) => g.rotateZ(0.05).rotateY(yaw).translate(f.x, 1.78, f.z)),
    post(0.03, 1.4, f.x, 0, f.z, CREAM), post(0.24, 0.1, f.x, 0, f.z, b, 0.2),
  ];
}
/** Jars along the top. One has gone over. */
function jars(f: Fixture, random: () => number, skip: number): BufferGeometry[] {
  const long = f.halfX > f.halfZ;
  const parts: BufferGeometry[] = [];
  const n = Math.floor((long ? f.halfX : f.halfZ) * 3.4);
  const fallen = Math.floor(random() * n);
  for (let i = 0; i < n; i++) {
    const colour = SWEETS[Math.floor(random() * 7)];
    const along = ((i + 0.5) / n - 0.5) * 2 * ((long ? f.halfX : f.halfZ) - 0.1);
    const x = f.x + (long ? along : (random() - 0.5) * 0.1);
    const z = f.z + (long ? (random() - 0.5) * 0.1 : along);
    const jar = [post(0.1, 0.2, 0, 0, 0, colour), post(0.1, 0.06, 0, 0.2, 0, '#dff1f5', 0.07), post(0.075, 0.045, 0, 0.26, 0, '#c9a24a')];
    if (i !== skip) parts.push(...jar.map((g) => (i === fallen ? g.rotateZ(Math.PI / 2).rotateY(random() < 0.5 ? 0.6 : -0.5).translate(x + 0.12, f.height + 0.1, z) : g.translate(x, f.height, z))));
  }
  return parts;
}
/** A striped post on the free end of an inside wall. */
function cane(x: number, z: number, height: number): BufferGeometry[] {
  const n = 15;
  return Array.from({ length: n }, (_, i) => solid(new CylinderGeometry(0.1, 0.1, height / n, 12).translate(x, ((i + 0.5) * height) / n, z), i % 2 ? CREAM : RED));
}
/** A triangle that can be seen from both sides. */
function flag(): BufferGeometry {
  const shape = new BufferGeometry();
  const corners = [-0.12, 0, 0, 0, -0.24, 0, 0.12, 0, 0];
  shape.setAttribute('position', new Float32BufferAttribute([...corners, ...corners], 3));
  shape.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
  shape.setAttribute('uv', new Float32BufferAttribute(new Array(12).fill(0), 2));
  shape.setIndex([0, 1, 2, 5, 4, 3]);
  return shape;
}
/** Little flags on a string from one place to another. */
function bunting(x0: number, z0: number, x1: number, z1: number): BufferGeometry[] {
  const long = Math.hypot(x1 - x0, z1 - z0);
  const yaw = Math.atan2(-(z1 - z0), x1 - x0);
  const n = Math.round(long / 0.34);
  const sag = (u: number) => 2.92 - 0.42 * (1 - (2 * ((u * Math.ceil(long / 5)) % 1) - 1) ** 2);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const [u, v] = [i / n, (i + 1) / n];
    const [a, b] = [sag(u), sag(v - 1e-6)];
    const [x, z] = [x0 + ((x1 - x0) * (u + v)) / 2, z0 + ((z1 - z0) * (u + v)) / 2];
    const tilt = Math.atan2(b - a, long / n);
    parts.push(solid(flag().rotateZ(tilt).rotateY(yaw).translate(x, (a + b) / 2, z), SWEETS[i % 7]));
    parts.push(slabs([[long / n + 0.02, 0.012, 0.012, 0, 0, 0, CREAM]]).rotateZ(tilt).rotateY(yaw).translate(x, (a + b) / 2, z));
  }
  return parts;
}

/** The solid things, in the same colours-only style as the furniture they get merged into. */
export function props({ fixtures, halfX, wallHeight }: Room, fixed: Fixed): BufferGeometry[] {
  const random = rng(77);
  const stand = fixtures.find((f) => f.look === 'counter');
  const all: BufferGeometry[] = [];
  fixtures.forEach((f, i) => {
    if (f.look === 'bear') all.push(...gary(f, partsOf(fixed)));
    if (f.look === 'gumballs') all.push(...gumballs(f, i, random, fixed.has('gumballs')));
    if (f.look === 'barrel') all.push(...barrel(f, random));
    if (f.look === 'lollipop') all.push(...lollipop(f, i));
    // One of the counters has the jawbreakers' jars on it. See jars.ts.
    if (f.look === 'counter' && f.x !== JARS.x) all.push(...jars(f, random, f === stand ? 1 : -1));
  });
  if (stand) all.push(...radio(stand, fixed.has('radio')));
  if (!fixed.has('ceiling')) {
    HOLES.forEach(([x, z], i) => all.push(post(0.012, 0.35 + (i % 3) * 0.17, x + 0.15, wallHeight - 0.35 - (i % 3) * 0.17, z, SWEETS[(i * 3) % 7]).translate(0, 0, 0.1)));
  }
  if (fixed.has('disco')) all.push(post(0.01, 0.35, DISCO.x, wallHeight - 0.35, DISCO.ball, INK));
  const trim: BufferGeometry[] = [];
  for (const [x, z] of [[-1.4, -5], [7.3, -6.4], [6, 2.87], [6, 4.3], [5.93, 1.2]]) trim.push(...cane(x, z, wallHeight));
  trim.push(...bunting(-halfX, -0.9, halfX, -0.9), ...bunting(-halfX, 5.4, 6, 5.4));
  all.push(...(fixed.has('paint') ? trim : trim.map((g) => drab(g, 0.72))));
  // Stock that never made it down off the tops of the racks.
  const cartons: Slab[] = [];
  SHELVES.forEach((s) => {
    const room = widthOf(s) / 2 - 0.2;
    for (const at of [-room / 1.6, room / 1.6]) {
      if (random() < 0.45 || AISLES.some((a) => Math.hypot(a.x - s.x, a.z - s.z) < 0.75)) continue;
      const [w, h] = [0.26 + random() * 0.2, 0.16 + random() * 0.2];
      const colour = random() < 0.55 ? '#c9975f' : SWEETS[Math.floor(random() * 7)];
      const [c, n] = [Math.cos(s.yaw), Math.sin(s.yaw)];
      const across = Math.abs(c) > 0.5;
      const [x, z] = [s.x + at * c - (SHELF.depth / 2) * n, s.z - at * n - (SHELF.depth / 2) * c];
      const box = (ww: number, hh: number, dd: number, up: number, paint: string): Slab => [across ? ww : dd, hh, across ? dd : ww, x, SHELF.height + up, z, paint];
      cartons.push(box(w, h, 0.24, h / 2, colour), box(0.05, h + 0.004, 0.244, h / 2, '#ead5bf'));
    }
  });
  AISLES.forEach(({ x, z, yaw, back }, i) => {
    const across = yaw === 0;
    const good = fixed.has('signs');
    all.push(slabs([[1.16, 0.39, 0.04, 0, 0, 0, good ? back : DULL]]).rotateZ(good ? 0 : LEAN[i]).rotateY(yaw).translate(x, SIGN, z));
    for (const side of [-0.3, 0.3]) cartons.push([0.03, 0.2, 0.03, x + (across ? side : 0), SHELF.height + 0.1, z + (across ? 0 : side), INK]);
  });
  all.push(slabs(cartons));
  return all;
}
