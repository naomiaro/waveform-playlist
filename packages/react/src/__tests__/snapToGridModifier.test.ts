import { describe, it, expect, vi } from 'vitest';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';
import type { TimelineAxis } from '@waveform-playlist/core';
import { evenBars, evenTime } from './helpers/evenTime';

// The modifier takes the function it snaps by; what a snap does is core's.
function apply(
  options: { snap: (pos: number) => number; axis: TimelineAxis },
  transform: { x: number; y: number },
  data: Record<string, unknown>
) {
  const modifier = Object.assign(Object.create(SnapToGridModifier.prototype), { options });
  return modifier.apply({ transform, source: { data } });
}

describe('SnapToGridModifier', () => {
  it('snaps the absolute position and returns the delta to it', () => {
    const snap = vi.fn((pos: number) => Math.round(pos / 1000) * 1000);
    const result = apply({ snap, axis: evenTime(10) }, { x: 250, y: 7 }, { startSample: 400 });
    // 400 + 250 * 10 = 2900 -> 3000; the delta is (3000 - 400) / 10.
    expect(snap).toHaveBeenCalledWith(2900);
    expect(result).toEqual({ x: 260, y: 0 });
  });

  it('snaps the delta when there is no start', () => {
    const snap = vi.fn((pos: number) => Math.round(pos / 1000) * 1000);
    const result = apply({ snap, axis: evenTime(10) }, { x: 140, y: 7 }, {});
    expect(snap).toHaveBeenCalledWith(1400);
    expect(result).toEqual({ x: 100, y: 0 });
  });

  it('leaves a clip off the grid where it is while the pointer is at its press', () => {
    // A finger held on a clip starts its drag with no move at all (#1264).
    const snap = vi.fn((pos: number) => Math.round(pos / 1000) * 1000);
    const result = apply({ snap, axis: evenTime(10) }, { x: 0, y: 7 }, { startSample: 400 });
    expect(result).toEqual({ x: 0, y: 0 });
  });

  it.each([
    ['even time', evenTime(333)],
    [
      'even bars',
      evenBars(
        [
          { beat: 0, bpm: 120 },
          { beat: 4, bpm: 61 },
        ],
        16
      ),
    ],
  ])('moves nothing by a snap that leaves the place as it is, in %s', (_n, axis) => {
    for (const startSample of [0, 47999, 123456.789]) {
      for (const x of [1, 133, -7.3, 100 / 3]) {
        expect(apply({ snap: (pos) => pos, axis }, { x, y: 0 }, { startSample })).toEqual({
          x,
          y: 0,
        });
      }
    }
  });

  it('leaves a boundary trim to the drag handler', () => {
    const snap = vi.fn((pos: number) => pos + 1);
    const transform = { x: 5, y: 2 };
    expect(
      apply({ snap, axis: evenTime(10) }, transform, { boundary: 'left', startSample: 0 })
    ).toBe(transform);
    expect(snap).not.toHaveBeenCalled();
  });
});
