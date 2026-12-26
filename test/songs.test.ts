// Nobody here can hear, so the songs are at least held to the rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SONGS } from '../src/view/songs.ts';

test('every song has a chord for each bar, and its tune agrees with them', () => {
  SONGS.forEach((song, i) => {
    assert.equal(song.tune.length, song.chords.length * song.bar, `song ${i}`);
    for (const beat of [...song.bass, ...song.strum]) assert.ok(beat < song.bar);
    song.chords.forEach(([root, minor], bar) => {
      // Whatever lands on the first beat belongs to the chord, give or take a sixth, or a seventh on a minor one.
      const first = song.tune[bar * song.bar];
      const chord = [0, minor ? 3 : 4, 7, minor ? 10 : 9].map((up) => (root + up) % 12);
      // A fourth is all right too, if it comes down to the third straight after.
      const next = song.tune.slice(bar * song.bar + 1).find((note) => note !== null);
      const hangs = first !== null && first % 12 === (root + 5) % 12 && next === first - (minor ? 2 : 1);
      assert.ok(first === null || hangs || chord.includes(first % 12), `song ${i}, bar ${bar}: ${first} over ${root}`);
      for (const note of song.tune.slice(bar * song.bar, (bar + 1) * song.bar)) {
        // White notes, and the one black one that takes A minor home.
        assert.ok(note === null || [0, 2, 4, 5, 7, 9, 11].includes(note % 12) || (note % 12 === 8 && root === 4 && !minor), `song ${i}, bar ${bar}: ${note}`);
        assert.ok(note === null || (note >= 0 && note <= 19));
      }
    });
  });
});
