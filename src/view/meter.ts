// Frame and step timing.

/** Average rate, and the rate of the slowest 1% of frames. Frame times in ms. */
export function rates(frames: number[]): { fps: number; low: number } {
  if (!frames.length) return { fps: 0, low: 0 };
  const total = frames.reduce((a, b) => a + b, 0);
  const slowest = [...frames].sort((a, b) => b - a).slice(0, Math.max(1, Math.ceil(frames.length / 100)));
  return {
    fps: (1000 * frames.length) / total,
    low: (1000 * slowest.length) / slowest.reduce((a, b) => a + b, 0),
  };
}

export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

/** Everything measured between a start and a stop. */
export class Recording {
  frames: number[] = [];
  steps: number[] = [];
  awake: number[] = [];
  bodies = 0;
  draws = 0;
  /** Wall time covered, in ms. */
  elapsed = 0;
}
