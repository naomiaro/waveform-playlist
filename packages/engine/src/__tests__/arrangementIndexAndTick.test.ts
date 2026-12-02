/**
 * `reorderTrack` takes an integer index, and `setTempo` an `atTick` that is a
 * tick (#934, after the number rule of #985): anything else throws before
 * anything changes. An out-of-range INTEGER index is clamped, on purpose.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack } from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '../index';
import type { Arrangement } from '../index';
import { recordingAdapter } from './helpers/recordingAdapter';

const track = (id: string): ArrangementTrack => ({ ...createTrack({ name: id, clips: [] }), id });
const order = (a: Arrangement) =>
  a
    .getTracks()
    .map((t) => t.id)
    .join('');
const three = () => createArrangement({ tracks: [track('A'), track('B'), track('C')] });

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const notAnIndex: Array<[string, unknown]> = [
  ['NaN', NaN],
  ['Infinity', Infinity],
  ['-Infinity', -Infinity],
  ['a fraction', 1.5],
  ['a numeric string', '2'],
  ['null', null],
  ['undefined', undefined],
];

describe('reorderTrack takes an integer index', () => {
  it.each(notAnIndex)('%s throws a TypeError and changes nothing', (_label, value) => {
    const a = three();
    const listener = vi.fn();
    a.subscribe(listener);
    for (const id of ['A', 'B', 'nope']) {
      expect(() => a.reorderTrack(id, value as number)).toThrow(TypeError);
      expect(() => a.reorderTrack(id, value as number)).toThrow(
        /^\[waveform-playlist\] reorderTrack: toIndex must be an integer, got /
      );
    }
    expect(order(a)).toBe('ABC');
    expect(a.canUndo).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('through EditorEngine: throws before a statechange', () => {
    const engine = new EditorEngine({ adapter: recordingAdapter().adapter });
    engine.setTracks([track('A'), track('B')] as never);
    const onState = vi.fn();
    engine.on('statechange', onState);
    expect(() => engine.reorderTrack('A', NaN)).toThrow(/reorderTrack: toIndex must be an integer/);
    expect(onState).not.toHaveBeenCalled();
    engine.dispose();
  });

  // Every integer, for a track at each place: the place it lands, and a step only when it moved.
  it.each([
    ['A', -5, 'ABC'],
    ['A', -1, 'ABC'],
    ['A', 0, 'ABC'],
    ['A', 1, 'BAC'],
    ['A', 2, 'BCA'],
    ['A', 3, 'BCA'],
    ['A', 999, 'BCA'],
    ['B', -1, 'BAC'],
    ['B', 0, 'BAC'],
    ['B', 1, 'ABC'],
    ['B', 2, 'ACB'],
    ['B', 999, 'ACB'],
    ['C', -1, 'CAB'],
    ['C', 1, 'ACB'],
    ['C', 2, 'ABC'],
    ['C', 999, 'ABC'],
    ['A', -0, 'ABC'],
  ] as Array<[string, number, string]>)(
    'reorderTrack(%s, %d) gives %s, and an undo step only when the order changed',
    (id, toIndex, expected) => {
      const a = three();
      a.reorderTrack(id, toIndex);
      expect(order(a)).toBe(expected);
      expect(a.canUndo).toBe(expected !== 'ABC');
    }
  );
});
