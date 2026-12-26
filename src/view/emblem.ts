// A plain picture of each kind of candy, in two colours, for the racks. It says what sort of thing goes
// there and nothing about the brands.
type Brush = CanvasRenderingContext2D;

/** Draws a kind's picture in a circle of radius `r`. `back` is the colour that shows through the gaps. */
export function emblem(g: Brush, kind: string, x: number, y: number, r: number, front: string, back: string) {
  g.save();
  g.translate(x, y);
  // Everything below is drawn 100 across each way.
  g.scale(r / 50, r / 50);
  g.fillStyle = g.strokeStyle = front;
  g.lineWidth = 6;
  g.lineCap = g.lineJoin = 'round';
  const shape = (draw: () => void, colour = front) => {
    g.fillStyle = colour;
    g.beginPath();
    draw();
    g.fill();
  };
  const box = (x0: number, y0: number, w: number, h: number, round: number, colour?: string) =>
    shape(() => g.roundRect(x0, y0, w, h, round), colour);
  const dot = (x0: number, y0: number, size: number, colour?: string) => shape(() => g.arc(x0, y0, size, 0, 7), colour);
  const lines = (points: number[][], close = false) => {
    points.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    if (close) g.closePath();
  };
  switch (kind) {
    case 'bar':
      // Half unwrapped: squares sticking out of a wrapper with a torn edge.
      g.rotate(-0.35);
      box(-50, -21, 62, 42, 4);
      for (const px of [-32, -13]) box(px, -21, 4, 42, 0, back);
      box(-50, -2, 62, 4, 0, back);
      shape(() => lines([[4, -30], [50, -30], [50, 30], [4, 30], [12, 20], [4, 10], [12, 0], [4, -10], [12, -20]], true));
      break;
    case 'gum':
      // A pack with sticks poking out of the top.
      box(-31, -46, 16, 50, 3);
      box(-8, -36, 16, 40, 3);
      box(15, -46, 16, 50, 3);
      box(-41, -20, 82, 66, 5, back);
      box(-37, -16, 74, 60, 5);
      box(-37, 4, 74, 12, 0, back);
      break;
    case 'gummies':
      // A bear, near enough.
      for (const side of [-1, 1]) {
        dot(side * 17, -40, 9);
        dot(side * 27, -4, 10);
        dot(side * 18, 38, 12);
      }
      dot(0, -25, 22);
      shape(() => g.ellipse(0, 14, 25, 28, 0, 0, 7));
      dot(-8, -29, 3.5, back);
      dot(8, -29, 3.5, back);
      dot(0, 14, 11, back);
      break;
    case 'taffy':
      g.rotate(-0.35);
      for (const side of [-1, 1]) shape(() => lines([[side * 20, 0], [side * 50, -23], [side * 43, 0], [side * 50, 23]], true));
      shape(() => g.ellipse(0, 0, 28, 20, 0, 0, 7));
      box(-7, -21, 14, 42, 0, back);
      break;
    case 'fudge':
      // A cube, seen from a corner.
      shape(() => lines([[0, -46], [41, -23], [41, 23], [0, 46], [-41, 23], [-41, -23]], true));
      g.strokeStyle = back;
      g.beginPath();
      lines([[-41, -23], [0, 0], [41, -23]]);
      lines([[0, 0], [0, 46]]);
      g.stroke();
      break;
    case 'mint':
      // Round, with a hole, and one behind it.
      dot(19, -17, 27);
      dot(-11, 11, 37, back);
      dot(-11, 11, 32);
      dot(-11, 11, 11, back);
      break;
    case 'sphere':
      // Three, in a heap.
      for (const [px, py] of [[0, -22], [-23, 18], [23, 18]]) dot(px, py, 25, back);
      for (const [px, py] of [[0, -22], [-23, 18], [23, 18]]) dot(px, py, 21);
      for (const [px, py] of [[0, -22], [-23, 18], [23, 18]]) dot(px - 7, py - 7, 5, back);
      break;
    default:
      // A heart-shaped box with a ribbon round it.
      shape(() => {
        g.moveTo(0, 44);
        g.bezierCurveTo(-72, -4, -42, -58, 0, -26);
        g.bezierCurveTo(42, -58, 72, -4, 0, 44);
      });
      g.strokeStyle = back;
      g.beginPath();
      lines([[-46, 2], [46, -14]]);
      g.stroke();
  }
  g.restore();
}
