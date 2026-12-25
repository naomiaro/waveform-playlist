import { describe, expect, it } from 'vitest';
import { tempoEdges } from '../workers/segments';

const RATE = 48000;
/** Seconds at a tick, for tempos in ticks per second from the ticks they start at. */
const mapOf = (changes: [tick: number, speed: number][]) => (tick: number) =>
  changes.reduce((seconds, [from, speed], i) => {
    const to = Math.min(tick, changes[i + 1]?.[0] ?? Infinity);
    return to > from ? seconds + (to - from) / speed : seconds;
  }, 0);
const span = { startTick: 0, endTick: 400, step: 80 };

describe('tempoEdges', () => {
  it('are the steps where the tempo is even, and without a rate', () => {
    const ticks = (seconds: (tick: number) => number, rate?: number) =>
      tempoEdges(span, seconds, rate).map(({ tick }) => tick);
    expect(ticks(mapOf([[0, 1920]]), RATE)).toEqual([0, 80, 160, 240, 320, 400]);
    expect(
      ticks(
        mapOf([
          [0, 1920],
          [100, 3840],
        ])
      )
    ).toEqual([0, 80, 160, 240, 320, 400]);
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
  ] as [number, number][][])('have one at every tempo change, from %o on', (...changes) => {
    const secondsAt = mapOf([[0, 1920], ...changes]);
    // A clip can start between two ticks.
    for (const startTick of [0, 3.4]) {
      const edges = tempoEdges({ ...span, startTick }, secondsAt, RATE);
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
});
