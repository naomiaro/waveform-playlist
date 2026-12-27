/**
 * `reorderTrack` takes an integer index, and `setTempo` a `bpm` it can play
 * (core's `isValidTempo`, #1027) and an `atTick` that is a tick (#934, after
 * the number rule of #985): anything else throws before anything changes.
 * An out-of-range INTEGER index is clamped, on purpose.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, MusicalTime } from '@waveform-playlist/core';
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
    const adapter = recordingAdapter({ timed: true });
    const engine = new EditorEngine({ adapter });
    adapter.reset();
    const onState = vi.fn();
    engine.on('statechange', onState);
    /** The tempos it was told, in each call. */
    const tempoCalls = () =>
      adapter.rawCalls
        .filter((c) => c.method === 'setMusicalTime' && c.args[0])
        .map((c) => (c.args[0] as MusicalTime).tempos.map(({ tick, bpm }) => [tick, bpm]));
    return { engine, onState, tempoCalls };
  };

  it.each([
    ['NaN', NaN, TypeError],
    ['Infinity', Infinity, TypeError],
    ['a numeric string', '960', TypeError],
    ['a negative tick', -1, RangeError],
    ['half a tick', 480.5, RangeError],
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

  it('null is an atTick that was not given', () => {
    const { engine, tempoCalls } = setup();
    engine.setTempo(100, null as unknown as number);
    expect(tempoCalls()).toEqual([[[0, 100]]]);
    expect(engine.getState().bpm).toBe(100);
    // The same bpm with no tick does nothing, also when the tick is null.
    engine.setTempo(100, null as unknown as number);
    expect(tempoCalls()).toHaveLength(1);
    engine.dispose();
  });

  it('a whole tick of 0 or more is where the tempo starts', () => {
    const { engine, tempoCalls } = setup();
    engine.setTempo(100, 0);
    engine.setTempo(90, 960);
    expect(tempoCalls()).toEqual([
      [[0, 100]],
      [
        [0, 100],
        [960, 90],
      ],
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

  it('the bpm is checked before the tick: a bad pair names the bpm', () => {
    const { engine, tempoCalls } = setup();
    expect(() => engine.setTempo(NaN, NaN)).toThrow(/^\[waveform-playlist\] setTempo: bpm /);
    expect(tempoCalls()).toEqual([]);
    engine.dispose();
  });
});

describe('a refused value is named as what it is (#1156)', () => {
  it('a numeric string is named as a string, not as the number it holds', () => {
    expect(() => three().reorderTrack('A', '0' as never)).toThrow(
      'reorderTrack: toIndex must be an integer, got the string "0"'
    );
    const engine = new EditorEngine({ adapter: recordingAdapter({ timed: true }) });
    expect(() => engine.setTempo('120' as never)).toThrow(
      'setTempo: bpm must be a finite number above 0, got the string "120"'
    );
    engine.dispose();
  });

  it("EditorEngine's ppqn warnings name a refused string as a string", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new EditorEngine({ ppqn: '960' as never, sampleRate: 48000 });
    expect(warn).toHaveBeenCalledWith(
      '[waveform-playlist/engine] EditorEngine: ppqn the string "960" is not a whole number from 1 to 2^53 - 1; ignoring it, using 960'
    );
    warn.mockRestore();
  });

  it('setTrackPanLaw names a refused law as a string', () => {
    expect(() => three().setTrackPanLaw('A', 'Stereo' as never)).toThrow(
      `panLaw must be 'mono' or 'stereo', got the string "Stereo"`
    );
  });

  it('an object is named by its type', () => {
    expect(() => three().reorderTrack('A', {} as never)).toThrow(
      'reorderTrack: toIndex must be an integer, got a value of type object'
    );
  });
});

describe('setTempo throws for a bpm that cannot be played (#1027)', () => {
  const setup = () => {
    const adapter = recordingAdapter({ timed: true });
    const engine = new EditorEngine({ adapter });
    engine.setTracks([track('A')] as never);
    adapter.reset();
    const onState = vi.fn();
    engine.on('statechange', onState);
    /** The tempos it was told, in each call. */
    const tempoCalls = () =>
      adapter.rawCalls
        .filter((c) => c.method === 'setMusicalTime' && c.args[0])
        .map((c) => (c.args[0] as MusicalTime).tempos.map(({ tick, bpm }) => [tick, bpm]));
    return { engine, adapter, onState, tempoCalls };
  };

  it.each([
    ['NaN', NaN, TypeError],
    ['Infinity', Infinity, TypeError],
    ['-Infinity', -Infinity, TypeError],
    ['a numeric string', '140', TypeError],
    ['undefined', undefined, TypeError],
    ['null', null, TypeError],
    ['0', 0, RangeError],
    ['-0', -0, RangeError],
    ['a negative bpm', -90, RangeError],
  ] as Array<[string, unknown, ErrorConstructor]>)(
    '%s throws and changes nothing',
    (_label, value, errorClass) => {
      const { engine, adapter, onState, tempoCalls } = setup();
      const tracks = engine.getState().tracks;
      const version = engine.getState().tracksVersion;
      expect(() => engine.setTempo(value as number)).toThrow(errorClass);
      expect(() => engine.setTempo(value as number, 960)).toThrow(
        /^\[waveform-playlist\] setTempo: bpm must be /
      );
      expect(engine.getState().bpm).toBe(120);
      expect(engine.getState().tracks).toBe(tracks);
      expect(engine.getState().tracksVersion).toBe(version);
      expect(engine.canUndo).toBe(false);
      expect(tempoCalls()).toEqual([]);
      expect(adapter.rawCalls).toEqual([]);
      expect(onState).not.toHaveBeenCalled();
      engine.dispose();
    }
  );

  it('a disposed engine throws for a bad bpm too, as for a bad atTick', () => {
    const { engine, tempoCalls } = setup();
    engine.dispose();
    expect(() => engine.setTempo(0)).toThrow(RangeError);
    expect(() => engine.setTempo(NaN)).toThrow(TypeError);
    expect(tempoCalls()).toEqual([]);
  });

  it('a bpm above 0 still applies, a fraction included', () => {
    const { engine, tempoCalls } = setup();
    engine.setTempo(0.5);
    engine.setTempo(97.25);
    expect(tempoCalls()).toEqual([[[0, 0.5]], [[0, 97.25]]]);
    expect(engine.getState().bpm).toBe(97.25);
    engine.dispose();
  });

  it('the constructor refuses the same values with the same classes', () => {
    expect(() => new EditorEngine({ bpm: 0 })).toThrow(RangeError);
    expect(() => new EditorEngine({ bpm: NaN })).toThrow(TypeError);
    expect(() => new EditorEngine({ bpm: '140' as unknown as number })).toThrow(TypeError);
    expect(() => new EditorEngine({ bpm: 0 })).toThrow(/^\[waveform-playlist\] EditorEngine: bpm /);
  });
});
