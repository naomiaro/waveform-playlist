import { describe, it, expect } from 'vitest';
import { clipTimeSeconds } from '@waveform-playlist/core';
import type { AudioClip, LoadingClip } from '@waveform-playlist/core';
import {
  constrainClipDrag as dragSeconds,
  constrainBoundaryTrim as trimSeconds,
  trackClipSpans,
} from '../operations/clipOperations';
import { sampleClip, toSamples } from './helpers/samples';
import { steadyTempo } from './helpers/tempo';

// The cases count in whole samples at RATE; the functions take seconds.
const RATE = 48000;
const at = (samples: number) => samples / RATE;
const constrainClipDrag = (
  clip: Parameters<typeof dragSeconds>[0],
  delta: number,
  sorted: Parameters<typeof dragSeconds>[2],
  index: number
) => toSamples(dragSeconds(clip, at(delta), sorted, index, steadyTempo()), RATE);
const constrainBoundaryTrim = (
  clip: Parameters<typeof trimSeconds>[0],
  delta: number,
  boundary: 'left' | 'right',
  sorted: Parameters<typeof trimSeconds>[3],
  index: number,
  minDuration: number
) =>
  toSamples(
    trimSeconds(clip, at(delta), boundary, sorted, index, at(minDuration), steadyTempo()),
    RATE
  );

function clip(id: string, startSample: number, durationSamples: number): AudioClip {
  return {
    ...sampleClip({
      startSample,
      durationSamples,
      offsetSamples: 0,
      sampleRate: RATE,
      sourceDurationSamples: 10 * RATE,
    }),
    id,
  };
}

describe('the constraints never push a clip (#859)', () => {
  // A [0, 88960) already lies over B [72000, 120000): data from before #859.
  const a = clip('a', 0, 88960);
  const b = clip('b', 72000, 48000);

  it('a move of 0 next to an overlapping clip changes nothing (it was a negative start)', () => {
    expect(constrainClipDrag(a, 0, [a, b], 0)).toBe(0);
  });

  it('a clip can move away from a clip it overlaps, not further in', () => {
    const later = clip('a2', 30000, 58960);
    expect(constrainClipDrag(later, -10000, [later, b], 0)).toBe(-10000);
    expect(constrainClipDrag(later, 5000, [later, b], 0)).toBe(0);
  });

  it('a trim of 0 at an overlapping neighbour changes nothing (it shortened the clip)', () => {
    expect(constrainBoundaryTrim(a, 0, 'right', [a, b], 0, 4800)).toBe(0);
  });

  it('a right edge in a neighbour can be pulled out of it, not pushed further', () => {
    expect(constrainBoundaryTrim(a, -20000, 'right', [a, b], 0, 4800)).toBe(-20000);
    expect(constrainBoundaryTrim(a, 1000, 'right', [a, b], 0, 4800)).toBe(0);
  });

  it('a left edge in the previous clip can be pulled out of it, not pushed further', () => {
    const c = clip('c', 80000, 40000);
    expect(constrainBoundaryTrim(c, 0, 'left', [a, c], 1, 4800)).toBe(0);
    expect(constrainBoundaryTrim(c, -1000, 'left', [a, c], 1, 4800)).toBe(0);
    expect(constrainBoundaryTrim(c, 10000, 'left', [a, c], 1, 4800)).toBe(10000);
  });

  it('a clip shorter than the minimum is not lengthened by a trim of 0', () => {
    const short = clip('s', 1000, 100);
    expect(constrainBoundaryTrim(short, 0, 'right', [short], 0, 4800)).toBe(0);
    expect(constrainBoundaryTrim(short, 0, 'left', [short], 0, 4800)).toBe(0);
  });

  it('a negative start never goes lower, whatever the neighbours', () => {
    const negative = clip('n', -500, 1000);
    expect(constrainClipDrag(negative, -100, [negative], 0)).toBe(0);
    expect(constrainClipDrag(negative, 200, [negative], 0)).toBe(200);
  });

  it('valid clips are constrained as before', () => {
    const x = clip('x', 1000, 1000);
    const y = clip('y', 5000, 1000);
    expect(constrainClipDrag(x, 10000, [x, y], 0)).toBe(3000);
    expect(constrainClipDrag(y, -10000, [x, y], 1)).toBe(-3000);
    expect(constrainClipDrag(x, -10000, [x, y], 0)).toBe(-1000);
  });
});

describe('trackClipSpans: what a move or a trim collides with (#859)', () => {
  const loaded = clip('a', 0, 48000);
  const withDuration: LoadingClip = { id: 'b', src: 'b.mp3', start: 1.5, duration: 1 };
  const unknownLength: LoadingClip = { id: 'c', src: 'c.mp3', start: 3 };
  const unusable: LoadingClip = { id: 'd', src: 'd.mp3', start: -1, duration: 1 };

  it('loaded clips are themselves; loading clips are their spans, in time order', () => {
    const spans = trackClipSpans([unknownLength, withDuration, unusable, loaded]);
    expect(spans[0]).toBe(loaded);
    expect(spans.map((s) => [s.id, s.start, s.duration])).toEqual([
      ['a', 0, 1],
      ['b', 1.5, 1],
      // Only its start is known: it holds that one unit of the clip-time grid.
      ['c', 3, clipTimeSeconds(1)],
    ]);
  });

  it('a move of a loaded clip stops at a loading clip of known length', () => {
    const spans = trackClipSpans([loaded, withDuration]);
    expect(constrainClipDrag(loaded, 40960, spans, spans.indexOf(loaded))).toBe(24000);
  });

  it('a trim stops at the start of a clip of unknown length', () => {
    const spans = trackClipSpans([loaded, unknownLength]);
    expect(constrainBoundaryTrim(loaded, 10 * RATE, 'right', spans, 0, 4800)).toBe(96000);
  });

  it('the same clips array gives the same array; a copy of it gives another', () => {
    const clips = [loaded, withDuration];
    expect(trackClipSpans(clips)).toBe(trackClipSpans(clips));
    expect(trackClipSpans([...clips])).not.toBe(trackClipSpans(clips));
  });
});
