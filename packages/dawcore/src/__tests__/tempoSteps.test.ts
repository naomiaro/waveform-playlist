import { describe, expect, it } from 'vitest';
import { segmentsBetween, TempoSteps } from '../workers/tempoSteps';

const RATE = 48000;
type Change = [tick: number, ticksPerSecond: number];
/** Seconds at a tick, for tempos from the ticks they start at. */
const mapOf = (changes: Change[]) => (tick: number) =>
  changes.reduce((seconds, [from, speed], i) => {
    const to = Math.min(tick, changes[i + 1]?.[0] ?? Infinity);
    return to > from ? seconds + (to - from) / speed : seconds;
  }, 0);

/** Steps over a tempo that can be changed behind them, and how often they asked for it. */
function steps(changes: Change[]) {
  const tempo = { secondsAt: mapOf(changes), calls: 0 };
  const made = new TempoSteps((tick) => {
    tempo.calls++;
    return tempo.secondsAt(tick);
  });
  const refresh = (view: Partial<Parameters<TempoSteps['refresh']>[0]> = {}) =>
    made.refresh({ callbacks: [], ticksPerPixel: 1, from: 0, to: 1000, ...view });
  refresh();
  return { made, tempo, refresh };
}

describe('TempoSteps', () => {
  it('has the edges of its steps where the tempo is even', () => {
    const { made } = steps([[0, 1920]]);
    expect(made.edges(0, 400).map(({ tick }) => tick)).toEqual([0, 80, 160, 240, 320, 400]);
    expect(made.edges(100, 170).map(({ tick }) => tick)).toEqual([100, 160, 170]);
  });

  it.each([
    [[101, 3840]],
    [
      [100, 3840],
      [140, 1920],
    ], // and back, around the middle of a step
    [
      [7, 1000],
      [233, 1001],
      [399, 4000],
    ],
  ] as Change[][])('has an edge at every tempo change, from %o on', (...changes) => {
    const secondsAt = mapOf([[0, 1920], ...changes]);
    const { made } = steps([[0, 1920], ...changes]);
    // A clip can start between two ticks.
    for (const startTick of [0, 3.4]) {
      const edges = made.edges(startTick, 400);
      expect(edges[0].tick).toBe(startTick);
      expect(edges[edges.length - 1].tick).toBe(400);
      for (let tick = 4; tick <= 400; tick += 0.25) {
        const i = edges.findIndex((edge) => edge.tick >= tick);
        const [a, b] = [edges[i - 1], edges[i]];
        const seconds = a.seconds + ((tick - a.tick) / (b.tick - a.tick)) * (b.seconds - a.seconds);
        expect(Math.abs(seconds - secondsAt(tick)) * RATE).toBeLessThan(0.01);
      }
    }
  });

  it('asks for a tempo that stays once, however many clips there are', () => {
    const { made, tempo, refresh } = steps([[0, 1920]]);
    made.edges(0, 80000);
    tempo.calls = 0;
    for (let clip = 0; clip < 6; clip++) made.edges(0, 80000);
    expect(tempo.calls).toBe(12); // where each starts and ends
    tempo.calls = 0;
    const { stamp } = made;
    refresh();
    // Each start, and the 13 steps on screen.
    expect(tempo.calls).toBeLessThan(1001 + 20);
    expect(made.stamp).toBe(stamp);
  });

  it('asks for fewer ticks where a pixel is longer than a step', () => {
    const { made, tempo, refresh } = steps([[0, 1920]]);
    refresh({ ticksPerPixel: 1000 }); // steps of 640
    tempo.calls = 0;
    expect(made.edges(0, 64000)).toHaveLength(101);
    expect(tempo.calls).toBeLessThan(210);
  });

  // Speeds whose seconds are exact, so that the ends of a step can stay the same.
  it.each([
    ['at a later step', [[4000, 4096]]],
    [
      'inside a step whose ends stay',
      [
        [510, 1024],
        [520, 2048],
      ],
    ],
  ] as [string, Change[]][])('finds a change behind the same callbacks %s', (name, changes) => {
    const blip: Change[] = [
      [490, 1024],
      [500, 2048],
    ];
    const { made, tempo, refresh } = steps([[0, 2048], ...blip]);
    made.edges(0, 8000);
    const { stamp } = made;
    refresh();
    expect(made.stamp).toBe(stamp);
    const isMoved = name.startsWith('inside');
    const after: Change[] = [[0, 2048], ...(isMoved ? [] : blip), ...changes];
    if (isMoved) expect(mapOf(after)(560)).toBe(tempo.secondsAt(560));
    tempo.secondsAt = mapOf(after);
    refresh();
    expect(made.stamp).not.toBe(stamp);
    expect(made.edges(0, 8000)).toEqual(steps(after).made.edges(0, 8000));
  });

  it('finds a change in a step that was even, and whose ends stay', () => {
    const { made, tempo, refresh } = steps([[0, 2048]]);
    made.edges(0, 8000);
    const { stamp } = made;
    const after: Change[] = [
      [0, 2048],
      [500, 1024],
      [516, 4096],
      [548, 2048],
    ];
    expect(mapOf(after)(560)).toBe(tempo.secondsAt(560));
    tempo.secondsAt = mapOf(after);
    refresh();
    expect(made.stamp).not.toBe(stamp);
    expect(made.edges(0, 8000)).toEqual(steps(after).made.edges(0, 8000));
  });

  it('finds a change inside a step off screen in the render that shows it', () => {
    const blipAt = (tick: number): Change[] => [
      [0, 2048],
      [tick, 1024],
      [tick + 10, 2048],
    ];
    const { made, tempo, refresh } = steps(blipAt(4010));
    made.edges(0, 8000);
    const { stamp } = made;
    tempo.secondsAt = mapOf(blipAt(4030));
    refresh();
    expect(made.stamp).toBe(stamp); // ticks 0 to 1000 are on screen
    refresh({ from: 3000, to: 4001 });
    expect(made.stamp).not.toBe(stamp);
    expect(made.edges(0, 8000)).toEqual(steps(blipAt(4030)).made.edges(0, 8000));
  });

  it('has none past the end, where the tempo changes later in that step', () => {
    const { made } = steps([
      [0, 1920],
      [510, 960],
    ]);
    expect(made.edges(400, 505).map(({ tick }) => tick)).toEqual(
      expect.arrayContaining([400, 480, 505])
    );
    const ticks = made.edges(400, 505).map(({ tick }) => tick);
    expect(ticks).toEqual([...new Set(ticks)].sort((a, b) => a - b));
    expect(ticks[ticks.length - 1]).toBe(505);
  });

  it('starts again with other callbacks', () => {
    const { made, refresh } = steps([[0, 1920]]);
    made.edges(0, 8000);
    const { stamp } = made;
    refresh({ callbacks: [() => 0] });
    expect(made.stamp).not.toBe(stamp);
  });
});

describe('TempoSteps over a tempo that glides', () => {
  /** From 1000 ticks a second, twice as fast after 40000 ticks. */
  const glide = (tick: number) => 40 * Math.log(1 + tick / 40000);
  function gliding(ticksPerPixel: number) {
    const { made, tempo, refresh } = steps([[0, 1000]]);
    tempo.secondsAt = glide;
    refresh({ ticksPerPixel });
    return { made, refresh, edges: () => made.edges(0, 40000) };
  }

  it.each([0.01, 1, 20, 1000])('at %d ticks a pixel is right to a part of a pixel', (zoom) => {
    const edges = gliding(zoom).edges();
    for (let i = 1; i < edges.length; i++) {
      const [a, b] = [edges[i - 1], edges[i]];
      const tick = (a.tick + b.tick) / 2;
      const pixel = zoom * (glide(tick + 0.5) - glide(tick - 0.5));
      const off = Math.abs((a.seconds + b.seconds) / 2 - glide(tick));
      expect(off).toBeLessThan(1.2 * Math.max(1e-4 * pixel, 2e-8));
    }
  });

  it('is cut less far out, and no finer than a sample needs close by', () => {
    const [far, near, closest, closer] = [1000, 1, 0.01, 0.001].map(
      (zoom) => gliding(zoom).edges().length
    );
    expect(far).toBeLessThan(near / 5);
    expect(near).toBeLessThan(closest);
    expect(closer).toBe(closest);
    expect(closest).toBeLessThan(30000); // of 40000 ticks
  });

  it('is cut again for a closer zoom, and not for one farther out', () => {
    const { made, refresh, edges } = gliding(20);
    edges();
    const { stamp } = made;
    refresh({ ticksPerPixel: 79 });
    expect(made.stamp).toBe(stamp);
    refresh({ ticksPerPixel: 20 });
    expect(made.stamp).toBe(stamp);
    refresh({ ticksPerPixel: 1 });
    expect(edges()).toEqual(gliding(1).edges());
  });
});

describe('segmentsBetween', () => {
  it('leaves out what is all before or after the audio', () => {
    const points = [-3, -1, 3, 7, 9].map((peak) => ({ pixel: peak + 3, peak }));
    expect(segmentsBetween(points, 5)).toEqual([
      { peakStart: 0, peakEnd: 3, pixelStart: 3, pixelEnd: 6 },
      { peakStart: 3, peakEnd: 5, pixelStart: 6, pixelEnd: 8 },
    ]);
  });

  it('starts and ends where the audio does', () => {
    const points = [
      { pixel: 0, peak: -1 },
      { pixel: 2, peak: 3 },
      { pixel: 4, peak: 7 },
      { pixel: 8, peak: 15 },
      { pixel: 9, peak: 17 },
    ];
    expect(segmentsBetween(points, 9)).toEqual([
      { peakStart: 0, peakEnd: 3, pixelStart: 0.5, pixelEnd: 2 },
      { peakStart: 3, peakEnd: 7, pixelStart: 2, pixelEnd: 4 },
      { peakStart: 7, peakEnd: 9, pixelStart: 4, pixelEnd: 5 },
    ]);
  });
});
