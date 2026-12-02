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
    const engine = new EditorEngine({ adapter: recordingAdapter() });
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

describe('setTempo takes an atTick that is a tick', () => {
  const setup = () => {
    const adapter = recordingAdapter({ setTempoResult: 'void' });
    const engine = new EditorEngine({ adapter });
    adapter.reset();
    const onState = vi.fn();
    engine.on('statechange', onState);
    const tempoCalls = () => adapter.rawCalls.filter((c) => c.method === 'setTempo');
    return { engine, onState, tempoCalls };
  };

  it.each([
    ['NaN', NaN, TypeError],
    ['Infinity', Infinity, TypeError],
    ['a numeric string', '960', TypeError],
    ['a negative tick', -1, RangeError],
  ] as Array<[string, unknown, ErrorConstructor]>)(
    '%s throws before the adapter is called',
    (_label, value, errorClass) => {
      const { engine, onState, tempoCalls } = setup();
      expect(() => engine.setTempo(100, value as number)).toThrow(errorClass);
      expect(() => engine.setTempo(100, value as number)).toThrow(
        /^\[waveform-playlist\] setTempo: atTick must be /
      );
      expect(tempoCalls()).toEqual([]);
      expect(engine.getState().bpm).toBe(120);
      expect(onState).not.toHaveBeenCalled();
      engine.dispose();
    }
  );

  it('null is an atTick that was not given: the adapter gets undefined', () => {
    const { engine, tempoCalls } = setup();
    engine.setTempo(100, null as unknown as number);
    expect(tempoCalls().map((c) => c.args)).toEqual([[100, undefined]]);
    expect(engine.getState().bpm).toBe(100);
    // The same bpm with no tick does nothing, also when the tick is null.
    engine.setTempo(100, null as unknown as number);
    expect(tempoCalls()).toHaveLength(1);
    engine.dispose();
  });

  it('a tick of 0 or more is passed on, a fraction included (as a clip start tick is)', () => {
    const { engine, tempoCalls } = setup();
    engine.setTempo(100, 0);
    engine.setTempo(90, 960);
    engine.setTempo(80, 480.5);
    expect(tempoCalls().map((c) => c.args)).toEqual([
      [100, 0],
      [90, 960],
      [80, 480.5],
    ]);
    engine.dispose();
  });

  it('on a disposed engine a bad atTick still throws, as a bad volume does; a good one does nothing', () => {
    const { engine, onState, tempoCalls } = setup();
    engine.setTracks([track('A')] as never);
    onState.mockClear();
    engine.dispose();
    // The number checks of #985 come before everything else, a disposed engine included.
    expect(() => engine.setMasterVolume(NaN)).toThrow(TypeError);
    expect(() => engine.setTrackVolume('A', NaN)).toThrow(TypeError);
    expect(() => engine.setTempo(100, NaN)).toThrow(TypeError);
    expect(() => engine.setTempo(100, -1)).toThrow(RangeError);
    engine.setTempo(100, 960);
    engine.setTempo(100);
    expect(tempoCalls()).toEqual([]);
    expect(engine.getState().bpm).toBe(120);
  });

  it('an invalid bpm still warns and returns before the tick is looked at', () => {
    const { engine, tempoCalls } = setup();
    expect(() => engine.setTempo(NaN, NaN)).not.toThrow();
    expect(tempoCalls()).toEqual([]);
    engine.dispose();
  });
});
