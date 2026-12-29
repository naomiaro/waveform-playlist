// What a pointer does on even bars, where a pixel is a stretch of beats: the drop, the
// trim, the snap. Even time is covered by the tests of each function.
import { describe, expect, it, vi } from 'vitest';
import {
  beatUnits,
  clipEndUnits,
  clipTimeUnits,
  createClipFromSeconds,
  secondsMoved,
  tempoOf,
  type TempoChange,
} from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';
import { calculateBoundaryTrim } from '../utils/boundaryTrim';
import { moveDeltaSeconds } from '../utils/moveDelta';
import { track } from './helpers/engineHarness';
import { evenBars } from './helpers/evenTime';

/** Beat 4, at 2 s and 200 px, is where 120 bpm becomes 60. */
const STEP: TempoChange[] = [
  { beat: 0, bpm: 120 },
  { beat: 4, bpm: 60 },
];
const RAMP: TempoChange[] = [
  { beat: 0, bpm: 90 },
  { beat: 16, bpm: 173, interpolation: 'linear' },
  { beat: 40, bpm: 61 },
];
const RATE = 48000;
const axis = evenBars(STEP);

const clip = (id: string, start: number, duration: number) => ({
  ...createClipFromSeconds({ start, duration, sourceDuration: duration }),
  id,
});
type Operation = Parameters<ClipCollisionModifier['apply']>[0];
const dragOf = (x: number, data: Record<string, unknown>) =>
  ({ transform: { x, y: 0 }, source: { data } }) as unknown as Operation;

describe('a drop on even bars', () => {
  it('is as many beats on as pixels, in the seconds of where it lands', () => {
    // From beat 2 (1 s), 200 px to beat 6: 2 s, and two beats of a second each.
    expect(moveDeltaSeconds(200, axis, 1)).toBeCloseTo(3, 9);
    expect(moveDeltaSeconds(-100, axis, 4)).toBeCloseTo(-2, 9);
    expect(moveDeltaSeconds(0, axis, 1.2345678)).toBe(0);
  });

  it('against its neighbour touches it, at every tempo and zoom', () => {
    let seed = 20261228;
    const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (const tempos of [STEP, RAMP]) {
      for (const samplesPerPixel of [1, 80, 333, 1024, 4096]) {
        const drawn = evenBars(tempos, samplesPerPixel);
        for (let i = 0; i < 100; i++) {
          const a = clip('a', random() * 20, 0.1 + random() * 5);
          const b = clip('b', a.start + a.duration + 0.01 + random() * 10, 1);
          const arrangement = createArrangement();
          arrangement.setMusicalTime({ tempos, meters: [] });
          arrangement.addTrack({ ...track('t', [a, b]), timebase: 'seconds' });
          const modifier = new ClipCollisionModifier({} as never, { arrangement, axis: drawn });
          const { x } = modifier.apply(dragOf(1e8, { clipId: 'a', trackId: 't' }));
          arrangement.moveClip('a', moveDeltaSeconds(x, drawn, a.start));
          const [moved, neighbour] = arrangement.getTracks()[0].clips;
          expect(clipEndUnits(moved as typeof a), `${samplesPerPixel} #${i}`).toBe(
            clipTimeUnits(neighbour.start!)
          );
        }
      }
    }
  });
});

describe('a snapped move on even bars', () => {
  it('to the line where a neighbour begins or ends touches it', () => {
    for (const tempos of [[{ beat: 0, bpm: 110 }], STEP, RAMP]) {
      const tempo = tempoOf({ tempos });
      for (const samplesPerPixel of [1, 80, 1024, 8192]) {
        const drawn = evenBars(tempos, samplesPerPixel);
        for (let beat = 5; beat < 45; beat++) {
          const line = tempo.beatToSeconds(beat);
          // To the right up to where `b` begins, to the left up to where it ends.
          for (const isRight of [true, false]) {
            const at = tempo.beatToSeconds(isRight ? beat - 2.3 : beat + 2.3);
            const a = clip('a', at, 0.3);
            const b = isRight ? clip('b', line, 1) : clip('b', line - 0.5, 0.5);
            const arrangement = createArrangement();
            arrangement.setMusicalTime({ tempos, meters: [] });
            arrangement.addTrack({ ...track('t', [a, b]), timebase: 'seconds' });
            const modifier = new ClipCollisionModifier({} as never, { arrangement, axis: drawn });
            // An end of `a` to the line, as a snap of an app's own asks.
            const to = isRight ? line - a.duration : line;
            const x = drawn.pixelAtSeconds(to) - drawn.pixelAtSeconds(a.start);
            const held = modifier.apply(dragOf(x, { clipId: 'a', trackId: 't' }));
            arrangement.moveClip('a', moveDeltaSeconds(held.x, drawn, a.start));
            const clips = arrangement.getTracks()[0].clips as (typeof a)[];
            const [first, second] = [...clips].sort((one, other) => one.start - other.start);
            expect(clipEndUnits(first), `${samplesPerPixel} ${beat} ${isRight}`).toBe(
              clipTimeUnits(second.start)
            );
          }
        }
      }
    }
  });

  it('lands on the beat, which is on no sample', () => {
    // At 110 bpm no beat but every 11th is on a whole sample of 48000 Hz.
    const tempos: TempoChange[] = [{ beat: 0, bpm: 110 }];
    const drawn = evenBars(tempos);
    const tempo = tempoOf({ tempos });
    const start = tempo.beatToSeconds(1);
    const asked: number[] = [];
    const toBeat5 = (sample: number) => {
      asked.push(sample);
      return tempo.beatToSeconds(5) * RATE;
    };
    const modifier = new SnapToGridModifier({} as never, { snap: toBeat5, axis: drawn });
    const { x } = modifier.apply(dragOf(190, { startSample: start * RATE }) as never);
    // 190 px of 50 to a beat.
    expect(asked[0] / RATE).toBeCloseTo(tempo.beatToSeconds(1 + 190 / 50), 6);
    expect(x).toBeCloseTo(4 * drawn.pixelAtBeat(1), 6);
    const dropped = start + moveDeltaSeconds(x, drawn, start);
    expect(beatUnits(tempo.secondsToBeat(dropped))).toBe(beatUnits(5));
  });

  it.each(['seconds', 'beats'] as const)(
    'stays on the line where no neighbour is in the way, on a track in %s',
    (timebase) => {
      let seed = 7;
      const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      for (const tempos of [[{ beat: 0, bpm: 110 }], STEP, RAMP]) {
        const tempo = tempoOf({ tempos });
        for (const samplesPerPixel of [80, 1024, 8192]) {
          const drawn = evenBars(tempos, samplesPerPixel);
          const toBeat = (sample: number) =>
            tempo.beatToSeconds(Math.round(tempo.secondsToBeat(sample / RATE))) * RATE;
          for (let i = 0; i < 60; i++) {
            const arrangement = createArrangement();
            arrangement.setMusicalTime({ tempos, meters: [] });
            arrangement.addTrack({ ...track('t', [clip('a', random() * 20, 2)]), timebase });
            const start = arrangement.getTracks()[0].clips[0].start!;
            const source = { clipId: 'a', trackId: 't', startSample: start * RATE };
            const snapped = new SnapToGridModifier({} as never, {
              snap: toBeat,
              axis: drawn,
            }).apply(dragOf(random() * 400, source));
            const { x } = new ClipCollisionModifier({} as never, {
              arrangement,
              axis: drawn,
            }).apply(dragOf(snapped.x, source));
            // Beat 0 holds the clip as a neighbour does: a hair past it.
            const isAtStart = Math.abs(start + secondsMoved(drawn, start, snapped.x)) < 1e-6;
            if (isAtStart) expect(Math.abs(x - snapped.x)).toBeLessThan(0.02);
            else expect(x).toBe(snapped.x);
            arrangement.moveClip('a', moveDeltaSeconds(x, drawn, start));
            const moved = arrangement.getTracks()[0].clips[0].start!;
            const beat = tempo.secondsToBeat(moved);
            expect(Math.abs(moved - tempo.beatToSeconds(Math.round(beat)))).toBeLessThan(2e-8);
          }
        }
      }
    }
  );

  it('without an axis is left where the pointer is, and says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const modifier = new SnapToGridModifier({} as never, { snap: () => 0 } as never);
    for (const x of [10, 20]) expect(modifier.apply(dragOf(x, { startSample: 5 })).x).toBe(x);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('SnapToGridModifier needs an `axis`')
    );
    warn.mockRestore();
  });
});

describe('a trim on even bars', () => {
  it.each([
    // The end at beat 6 (4 s), 50 px on: a beat of a second.
    ['right', 50, { start: 1, duration: 4 }],
    // The start at beat 2 (1 s), 50 px on: a beat of half a second.
    ['left', 50, { start: 1.5, duration: 2.5 }],
  ] as const)('moves the %s edge by the beats of the pixels', (boundary, pixelDelta, expected) => {
    const held = {
      ...createClipFromSeconds({ start: 1, duration: 3, offset: 1, sourceDuration: 10 }),
      id: 'c',
    };
    const trimmed = calculateBoundaryTrim({
      originalClip: held,
      clip: held,
      pixelDelta,
      axis,
      boundary,
      sortedClips: [held],
      sortedIndex: 0,
      tempo: tempoOf({ tempos: STEP }),
    });
    expect(trimmed.start).toBeCloseTo(expected.start, 6);
    expect(trimmed.duration).toBeCloseTo(expected.duration, 6);
  });
});
