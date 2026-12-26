// What is printed on the candy. Colour is never the only clue: each has a name or a pattern too.
import { VARIETIES, varietyName, type Variety } from '../sim/items.ts';
import { draw2d, paint } from './paint.ts';

type Brush = CanvasRenderingContext2D;
const CREAM = '#fff6ea';
const colours = (hue: number) => ({
  main: `hsl(${hue} 78% 52%)`, dark: `hsl(${hue} 80% 24%)`, light: `hsl(${hue + 40} 92% 72%)`,
});

function name(g: Brush, text: string, x: number, y: number, width: number, size: number, colour: string) {
  g.font = `700 ${size}px 'Barlow Condensed', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = colour;
  g.fillText(text.toUpperCase(), x, y, width);
}

/** Crimped ends, a border pattern and a label. */
function bar(g: Brush, index: number, text: string) {
  const { main, dark, light } = colours(index * 36 + 8);
  g.fillStyle = main;
  g.fillRect(0, 0, 256, 98);
  g.save();
  g.globalAlpha = 0.45;
  g.fillStyle = g.strokeStyle = light;
  g.lineWidth = 9;
  for (let x = 24; x < 250; x += 26) {
    g.beginPath();
    switch (Math.floor(index / 2)) {
      case 0: g.arc(x, 14, 7, 0, 7); g.arc(x, 84, 7, 0, 7); g.fill(); break;
      case 1: g.moveTo(x - 20, 98); g.lineTo(x + 20, 0); g.stroke(); break;
      case 2: g.rect(x - 9, 0, 18, 16); g.rect(x - 9, 82, 18, 16); g.fill(); break;
      case 3: g.moveTo(x - 13, 8); g.lineTo(x, 20); g.lineTo(x + 13, 8); g.moveTo(x - 13, 90); g.lineTo(x, 78); g.lineTo(x + 13, 90); g.stroke(); break;
      default: g.moveTo(x, 0); g.lineTo(x, 98); g.stroke();
    }
  }
  g.restore();
  g.fillStyle = CREAM;
  g.fillRect(24, 24, 208, 50);
  g.fillStyle = dark;
  for (let y = 0; y < 98; y += 14) {
    g.fillRect(0, y, 13, 8);
    g.fillRect(243, y, 13, 8);
  }
  name(g, text, 128, 52, 196, 46, dark);
}

/** A pale pack with sticks down one end. */
function gum(g: Brush, index: number, text: string) {
  const { main, dark } = colours(index * 45 + 20);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 200, 96);
  g.fillStyle = main;
  g.fillRect(0, 0, 200, 22);
  g.fillRect(0, 74, 200, 22);
  g.fillStyle = dark;
  // One to four sticks, thin or thick.
  for (let n = 0; n <= index % 4; n++) g.fillRect(8 + n * 11, 30, index < 4 ? 5 : 9, 36);
  name(g, text, 124, 50, 142, 42, dark);
}

/** A bag: a header with the name on, and a window of blobs. */
function gummies(g: Brush, index: number, text: string) {
  const { main, dark, light } = colours(index * 45 + 335);
  g.fillStyle = main;
  g.fillRect(0, 0, 192, 146);
  g.fillStyle = dark;
  g.fillRect(0, 0, 192, 12);
  g.fillStyle = CREAM;
  g.fillRect(10, 22, 172, 50);
  g.fillStyle = light;
  for (let n = 0; n < 6; n++) {
    const x = 26 + n * 28;
    const y = 104 + (n % 2) * 16;
    g.beginPath();
    if (index % 4 === 0) g.arc(x, y, 12, 0, 7);
    else if (index % 4 === 1) g.rect(x - 11, y - 11, 22, 22);
    else if (index % 4 === 2) { g.moveTo(x, y - 14); g.lineTo(x + 14, y + 11); g.lineTo(x - 14, y + 11); }
    else { g.arc(x - 6, y, 8, 0, 7); g.arc(x + 6, y, 8, 0, 7); }
    g.fill();
  }
  name(g, text, 96, 49, 162, 40, dark);
}

/** Twisted paper, told apart only by its stripe: five colours, one stripe or two. */
function taffy(g: Brush, index: number) {
  const { main } = colours((index % 5) * 72 + 8);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = main;
  if (index < 5) g.fillRect(0, 21, 64, 22);
  else {
    g.fillRect(0, 17, 64, 11);
    g.fillRect(0, 36, 64, 11);
  }
}

/** Two near-identical candies share five colours. One has a slightly paler band. */
function sphere(g: Brush, index: number) {
  const hue = (index % 5) * 72 + 8;
  g.fillStyle = `hsl(${hue} 78% 52%)`;
  g.fillRect(0, 0, 64, 64);
  if (index < 5) return;
  g.fillStyle = `hsl(${hue} 78% 62%)`;
  g.fillRect(0, 26, 64, 12);
}

/** Hands a variety's wrapper to something that wants a size and a brush. */
function wrapper<T>(v: number, use: (w: number, h: number, draw: (g: Brush) => void) => T): T {
  const { kind, index }: Variety = VARIETIES[v];
  switch (kind.id) {
    case 'bar': return use(256, 98, (g) => bar(g, index, varietyName(v)));
    case 'gum': return use(200, 96, (g) => gum(g, index, varietyName(v)));
    case 'gummies': return use(192, 146, (g) => gummies(g, index, varietyName(v)));
    case 'taffy': return use(64, 64, (g) => taffy(g, index));
    default: return use(64, 64, (g) => sphere(g, index));
  }
}
export const wrapperTexture = (v: number) => wrapper(v, paint);

const drawings: HTMLCanvasElement[] = [];
/** A variety as it looks from the front, for the labels. */
export function drawing(v: number): HTMLCanvasElement {
  return (drawings[v] ??= (() => {
    const flat = wrapper(v, draw2d);
    const { shape } = VARIETIES[v].kind;
    if (shape.kind === 'box') return flat;
    // Round things are drawn lying down, with round ends.
    const w = shape.kind === 'capsule' ? 150 : 64;
    return draw2d(w, 64, (g) => {
      const edge = new Path2D();
      edge.roundRect(2, 2, w - 4, 60, 30);
      // The paper is the same cream as the buttons, so it needs a line round it.
      g.lineWidth = 4;
      g.strokeStyle = '#b08d74';
      g.stroke(edge);
      g.clip(edge);
      if (shape.kind === 'capsule') {
        g.translate(w, 0);
        g.rotate(Math.PI / 2);
        g.drawImage(flat, 0, 0, 64, w);
      } else g.drawImage(flat, 0, 0);
    });
  })());
}
const pictures: string[] = [];
/** The same as an image, for the basket. */
export const picture = (v: number) => (pictures[v] ??= drawing(v).toDataURL());
