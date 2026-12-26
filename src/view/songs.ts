// What the radio plays. Notes are semitones above C, in eighths, and a dot is a rest.

export interface Song {
  /** Beats a minute. */
  pace: number;
  /** Eighths in a bar. */
  bar: number;
  /** One for each bar: the root, and whether it is minor. */
  chords: [root: number, minor: boolean][];
  tune: (number | null)[];
  /** Which eighths of a bar have the bass on them, and which have the chord. */
  bass: number[];
  strum: number[];
}

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const song = (pace: number, bar: number, chords: string, bars: string[], bass: number[], strum: number[]): Song => ({
  pace, bar, bass, strum,
  chords: chords.split(' ').map((c) => [NAMES[c[0]], c.endsWith('m')]),
  tune: bars.flatMap((one) => one.split(' ').map((n) => (n === '.' ? null : Number(n)))),
});

export const SONGS: Song[] = [
  song(112, 8, 'C F C G Am F G C', [
    '7 . 9 7 . 4 . .', '5 . 7 5 . 2 . .', '4 . 5 7 . 12 . 9', '7 . . . . . 4 5',
    '7 . 9 7 . 4 . .', '5 . 9 12 . 14 . .', '12 . 11 9 . 7 . 5', '4 . 2 0 . . . .',
  ], [0, 4], [2, 6]),
  // A waltz, for sweeping up to.
  song(138, 6, 'C Am F G C Am Dm G F G Em Am Dm G C C', [
    '4 . 7 . 12 .', '12 . 9 . 4 .', '5 . 9 . 12 .', '11 . 7 . . .', '7 . 4 . 7 .', '9 . . . 4 .', '5 . 4 . 2 .', '2 . . . 7 .',
    '9 . 12 . 9 .', '11 . 14 . 11 .', '7 . 11 . 7 .', '12 . . . 9 .', '9 . 5 . 2 .', '7 . 11 . 14 .', '12 . . . . .', '. . . . . .',
  ], [0], [2, 4]),
  // Something slower, for when it is mostly jawbreakers.
  song(92, 8, 'Am Dm G C F Dm E Am', [
    '9 . 12 . 16 . 14 12', '14 . . 12 9 . 5 .', '7 . 11 . 14 . 12 11', '12 . . 7 4 . . .',
    '5 . 9 . 12 . 11 9', '14 . . 9 5 . . .', '8 . 11 . 8 . 4 .', '9 . . . . . . .',
  ], [0, 3, 4], [2, 6]),
];
