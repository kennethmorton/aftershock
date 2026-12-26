// Result rows, where they are kept, and how they look when copied.
import { LAYOUTS, LAYOUT_NAMES, type Budget, type Layout } from './config.ts';

export interface Measured {
  fps: number;
  low: number;
  /** Worker step time in ms: average and 95th percentile. */
  step: number;
  step95: number;
  bodies: number;
  awake: number;
  awakeMax: number;
  draws: number;
  speed: number;
  /** Device pixels per CSS pixel at the end of the run. */
  resolution: number;
}
export interface Row extends Measured {
  count: number;
  layout: Layout;
  dormant: boolean;
  /** False when it was so slow the walk was abandoned. */
  finished: boolean;
}
export interface SoakRow extends Measured {
  minute: number;
}

const KEY = 'aftershock.bench.v1';

export function loadRows(): Row[] {
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Row[];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
export function saveRows(rows: Row[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(rows));
  } catch {
    // Private browsing. The table is still on screen.
  }
}
export function clearRows() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept, so nothing to clear.
  }
}

const order = (r: Row) => LAYOUTS.findIndex((l) => l === r.layout);
export const inOrder = (rows: Row[]) =>
  [...rows].sort((a, b) =>
    Number(a.dormant) - Number(b.dormant) || order(a) - order(b) || a.count - b.count);

export interface Column {
  head: string;
  show: (r: Measured) => string;
  over?: (r: Measured, b: Budget) => boolean;
}
export const COLUMNS: Column[] = [
  { head: 'FPS', show: (r) => r.fps.toFixed(0), over: (r, b) => r.fps < b.fps },
  { head: '1% low', show: (r) => r.low.toFixed(0), over: (r, b) => r.low < b.low },
  { head: 'Step ms', show: (r) => r.step.toFixed(1), over: (r, b) => r.step >= b.step },
  { head: 'Step p95', show: (r) => r.step95.toFixed(1), over: (r, b) => r.step95 >= b.step },
  { head: 'Bodies', show: (r) => String(r.bodies), over: (r, b) => r.bodies >= b.bodies },
  { head: 'Awake', show: (r) => r.awake.toFixed(0), over: (r, b) => r.awake >= b.awake },
  { head: 'Awake max', show: (r) => String(r.awakeMax) },
  { head: 'Draws', show: (r) => String(r.draws), over: (r, b) => r.draws >= b.draws },
  { head: 'Speed', show: (r) => `${(r.speed * 100).toFixed(0)}%`, over: (r) => r.speed < 0.97 },
  { head: 'Res', show: (r) => `${r.resolution.toFixed(1)}x` },
];

const line = (cells: string[]) => `| ${cells.join(' | ')} |`;

export function asMarkdown(rows: Row[], soak: SoakRow[], soakTitle: string, device: string): string {
  const heads = COLUMNS.map((c) => c.head);
  const out = [`Aftershock stress test, ${new Date().toISOString().slice(0, 16)}Z`, device, ''];
  if (rows.length) {
    const head = ['Zones', 'Layout', 'Items', ...heads];
    out.push(line(head), line(head.map(() => '---')));
    for (const r of inOrder(rows)) {
      out.push(line([
        r.dormant ? 'on' : 'off', LAYOUT_NAMES[r.layout], String(r.count) + (r.finished ? '' : ' (gave up)'),
        ...COLUMNS.map((c) => c.show(r)),
      ]));
    }
    out.push('');
  }
  if (soak.length) {
    const head = ['Minute', ...heads];
    out.push(`Soak: ${soakTitle}`, '', line(head), line(head.map(() => '---')));
    for (const r of soak) out.push(line([String(r.minute), ...COLUMNS.map((c) => c.show(r))]));
  }
  return out.join('\n').trim() + '\n';
}
