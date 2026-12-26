// What is printed on the candy. Colour is never the only clue: each has a name or a pattern too.
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { VARIETIES, varietyName, type Kind, type Variety } from '../sim/items.ts';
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
  const { main, dark, light } = colours(index * 22.5 + 8);
  g.fillStyle = main;
  g.fillRect(0, 0, 256, 98);
  g.save();
  g.globalAlpha = 0.45;
  g.fillStyle = g.strokeStyle = light;
  g.lineWidth = 9;
  for (let x = 24; x < 250; x += 26) {
    g.beginPath();
    switch (index % 5) {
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
  const { main, dark } = colours(index * 25.7 + 20);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 200, 96);
  g.fillStyle = main;
  g.fillRect(0, 0, 200, 22);
  g.fillRect(0, 74, 200, 22);
  g.fillStyle = dark;
  // One to four sticks, thin or thick.
  for (let n = 0; n <= index % 4; n++) g.fillRect(8 + n * 11, 30, index % 8 < 4 ? 5 : 9, 36);
  name(g, text, 124, 50, 142, 42, dark);
}

/** A bag: a header with the name on, and a window of blobs. */
function gummies(g: Brush, index: number, text: string) {
  const { main, dark, light } = colours(index * 30 + 335);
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

/** Twisted paper, told apart only by its stripe: seven colours, one stripe or two. */
function taffy(g: Brush, index: number) {
  const { main } = colours((index % 7) * 51 + 8);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = main;
  if (index < 7) g.fillRect(0, 21, 64, 22);
  else {
    g.fillRect(0, 17, 64, 11);
    g.fillRect(0, 36, 64, 11);
  }
}

/** A cube, plain or white, with something piped on it. Too small for a name. */
function fudge(g: Brush, index: number) {
  const pale = index % 2 === 1;
  g.fillStyle = pale ? '#f0dcb4' : '#6b3f2a';
  g.fillRect(0, 0, 96, 96);
  g.strokeStyle = pale ? '#c9a873' : '#4a2818';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 90, 90);
  g.fillStyle = g.strokeStyle = `hsl(${index * 72 + 340} 85% ${pale ? 48 : 68}%)`;
  g.lineWidth = 13;
  g.lineCap = 'round';
  g.beginPath();
  switch (Math.floor(index / 2)) {
    case 0: g.arc(48, 48, 21, 0, 7); g.fill(); break;
    case 1: g.moveTo(26, 26); g.lineTo(70, 70); g.moveTo(70, 26); g.lineTo(26, 70); g.stroke(); break;
    case 2: g.arc(48, 48, 22, 0, 7); g.stroke(); break;
    case 3: for (const y of [28, 48, 68]) { g.moveTo(24, y); g.lineTo(72, y); } g.stroke(); break;
    default: for (const [x, y] of [[31, 31], [65, 31], [31, 65], [65, 65]]) { g.moveTo(x, y); g.arc(x, y, 10, 0, 7); } g.fill();
  }
}

/** A square tin: a metal rim, a coloured lid and a badge. */
function mint(g: Brush, index: number, text: string) {
  const { main, dark } = colours(index * 36 + 180);
  g.fillStyle = '#dfe6ea';
  g.fillRect(0, 0, 160, 160);
  g.fillStyle = main;
  g.beginPath();
  g.roundRect(9, 9, 142, 142, 20);
  g.fill();
  g.fillStyle = CREAM;
  g.beginPath();
  if (index % 2) g.arc(80, 34, 15, 0, 7);
  else for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; g.lineTo(80 + 17 * Math.sin(a), 34 - 17 * Math.cos(a)); }
  g.fill();
  g.fillRect(9, 60, 142, 46);
  g.globalAlpha = 0.6;
  for (let k = 0; k <= index % 5; k++) g.fillRect(74 + (k - (index % 5) / 2) * 18, 120, 11, 11);
  g.globalAlpha = 1;
  name(g, text, 80, 84, 130, 40, dark);
}

/** A box with a ribbon round it, far too pleased with itself. */
function chocolate(g: Brush, index: number, text: string) {
  const hue = index * 45 + 300;
  g.fillStyle = `hsl(${hue} 45% 26%)`;
  g.fillRect(0, 0, 200, 162);
  const gold = index % 2 ? '#e8c36a' : `hsl(${hue + 60} 80% 80%)`;
  g.strokeStyle = g.fillStyle = gold;
  g.lineWidth = 4;
  g.strokeRect(9, 9, 182, 144);
  if (index % 4 < 2) g.fillRect(28, 0, 14, 162);
  else g.fillRect(0, 122, 200, 14);
  g.beginPath();
  if (index < 4) { g.arc(126, 34, 11, 0, 7); g.arc(148, 34, 11, 0, 7); g.rect(131, 30, 12, 22); }
  else { g.moveTo(137, 18); g.lineTo(155, 36); g.lineTo(137, 54); g.lineTo(119, 36); }
  g.fill();
  g.fillStyle = CREAM;
  g.fillRect(50, 62, 134, 44);
  name(g, text, 117, 86, 122, 36, `hsl(${hue} 60% 22%)`);
}

/** Red, yellow, green, blue, purple. */
const BALLS = ['#dd2f45', '#f3b51f', '#2f9d57', '#2f74d6', '#8d4cc4'];
/**
 * Five colours, each with a picture of its own for anybody who cannot tell them apart. There are two candies
 * in all five, and the only difference is that one has its picture filled in and the other only has the outline.
 */
function sphere(g: Brush, index: number) {
  const colour = index % 5;
  g.fillStyle = BALLS[colour];
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = g.strokeStyle = colour === 1 ? '#5a3300' : CREAM;
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.beginPath();
  const points = (many: number, turn: number, r: number, inner = r) => {
    for (let n = 0; n < many; n++) {
      const a = (n / many) * Math.PI * 2 + turn;
      g.lineTo(32 + (n % 2 ? inner : r) * Math.sin(a), 32 - (n % 2 ? inner : r) * Math.cos(a));
    }
    g.closePath();
  };
  if (colour === 0) g.arc(32, 32, 13, 0, 7);
  else if (colour === 1) points(10, 0, 19, 9);
  else if (colour === 2) points(3, 0, 18);
  else if (colour === 3) points(4, Math.PI / 4, 18);
  else points(8, 0, 19, 6);
  if (index < 5) g.fill();
  g.stroke();
}

/** Wrappers are designed at one size and painted at this many times it. */
const DETAIL = 2;

/** Hands a variety's wrapper to something that wants a size and a brush. */
function wrapper<T>(v: number, paintAt: (w: number, h: number, draw: (g: Brush) => void) => T): T {
  const use = (w: number, h: number, draw: (g: Brush) => void) => paintAt(w * DETAIL, h * DETAIL, (g) => {
    g.scale(DETAIL, DETAIL);
    draw(g);
  });
  const { kind, index }: Variety = VARIETIES[v];
  switch (kind.id) {
    case 'bar': return use(256, 98, (g) => bar(g, index, varietyName(v)));
    case 'gum': return use(200, 96, (g) => gum(g, index, varietyName(v)));
    case 'gummies': return use(192, 146, (g) => gummies(g, index, varietyName(v)));
    case 'taffy': return use(64, 64, (g) => taffy(g, index));
    case 'fudge': return use(96, 96, (g) => fudge(g, index));
    case 'mint': return use(160, 160, (g) => mint(g, index, varietyName(v)));
    case 'chocolate': return use(200, 162, (g) => chocolate(g, index, varietyName(v)));
    default: return use(64, 64, (g) => sphere(g, index));
  }
}
export const wrapperTexture = (v: number) => wrapper(v, paint);

/**
 * Every wrapper of a kind, as the layers of one texture, so the whole kind is one draw call. The first
 * row of each layer is the top of the picture, which is upside down to everything else in WebGL.
 */
export function wrapperSheet(kind: Kind): DataArrayTexture {
  const mine = VARIETIES.flatMap((v, i) => (v.kind === kind ? [i] : []));
  let sheet: { data: Uint8Array<ArrayBuffer>; w: number; h: number } | null = null;
  mine.forEach((v, layer) => wrapper(v, (w, h, draw) => {
    sheet ??= { data: new Uint8Array(w * h * 4 * mine.length), w, h };
    sheet.data.set(draw2d(w, h, draw).getContext('2d')!.getImageData(0, 0, w, h).data, layer * w * h * 4);
  }));
  const { data, w, h } = sheet!;
  const texture = new DataArrayTexture(data, w, h, mine.length);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const drawings: HTMLCanvasElement[] = [];
/** A variety as it looks from the front, for the labels. */
export function drawing(v: number): HTMLCanvasElement {
  return (drawings[v] ??= (() => {
    const flat = wrapper(v, draw2d);
    const { shape } = VARIETIES[v].kind;
    if (shape.kind === 'box') return flat;
    // Round things are drawn lying down, with round ends.
    const w = shape.kind === 'capsule' ? 150 : 64;
    return draw2d(w * DETAIL, 64 * DETAIL, (g) => {
      g.scale(DETAIL, DETAIL);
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
      } else g.drawImage(flat, 0, 0, 64, 64);
    });
  })());
}
const pictures: string[] = [];
/** The same as an image, for the basket. */
export const picture = (v: number) => (pictures[v] ??= drawing(v).toDataURL());
