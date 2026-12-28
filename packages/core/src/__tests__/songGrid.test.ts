import { describe, it, expect } from 'vitest';
import {
  BEAT_UNITS_PER_QUARTER as UNITS,
  beatStripeRanges,
  clipTimelineSamples,
  computeMusicalTicks,
  meterUnits,
  snapSample,
  snapTick,
  songGrid,
  tempoOf,
  type MusicalTime,
  type SongGrid,
  type TempoChange,
} from '../index';

const VIEW = { sampleRate: 48000, samplesPerPixel: 1024 };
const song = (tempos: TempoChange[], meters: MusicalTime['meters'] = []): MusicalTime => ({
  tempos,
  meters,
});
const linesOf = (grid: SongGrid, startPixel: number, endPixel: number) =>
  computeMusicalTicks({ ...grid, startPixel, endPixel }).ticks;

/** mulberry32 */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSong(next: () => number): MusicalTime {
  const signatures = [
    [4, 4],
    [3, 4],
    [7, 8],
    [2, 2],
    [6, 8],
  ];
  const tempos: TempoChange[] = [{ beat: 0, bpm: 40 + next() * 200 }];
  for (let beat = 0, i = 0; i < 6; i++) {
    beat += 1 + Math.floor(next() * 30) / 2;
    const interpolation = (['step', 'linear', { type: 'curve', slope: 0.3 }] as const)[
      Math.floor(next() * 3)
    ];
    tempos.push({
      beat,
      bpm: next() < 0.2 ? 600 + next() * 3000 : 30 + next() * 250,
      interpolation,
    });
  }
  const [a, b] = [0, 1].map(() => signatures[Math.floor(next() * signatures.length)]);
  const bar = (a[0] * 4) / a[1];
  return song(tempos, [
    { beat: 0, numerator: a[0], denominator: a[1] },
    { beat: bar * (1 + Math.floor(next() * 12)), numerator: b[0], denominator: b[1] },
  ]);
}

describe('songGrid', () => {
  it('has one zoom and no axis for a song of one tempo, 120 bpm when none was set', () => {
    const at120 = songGrid(song([]), VIEW);
    expect(at120.axis).toBeUndefined();
    expect(at120.ticksPerPixel).toBeCloseTo((2 * UNITS * 1024) / 48000, 6);
    expect(songGrid(song([{ beat: 0, bpm: 60 }]), VIEW).ticksPerPixel).toBeCloseTo(
      (UNITS * 1024) / 48000,
      6
    );
  });

  it('chooses its zoom for the middle tempo, the faster of two', () => {
    const zoomOf = (...bpms: number[]) =>
      (songGrid(song(bpms.map((bpm, beat) => ({ beat, bpm }))), VIEW).ticksPerPixel * 60 * 48000) /
      (UNITS * 1024);
    expect(zoomOf(100, 900, 110)).toBeCloseTo(110, 6);
    expect(zoomOf(120, 60)).toBeCloseTo(120, 6);
  });

  it('draws a beat on the pixel of a clip that starts there', () => {
    const musicalTime = song([
      { beat: 0, bpm: 120 },
      { beat: 4, bpm: 60 },
      { beat: 8, bpm: 97, interpolation: 'linear' },
    ]);
    const { pixelOf } = songGrid(musicalTime, VIEW);
    const tempo = tempoOf(musicalTime);
    expect(pixelOf(8 * UNITS)).toBe(Math.floor((tempo.beatToSeconds(8) * 48000) / 1024));
    for (let beat = 0; beat < 40; beat += 0.25) {
      const clip = { start: tempo.beatToSeconds(beat), duration: 0 };
      expect(pixelOf(beat * UNITS)).toBe(
        Math.floor(clipTimelineSamples(clip, 48000).startSample / 1024)
      );
    }
  });

  it('keeps the same meter list for the same one', () => {
    const meters = [{ beat: 0, numerator: 3, denominator: 4 }];
    expect(meterUnits(meters)).toBe(meterUnits(meters));
  });
});

describe('the beats ruler of a song of several tempos', () => {
  it.each([64, 256, 700, 1024, 4096, 20000, 150000])(
    'draws a tempo written twice as it draws one tempo, at %i samples per pixel',
    (samplesPerPixel) => {
      const view = { sampleRate: 48000, samplesPerPixel };
      const meters = [
        { beat: 0, numerator: 4, denominator: 4 },
        { beat: 16, numerator: 7, denominator: 8 },
      ];
      const one = songGrid(song([{ beat: 0, bpm: 113 }], meters), view);
      const twice = songGrid(
        song(
          [
            { beat: 0, bpm: 113 },
            { beat: 6, bpm: 113 },
          ],
          meters
        ),
        view
      );
      expect(twice.axis).toBeDefined();
      expect(linesOf(twice, 0, 4000)).toEqual(linesOf(one, 0, 4000));
      const range = { startPixel: 0, endPixel: 4000 };
      expect(beatStripeRanges({ ...twice, ...range })).toEqual(
        beatStripeRanges({ ...one, ...range })
      );
    }
  );

  it('puts the bars where the song plays them', () => {
    const grid = songGrid(
      song([
        { beat: 0, bpm: 120 },
        { beat: 4, bpm: 60 },
      ]),
      { sampleRate: 48000, samplesPerPixel: 480 }
    );
    const bars = linesOf(grid, 0, 1500).filter(({ type }) => type === 'major');
    expect(bars.map(({ pixel, label }) => [pixel, label])).toEqual([
      [0, '1'],
      [200, '2'],
      [600, '3'],
      [1000, '4'],
      [1400, '5'],
    ]);
  });

  it('draws only bar lines where the beats are too close', () => {
    // A beat is 23.4 px at 120 bpm and 7.8 px at 360.
    const grid = songGrid(
      song([
        { beat: 0, bpm: 120 },
        { beat: 8, bpm: 360 },
        { beat: 24, bpm: 120 },
      ]),
      VIEW
    );
    const lines = linesOf(grid, 0, 600);
    const inside = lines.filter(({ pixel }) => pixel >= 187 && pixel < 312);
    expect(inside.map(({ barIndex, type }) => [barIndex, type])).toEqual([
      [2, 'major'],
      [3, 'major'],
      [4, 'major'],
      [5, 'major'],
    ]);
    expect(lines.filter(({ barIndex }) => barIndex === 1)).toHaveLength(4);
  });

  it('leaves out the label of a beat that the bar number before it would reach', () => {
    // The first beat is 12 px wide, under the 15 px of "1"; the others are 50 px.
    const grid = songGrid(
      song([
        { beat: 0, bpm: 500 },
        { beat: 1, bpm: 120 },
        { beat: 2, bpm: 120 },
      ]),
      { sampleRate: 48000, samplesPerPixel: 480 }
    );
    const labels = linesOf(grid, 0, 220).flatMap(({ label }) => (label ? [label] : []));
    expect(labels).toEqual(['1', '1.3', '1.4', '2', '2.2']);
  });

  it('snaps a place before a new time signature to its first bar, and leaves one before the song', () => {
    const grid = songGrid(
      song(
        [
          { beat: 0, bpm: 120 },
          { beat: 2, bpm: 60 },
        ],
        [
          { beat: 0, numerator: 4, denominator: 4 },
          { beat: 4, numerator: 3, denominator: 4 },
        ]
      ),
      VIEW
    );
    expect(snapTick(-2.2 * UNITS, 'smart', grid)).toBe(-2.2 * UNITS);
    expect(snapTick(-0.5, 'smart', grid)).toBe(0);
    expect(snapTick(3.9 * UNITS, 'smart', grid)).toBe(4 * UNITS);
    expect(snapTick(3.1 * UNITS, 'smart', grid)).toBe(3 * UNITS);
  });

  it('counts a very fast stretch by pixels, not by lines', { timeout: 5000 }, () => {
    const grid = songGrid(
      song([
        { beat: 0, bpm: 120 },
        { beat: 4, bpm: 1e10 },
        { beat: 2 ** 31, bpm: 120 },
      ]),
      VIEW
    );
    const range = { startPixel: 0, endPixel: 1000 };
    expect(linesOf(grid, 0, 1000).length).toBeLessThan(90);
    expect(beatStripeRanges({ ...grid, ...range }).length).toBeLessThan(90);
    expect(Number.isFinite(snapTick(5e13, 'smart', grid))).toBe(true);
  });

  it(
    'is the same drawn in pieces, never crowded, and is what "smart" snaps to',
    { timeout: 60_000 },
    () => {
      for (let seed = 1; seed <= 150; seed++) {
        const next = random(seed);
        const musicalTime = randomSong(next);
        const samplesPerPixel = 2 ** (6 + Math.floor(next() * 9));
        const grid = songGrid(musicalTime, { sampleRate: 48000, samplesPerPixel });
        const change = grid.pixelOf(grid.meterEntries[1].tick);
        const whole = linesOf(grid, 0, 3000);
        const pieces = [0, 1, 2].flatMap((i) => linesOf(grid, i * 1000, (i + 1) * 1000));
        expect(pieces, `seed ${seed}`).toEqual(whole);

        const labelled = whole.filter(({ label }) => label !== undefined);
        labelled.slice(1).forEach(({ pixel }, i) => {
          const { pixel: before, label } = labelled[i];
          expect(pixel - before, `seed ${seed}, label ${label}`).toBeGreaterThanOrEqual(
            7 * label!.length + 8 - 1
          );
        });
        whole.slice(1).forEach(({ pixel }, i) => {
          const gap = pixel - whole[i].pixel;
          // The first bar of a time signature is always drawn.
          if (pixel !== change) expect(gap, `seed ${seed}, at ${pixel}`).toBeGreaterThanOrEqual(11);
        });

        const pixels = whole.map(({ pixel }) => pixel);
        const end = pixels[pixels.length - 1];
        for (let i = 0; i < 40 && pixels.length > 2; i++) {
          const sample = next() * end * samplesPerPixel;
          const snapped = snapSample(sample, 'smart', {
            ...grid,
            scaleMode: 'beats',
            sampleRate: 48000,
            samplesPerPixel,
          });
          const at = Math.floor(Math.round(snapped) / samplesPerPixel);
          expect(pixels, `seed ${seed}, sample ${sample}`).toContain(at);
        }
      }
    }
  );
});

describe('a musical snap value in a song of several tempos', () => {
  it('goes to the beats of the song', () => {
    const grid = {
      ...songGrid(
        song([
          { beat: 0, bpm: 120 },
          { beat: 4, bpm: 60 },
        ]),
        VIEW
      ),
      scaleMode: 'temporal' as const,
      ...VIEW,
    };
    // Beat 6 is at 4 s: the 4.5 s that 120 bpm would give is no beat.
    expect(snapSample(4.3 * 48000, 'beat', grid)).toBeCloseTo(4 * 48000, 6);
    expect(snapSample(4.6 * 48000, 'beat', grid)).toBeCloseTo(5 * 48000, 6);
    expect(snapSample(4.3 * 48000, 'bar', grid)).toBeCloseTo(6 * 48000, 6);
  });
});
