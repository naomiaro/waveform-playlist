import { describe, it, expect } from 'vitest';
import {
  BEAT_UNITS_PER_QUARTER as UNITS,
  beatStripeRanges,
  clipTimelineSamples,
  computeMusicalTicks,
  meterUnits,
  snapSample,
  snapTick,
  songGrid as gridOn,
  timeAxis,
  tempoOf,
  type MusicalTime,
  type SnapTo,
  snapTickToGrid,
  type SongGrid,
  type TempoChange,
} from '../index';

const VIEW = { sampleRate: 48000, samplesPerPixel: 1024 };
const song = (tempos: TempoChange[], meters: MusicalTime['meters'] = []): MusicalTime => ({
  tempos,
  meters,
});
type View = { sampleRate: number; samplesPerPixel: number };
/** The grid of a song where time is evenly spaced. */
const songGrid = (musicalTime: MusicalTime, { sampleRate, samplesPerPixel }: View) =>
  gridOn(musicalTime, timeAxis.create({ tempos: musicalTime.tempos, sampleRate, samplesPerPixel }));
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
      bpm: next() < 0.2 ? 600 + next() * 400 : 30 + next() * 250,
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

  it('counts a list that was changed in place again', () => {
    const meters = [{ beat: 0, numerator: 4, denominator: 4 }];
    meterUnits(meters);
    meters[0].numerator = 3;
    expect(meterUnits(meters)).toEqual([{ tick: 0, numerator: 3, denominator: 4 }]);
    meters.push({ beat: 6, numerator: 2, denominator: 4 });
    expect(meterUnits(meters)).toHaveLength(2);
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
    // The first beat of bar 101 has 26 px, under the 29 px of "101"; every other has 50.
    const grid = songGrid(
      song([
        { beat: 0, bpm: 60 },
        { beat: 400, bpm: (60 * 50) / 26 },
        { beat: 401, bpm: 60 },
      ]),
      { sampleRate: 48000, samplesPerPixel: 960 }
    );
    const onBeat = linesOf(grid, 19950, 20130).filter(({ beat }) => beat !== undefined);
    expect(onBeat.map(({ pixel, label }) => [pixel, label])).toEqual([
      [19950, '100.4'],
      [20000, '101'],
      [20026, undefined],
      [20076, '101.3'],
      [20126, '101.4'],
    ]);
  });

  it('draws every second, fourth … bar line where bars are too close, by a count of all of them', () => {
    const [from, to] = [8, 8 + 4 * 400];
    // A slow song with a fast stretch, at a zoom that draws the slow beats 47 px wide.
    for (const slow of [60, 30, 12, 5, 1]) {
      const bpm = 1000;
      const samplesPerPixel = (1024 * 60) / slow;
      const grid = songGrid(
        song([
          { beat: 0, bpm: slow },
          { beat: from, bpm },
          { beat: to, bpm: slow },
        ]),
        { ...VIEW, samplesPerPixel }
      );
      const at = (bar: number) => grid.axis!.pixelAt(bar * 4 * UNITS);
      const expected: number[] = [];
      for (let bar = 0; bar <= to / 4 + 8; bar++) {
        let power = 1;
        while (bar > 0 && bar % (power * 2) === 0) power *= 2;
        const hasRoom = at(bar) - at(bar - power) >= 12 && at(bar + power) - at(bar) >= 12;
        if (bar === 0 || hasRoom) expected.push(bar);
      }
      const drawn = linesOf(grid, 0, Math.ceil(at(to / 4 + 8)) + 1).filter(
        ({ type }) => type === 'major'
      );
      expect(
        drawn.map(({ barIndex }) => barIndex),
        `${slow} bpm`
      ).toEqual(expected);
      expect(expected.some((bar) => bar > from / 4 && bar < to / 4)).toBe(true);
    }
  });

  it('draws a stripe wherever a beat has 12 px, by a count of all of them', () => {
    const ends = [1201.5, 1202.5, 1203.25, 1204.5];
    // From 5 bpm on, a beat of the stretch is under a pixel and many are passed at once.
    for (const [slow, to] of [120, 20, 5, 1].flatMap((b) => ends.map((e) => [b, e]))) {
      const bpm = 1000;
      const grid = songGrid(
        song([
          { beat: 0, bpm: slow },
          { beat: 9.5, bpm },
          { beat: to, bpm: slow },
        ]),
        { ...VIEW, samplesPerPixel: (1024 * 60) / slow }
      );
      const [start, end] = [0, Math.ceil(grid.axis!.pixelAt(1220 * UNITS))];
      const expected: { start: number; end: number }[] = [];
      for (let beat = 0; grid.pixelOf(beat * UNITS) < end; beat += 2) {
        const [a, b] = [beat, beat + 1].map((n) => n * UNITS);
        if (grid.axis!.pixelAt(b) - grid.axis!.pixelAt(a) >= 12) {
          expected.push({ start: grid.pixelOf(a), end: grid.pixelOf(b) });
        }
      }
      expect(
        beatStripeRanges({ ...grid, startPixel: start, endPixel: end }),
        `${slow} bpm`
      ).toEqual(expected);
    }
  });

  it('snaps to the first bar of a time signature that begins in a very fast stretch', () => {
    // A bar of the stretch is 0.19 px, and none of its lines has room but that first bar.
    const meters = [0, 104].map((beat) => ({ beat, numerator: 4, denominator: 4 }));
    const tempos = [1, 1000, 1].map((bpm, i) => ({ beat: [0, 8, 136][i], bpm }));
    const grid = songGrid(song(tempos, meters), { ...VIEW, samplesPerPixel: 1024 * 60 });
    expect(snapTick(60.5 * UNITS, 'smart', grid)).toBe(104 * UNITS);
  });

  it(
    'snaps to the nearest line drawn in a fast stretch where time signatures begin',
    { timeout: 60_000 },
    () => {
      for (let seed = 1; seed <= 200; seed++) {
        const next = random(seed);
        const slow = 1 + next() * 4;
        const [from, to] = [8 + Math.floor(next() * 8), 200 + Math.floor(next() * 200)];
        const tempos = [slow, 500 + next() * 500, slow].map((bpm, i) => ({
          beat: [0, from, to][i],
          bpm,
        }));
        // All of them 4/4, so that a bar begins at every fourth beat.
        const bars = [0, 1, 2, 3].map((i) => i && 4 * (4 + i * 12 + Math.floor(next() * 10)));
        const meters = bars.map((beat) => ({ beat, numerator: 4, denominator: 4 }));
        // A slow beat is 23 px: beats and bars are drawn, and nothing between.
        const view = { sampleRate: 48000, samplesPerPixel: (1024 * 120) / slow };
        const grid = songGrid(song(tempos, meters), view);
        const end = Math.ceil(grid.axis!.pixelAt((to + 8) * UNITS));
        const drawn = linesOf(grid, 0, end).map(
          ({ barIndex, beat = 0 }) => (barIndex * 4 + (beat % 4)) * UNITS
        );
        for (let i = 0; i < 60; i++) {
          const tick = (from + next() * (to - from)) * UNITS;
          const at = grid.axis!.pixelAt(tick);
          const distance = (line: number) => Math.abs(grid.axis!.pixelAt(line) - at);
          const nearest = drawn.reduce((a, b) => (distance(b) <= distance(a) ? b : a));
          expect(snapTick(tick, 'smart', grid), `seed ${seed}, tick ${tick}`).toBe(nearest);
        }
      }
    }
  );

  it('leaves a place that is past every view', { timeout: 5000 }, () => {
    const tempos = [120, 1].map((bpm, i) => ({ beat: i * 4, bpm }));
    expect(snapTick(1e200, 'smart', songGrid(song(tempos), VIEW))).toBe(1e200);
  });

  it('draws beats that are 12 px apart, however that was rounded', () => {
    for (let bpm = 90; bpm < 150; bpm++) {
      const tempos = [0, 6, 13].map((beat) => ({ beat, bpm }));
      const view = { sampleRate: 48000, samplesPerPixel: (60 / bpm) * (48000 / 12) };
      const lines = linesOf(songGrid(song(tempos), view), 0, 600);
      expect(lines, `${bpm} bpm`).toHaveLength(
        linesOf(songGrid(song([tempos[0]]), view), 0, 600).length
      );
    }
  });

  it.each([1, 1000])(
    'draws and snaps in a song with a tempo of %d bpm, without a throw',
    { timeout: 10_000 },
    (extreme) => {
      const places = [-5, 0, 1000, 1e6, 1e15, 1e200, Infinity, NaN];
      for (const bpms of [[extreme], [120, extreme, 120], [120, 120, extreme], [extreme, 120]]) {
        const tempos = bpms.map((bpm, i) => ({ beat: i * 4, bpm }));
        for (const samplesPerPixel of [1, 1024, 1e9]) {
          const view = { sampleRate: 48000, samplesPerPixel };
          const grid = songGrid(song(tempos), view);
          for (const startPixel of [0, 1e6]) {
            const range = { startPixel, endPixel: startPixel + 1000 };
            expect(linesOf(grid, startPixel, range.endPixel).length).toBeLessThan(200);
            expect(beatStripeRanges({ ...grid, ...range }).length).toBeLessThan(200);
          }
          for (const snapTo of ['smart', 'beat', 'bar', '1/8T'] as const) {
            for (const sample of places) {
              const snapped = snapSample(sample, snapTo, { ...grid, ...view, scaleMode: 'beats' });
              if (Number.isFinite(sample)) expect(Number.isFinite(snapped)).toBe(true);
              else expect(snapped).toBe(sample);
            }
          }
        }
      }
    }
  );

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
    const view = { ...VIEW, samplesPerPixel: 1e9 };
    const grid = songGrid(
      song([
        { beat: 0, bpm: 120 },
        { beat: 4, bpm: 1000 },
        { beat: 2 ** 31, bpm: 120 },
      ]),
      view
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

  // Beat 2 is at 1 s, where the tempo halves: bars at 0 and 3 s.
  const slower = song([
    { beat: 0, bpm: 120 },
    { beat: 2, bpm: 60 },
  ]);
  const at = (musicalTime: MusicalTime, samplesPerPixel = 1024) => {
    const view = { sampleRate: 48000, samplesPerPixel };
    const grid = { ...songGrid(musicalTime, view), scaleMode: 'beats' as const, ...view };
    return { grid, snap: (s: number, to: SnapTo) => snapSample(s * 48000, to, grid) / 48000 };
  };

  it('goes to the line that is nearest on the timeline, not in beats', () => {
    const { grid, snap } = at(slower);
    expect(snap(1.1, 'bar')).toBe(0);
    expect(snap(1.49, 'bar')).toBe(0);
    expect(snap(1.51, 'bar')).toBeCloseTo(3, 9);
    // The middle goes to the later one.
    expect(snap(1.5, 'bar')).toBeCloseTo(3, 9);
    expect(snapTick(2.1 * UNITS, 'bar', grid)).toBe(0);
    // Without an axis the ticks are evenly spaced.
    expect(snapTick(2.1 * UNITS, 'bar', { ...grid, axis: undefined })).toBe(4 * UNITS);
  });

  it('gives the middle of a beat to the later line, as at one tempo, and leaves a line where it is', () => {
    for (let bpm = 90; bpm < 150; bpm++) {
      const { grid } = at(song([0, 3].map((beat) => ({ beat, bpm }))));
      for (let beat = 0; beat < 40; beat++) {
        expect(snapTick((beat + 0.5) * UNITS, 'beat', grid)).toBe((beat + 1) * UNITS);
      }
    }
  });

  it.each([NaN, Infinity, -Infinity])('leaves %d as it is, with every value', (sample) => {
    const { grid } = at(slower);
    for (const to of ['sample', 'second', 'smart', 'bar'] as const) {
      expect(snapSample(sample, to, grid)).toBe(sample);
    }
  });

  it('a tie goes to the later line at one tempo too, however the seconds were rounded', () => {
    // 34.666… s is the middle of bars 6 and 7 at 45 bpm.
    for (const tempos of [[0], [0, 4]].map((beats) => beats.map((beat) => ({ beat, bpm: 45 })))) {
      const { snap } = at(song(tempos));
      expect(snap(104 / 3, 'bar')).toBeCloseTo(112 / 3, 9);
    }
  });

  it.each([NaN, Infinity, -Infinity])('leaves tick %d as it is', (tick) => {
    const { grid } = at(slower);
    expect(snapTickToGrid(tick, '1/8', grid.meterEntries, grid.ppqn)).toBe(tick);
    expect(snapTick(tick, 'bar', grid)).toBe(tick);
  });

  it('leaves a place where a denominator of 0 gives no grid', () => {
    const { grid } = at(slower);
    const wrong = { ...grid, meterEntries: [{ tick: 0, numerator: 4, denominator: 0 }] };
    for (const to of ['bar', 'beat', '1/8', 'smart'] as const) {
      expect(snapTick(1.1 * UNITS, to, wrong)).toBe(1.1 * UNITS);
      expect(snapTickToGrid(1.1 * UNITS, to, wrong.meterEntries, wrong.ppqn)).toBe(1.1 * UNITS);
      expect(snapSample(48000, to, { ...wrong, tempo: { ...grid.tempo, ...wrong } })).toBe(48000);
    }
  });

  it('"smart" goes to the nearest line drawn', () => {
    // 4.7 px a beat, then 2.3: bars and no beats.
    const { snap } = at(slower, 4800);
    expect(snap(1.1, 'smart')).toBe(0);
    expect(snap(1.6, 'smart')).toBeCloseTo(3, 9);
  });

  it('a place just under the middle goes back, also where a unit of the beat grid is long', () => {
    // A beat is 60 s, and a unit of the grid nine samples.
    const { snap } = at(song([{ beat: 0, bpm: 1 }]));
    expect(snap(30 - 0.00005, 'beat')).toBe(0);
    expect(snap(30 + 0.00005, 'beat')).toBeCloseTo(60, 6);
  });

  it('is the nearest line in random songs, and stays there', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 100; seed++) {
      const next = random(seed);
      const musicalTime = randomSong(next);
      const { grid, snap } = at(musicalTime, 2 ** (6 + Math.floor(next() * 9)));
      const tempo = tempoOf(musicalTime);
      const change = musicalTime.meters[1];
      const [{ numerator, denominator }] = musicalTime.meters;
      const end = tempo.beatToSeconds(change.beat);
      for (const [to, step] of [
        ['bar', (numerator * 4) / denominator],
        ['beat', 4 / denominator],
      ] as const) {
        const lines: number[] = [];
        for (let i = 0; i * step <= change.beat + 1e-9; i++)
          lines.push(tempo.beatToSeconds(i * step));
        for (let i = 0; i < 30; i++) {
          const place = next() * end;
          const snapped = snap(place, to);
          const least = Math.min(...lines.map((line) => Math.abs(line - place)));
          expect(Math.abs(snapped - place), `seed ${seed}, ${to} at ${place}`).toBeCloseTo(
            least,
            6
          );
          expect(snap(snapped, to)).toBeCloseTo(snapped, 9);
        }
      }
      // "smart" never passes the first bar of a time signature.
      const tick = grid.meterEntries[1].tick;
      expect(snapTick(tick - 1, 'smart', grid)).toBeLessThanOrEqual(tick);
    }
  });
});
