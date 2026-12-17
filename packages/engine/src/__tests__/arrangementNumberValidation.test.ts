/**
 * The arrangement refuses non-finite, negative and out-of-range mixer and
 * loaded-clip numbers before mutating tracks, mixer, history or adapter, and
 * EditorEngine ignores a non-integer or < 1 ppqn (#985).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipTrack, LoadingClip } from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '../index';
import type { Arrangement, PlayoutAdapter } from '../index';
import { resolveLoadingClip } from '../arrangement/resolveLoadingClip';
import { recordingAdapter } from './helpers/recordingAdapter';

const SAMPLE_RATE = 48000;

function makeClip(id: string, overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    ...createClipFromSeconds({ start: 0, duration: 1, offset: 0, sourceDuration: 2 }),
    id,
    ...overrides,
  };
}

function makeTrack(
  id: string,
  clips: ArrangementTrack['clips'] = [makeClip('c1')],
  overrides: Partial<ArrangementTrack> = {}
): ArrangementTrack {
  return {
    ...createTrack({ name: id, clips: [] }),
    id,
    clips,
    ...overrides,
  };
}

function snapshot(arrangement: Arrangement) {
  return {
    tracks: arrangement.getTracks(),
    mixer: arrangement.getMixer(),
    tracksVersion: arrangement.tracksVersion,
    mixerVersion: arrangement.mixerVersion,
    canUndo: arrangement.canUndo,
    canRedo: arrangement.canRedo,
  };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('arrangement mixer setters reject invalid numbers (#985)', () => {
  it.each([
    ['NaN', NaN, TypeError],
    ['Infinity', Infinity, TypeError],
    ['-Infinity', -Infinity, TypeError],
    ['string', '0.5' as unknown as number, TypeError],
    ['negative', -2, RangeError],
    ['tiny negative', -0.0001, RangeError],
  ] as const)(
    'setTrackVolume refuses %s without changing state, history or subscribers',
    (_label, badVolume, ErrorClass) => {
      const arrangement = createArrangement({ tracks: [makeTrack('A')] });
      const subscriber = vi.fn();
      arrangement.subscribe(subscriber);
      const before = snapshot(arrangement);

      expect(() => arrangement.setTrackVolume('A', badVolume)).toThrow(ErrorClass);
      expect(() => arrangement.setTrackVolume('A', badVolume)).toThrow(/^\[waveform-playlist\] /);
      expect(snapshot(arrangement)).toEqual(before);
      expect(arrangement.getMixer()).toBe(before.mixer);
      expect(arrangement.getMixer().get('A')?.volume).toBe(1);
      expect(subscriber).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['NaN', NaN, TypeError],
    ['Infinity', Infinity, TypeError],
    ['-Infinity', -Infinity, TypeError],
    ['string', '0' as unknown as number, TypeError],
    ['above 1', 5, RangeError],
    ['just above 1', 1.0001, RangeError],
    ['below -1', -1.5, RangeError],
  ] as const)(
    'setTrackPan refuses %s without changing state, history or subscribers',
    (_label, badPan, ErrorClass) => {
      const arrangement = createArrangement({ tracks: [makeTrack('A')] });
      const subscriber = vi.fn();
      arrangement.subscribe(subscriber);
      const before = snapshot(arrangement);

      expect(() => arrangement.setTrackPan('A', badPan)).toThrow(ErrorClass);
      expect(() => arrangement.setTrackPan('A', badPan)).toThrow(/^\[waveform-playlist\] /);
      expect(snapshot(arrangement)).toEqual(before);
      expect(arrangement.getMixer()).toBe(before.mixer);
      expect(arrangement.getMixer().get('A')?.pan).toBe(0);
      expect(subscriber).not.toHaveBeenCalled();
    }
  );

  it('refuses invalid volume/pan even for an unknown trackId (matching setTrackPanLaw)', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    expect(() => arrangement.setTrackVolume('missing', NaN)).toThrow(TypeError);
    expect(() => arrangement.setTrackVolume('missing', -1)).toThrow(RangeError);
    expect(() => arrangement.setTrackPan('missing', NaN)).toThrow(TypeError);
    expect(() => arrangement.setTrackPan('missing', 2)).toThrow(RangeError);
  });

  it('accepts valid volume (>= 0, including > 1 boost) and pan ([-1, 1])', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    arrangement.setTrackVolume('A', 0);
    expect(arrangement.getMixer().get('A')?.volume).toBe(0);
    arrangement.setTrackVolume('A', 2.5);
    expect(arrangement.getMixer().get('A')?.volume).toBe(2.5);

    arrangement.setTrackPan('A', -1);
    expect(arrangement.getMixer().get('A')?.pan).toBe(-1);
    arrangement.setTrackPan('A', 1);
    expect(arrangement.getMixer().get('A')?.pan).toBe(1);
  });

  it('through EditorEngine: throws before calling the adapter or emitting statechange', () => {
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
    engine.setTracks([makeTrack('A') as ClipTrack]);
    adapter.reset();
    const states: unknown[] = [];
    engine.on('statechange', (s) => states.push(s));

    expect(() => engine.setTrackVolume('A', NaN)).toThrow(TypeError);
    expect(() => engine.setTrackVolume('A', -2)).toThrow(RangeError);
    expect(() => engine.setTrackVolume('missing', -1)).toThrow(RangeError);
    expect(() => engine.setTrackPan('A', NaN)).toThrow(TypeError);
    expect(() => engine.setTrackPan('A', 5)).toThrow(RangeError);
    expect(() => engine.setTrackPan('missing', 2)).toThrow(RangeError);

    expect(adapter.calls).toEqual([]);
    expect(states).toHaveLength(0);
    expect(engine.canUndo).toBe(false);
  });
});

describe('arrangement track/clip mutations reject invalid loaded-clip and entering mixer numbers (#985)', () => {
  const badClips: Array<[string, Partial<AudioClip>, ErrorConstructor]> = [
    ['start NaN', { start: NaN }, TypeError],
    ['start Infinity', { start: Infinity }, TypeError],
    ['start negative', { start: -1 }, RangeError],
    [
      'start missing (a clip of the old shape)',
      { start: undefined as unknown as number },
      TypeError,
    ],
    ['offset NaN', { offset: NaN }, TypeError],
    ['offset negative', { offset: -10 }, RangeError],
    ['duration NaN', { duration: NaN }, TypeError],
    ['duration Infinity', { duration: Infinity }, TypeError],
    ['duration 0', { duration: 0 }, RangeError],
    ['duration negative', { duration: -5 }, RangeError],
    ['gain NaN', { gain: NaN }, TypeError],
    ['gain Infinity', { gain: Infinity }, TypeError],
    ['gain negative', { gain: -0.5 }, RangeError],
    ['sourceDuration NaN', { sourceDuration: NaN }, TypeError],
    ['sourceDuration negative', { sourceDuration: -1 }, RangeError],
    ['startTick NaN', { startTick: NaN }, TypeError],
    ['startTick negative', { startTick: -1 }, RangeError],
    ['fadeIn non-object', { fadeIn: 42 as unknown as AudioClip['fadeIn'] }, TypeError],
    ['fadeIn missing duration', { fadeIn: {} as unknown as AudioClip['fadeIn'] }, TypeError],
    ['fadeIn string duration', { fadeIn: { duration: '1' as unknown as number } }, TypeError],
    ['fadeIn NaN', { fadeIn: { duration: NaN } }, TypeError],
    ['fadeIn Infinity', { fadeIn: { duration: Infinity } }, TypeError],
    ['fadeIn negative', { fadeIn: { duration: -0.5 } }, RangeError],
    ['fadeOut non-object', { fadeOut: 'fast' as unknown as AudioClip['fadeOut'] }, TypeError],
    ['fadeOut NaN', { fadeOut: { duration: NaN } }, TypeError],
    ['fadeOut -Infinity', { fadeOut: { duration: -Infinity } }, TypeError],
    ['fadeOut negative', { fadeOut: { duration: -1 } }, RangeError],
  ];

  it.each(badClips)(
    'updateTrack rejects %s without mutating state, history or subscribers',
    (_label, overrides, ErrorClass) => {
      const arrangement = createArrangement({ tracks: [makeTrack('A')] });
      const subscriber = vi.fn();
      arrangement.subscribe(subscriber);
      const before = snapshot(arrangement);

      let error: unknown;
      try {
        arrangement.updateTrack('A', (t) => ({ ...t, clips: [makeClip('c1', overrides)] }));
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ErrorClass);
      // Our own message, not a property read that failed on the way.
      expect((error as Error).message).toMatch(/^\[waveform-playlist\] Track "A", clip "c1": /);

      expect(snapshot(arrangement)).toEqual(before);
      expect(arrangement.getTracks()).toBe(before.tracks);
      expect(subscriber).not.toHaveBeenCalled();
    }
  );

  it.each(badClips)(
    'addClip rejects %s, as an undo step or not, without mutating state, history or subscribers',
    (_label, overrides, ErrorClass) => {
      const arrangement = createArrangement({ tracks: [makeTrack('A')] });
      const subscriber = vi.fn();
      arrangement.subscribe(subscriber);
      const before = snapshot(arrangement);
      // After c1 (0 to 1 s), so only the bad number can refuse it.
      const clip = makeClip('c2', { start: 2, ...overrides });

      expect(() => arrangement.addClip('A', clip)).toThrow(ErrorClass);
      expect(() => arrangement.addClip('A', clip, { undoable: true })).toThrow(ErrorClass);

      expect(snapshot(arrangement)).toEqual(before);
      expect(arrangement.getTracks()).toBe(before.tracks);
      expect(subscriber).not.toHaveBeenCalled();
    }
  );

  it('addClip accepts a valid clip after the same checks', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    arrangement.addClip('A', makeClip('c2', { start: 2 }));
    expect(arrangement.getTracks()[0].clips.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('setTracks and addTrack reject invalid clip numbers and invalid entering volume/pan without side effects', () => {
    const adapter = recordingAdapter();
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    const engine = new EditorEngine({ arrangement, adapter, sampleRate: SAMPLE_RATE });
    adapter.reset();
    const subscriber = vi.fn();
    arrangement.subscribe(subscriber);
    const states: unknown[] = [];
    engine.on('statechange', (s) => states.push(s));
    const before = snapshot(arrangement);

    expect(() =>
      arrangement.setTracks([makeTrack('B', [makeClip('b1', { duration: -5 })])])
    ).toThrow(RangeError);
    expect(() => arrangement.addTrack(makeTrack('B', [makeClip('b1', { start: NaN })]))).toThrow(
      TypeError
    );
    expect(() => arrangement.addTrack(makeTrack('B', [], { volume: -1 }))).toThrow(RangeError);
    expect(() => arrangement.addTrack(makeTrack('B', [], { pan: 5 }))).toThrow(RangeError);
    expect(() => arrangement.setTracks([makeTrack('B', [], { volume: NaN })])).toThrow(TypeError);
    expect(() =>
      createArrangement({ tracks: [makeTrack('B', [makeClip('b1', { gain: NaN })])] })
    ).toThrow(TypeError);

    expect(snapshot(arrangement)).toEqual(before);
    expect(subscriber).not.toHaveBeenCalled();
    expect(adapter.calls).toEqual([]);
    expect(states).toHaveLength(0);
    engine.dispose();
  });

  describe('a loaded clip without gain or sourceDuration gets the values createClipFromSeconds() gives', () => {
    // A clip built in plain JavaScript without the factory.
    const partialClip = (over: Partial<AudioClip> = {}): AudioClip =>
      ({
        id: 'c1',
        start: 0,
        duration: 1,
        offset: 0,
        ...over,
      }) as AudioClip;
    const entered = (arrangement: Arrangement, clipId = 'c1') =>
      arrangement.getTracks()[0].clips.find((c) => c.id === clipId) as AudioClip;

    it('without audio: gain 1 and the part it plays, and a right trim stops there', () => {
      const arrangement = createArrangement({ tracks: [makeTrack('A', [partialClip()])] });
      expect(entered(arrangement).gain).toBe(1);
      expect(entered(arrangement).sourceDuration).toBe(1);

      arrangement.trimClip('c1', 'right', 0.25);
      expect(entered(arrangement).duration).toBe(1);
      arrangement.trimClip('c1', 'right', -0.25);
      expect(entered(arrangement).duration).toBe(0.75);
    });

    it("with an audioBuffer: the buffer's duration", () => {
      const audioBuffer = {
        length: 96000,
        duration: 2,
        sampleRate: SAMPLE_RATE,
        numberOfChannels: 1,
      } as unknown as AudioBuffer;
      const arrangement = createArrangement({
        tracks: [makeTrack('A', [partialClip({ audioBuffer })])],
      });
      expect(entered(arrangement).sourceDuration).toBe(2);
    });

    it('with waveform data only: its duration', () => {
      const waveformData = { duration: 3, sample_rate: SAMPLE_RATE } as AudioClip['waveformData'];
      const arrangement = createArrangement({
        tracks: [makeTrack('A', [partialClip({ waveformData })])],
      });
      expect(entered(arrangement).sourceDuration).toBe(3);
    });

    it('keeps the values a clip carries', () => {
      const arrangement = createArrangement({
        tracks: [makeTrack('A', [partialClip({ gain: 0.5, sourceDuration: 2 })])],
      });
      expect(entered(arrangement).gain).toBe(0.5);
      expect(entered(arrangement).sourceDuration).toBe(2);
    });

    it.each([
      ['setTracks', (a: Arrangement) => a.setTracks([makeTrack('A', [partialClip()])])],
      ['addTrack', (a: Arrangement) => a.addTrack(makeTrack('A', [partialClip()]))],
      ['updateTrack', (a: Arrangement) => a.updateTrack('A', makeTrack('A', [partialClip()]))],
    ] as const)('through %s', (_name, enter) => {
      const arrangement = createArrangement({
        tracks: _name === 'updateTrack' ? [makeTrack('A')] : [],
      });
      enter(arrangement);
      expect(entered(arrangement)).toMatchObject({ gain: 1, sourceDuration: 1 });
    });

    it.each([false, true])(
      'through addClip (undoable: %s), also after an undo and a redo',
      (undoable) => {
        const arrangement = createArrangement({ tracks: [makeTrack('A')] });
        arrangement.addClip('A', partialClip({ id: 'c2', start: 2 }), { undoable });
        expect(entered(arrangement, 'c2')).toMatchObject({ gain: 1, sourceDuration: 1 });
        if (!undoable) return;
        arrangement.undo();
        arrangement.redo();
        expect(entered(arrangement, 'c2')).toMatchObject({ gain: 1, sourceDuration: 1 });
      }
    );
  });

  it.each([
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['string', '100' as unknown as number],
  ] as const)(
    'moveClip, trimClip and splitClip reject %s without mutating state, history, subscribers or adapter',
    (_label, badDelta) => {
      const adapter = recordingAdapter();
      const arrangement = createArrangement({ tracks: [makeTrack('A')] });
      const engine = new EditorEngine({ arrangement, adapter, sampleRate: SAMPLE_RATE });
      adapter.reset();
      const subscriber = vi.fn();
      arrangement.subscribe(subscriber);
      const states: unknown[] = [];
      engine.on('statechange', (s) => states.push(s));
      const before = snapshot(arrangement);

      expect(() => arrangement.moveClip('c1', badDelta)).toThrow(TypeError);
      expect(() => engine.moveClip('c1', badDelta)).toThrow(TypeError);
      expect(() => arrangement.trimClip('c1', 'left', badDelta)).toThrow(TypeError);
      expect(() => arrangement.trimClip('c1', 'right', badDelta)).toThrow(TypeError);
      expect(() => engine.trimClip('c1', 'left', badDelta)).toThrow(TypeError);
      expect(() => arrangement.splitClip('c1', badDelta)).toThrow(TypeError);
      expect(() => engine.splitClip('c1', badDelta)).toThrow(TypeError);

      expect(snapshot(arrangement)).toEqual(before);
      expect((arrangement.getTracks()[0].clips[0] as AudioClip).start).toBe(0);
      expect((arrangement.getTracks()[0].clips[0] as AudioClip).duration).toBe(1);
      expect(subscriber).not.toHaveBeenCalled();
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(0);
      engine.dispose();
    }
  );

  it('accepts valid clip boundary values including fractional fade durations', () => {
    const arrangement = createArrangement();
    arrangement.addTrack(
      makeTrack('A', [
        makeClip('c1', {
          start: 0,
          offset: 0,
          duration: 1 / SAMPLE_RATE,
          gain: 0,
          fadeIn: { duration: 0 },
          fadeOut: { duration: 0.25 },
        }),
        makeClip('c2', {
          start: 1 / SAMPLE_RATE,
          offset: 0,
          duration: 100 / SAMPLE_RATE,
          gain: 2,
        }),
      ])
    );
    expect(arrangement.getTracks()[0].clips).toHaveLength(2);
  });

  it('resolveLoadingClip refuses non-finite or negative loading clip gain and invalid fades', () => {
    const buf = {
      sampleRate: SAMPLE_RATE,
      length: 48000,
      duration: 1,
      numberOfChannels: 1,
    } as AudioBuffer;
    const badCases: Array<[string, Partial<LoadingClip>, string]> = [
      ['gain NaN', { gain: NaN }, 'gain'],
      ['gain negative', { gain: -1 }, 'gain'],
      ['fadeIn non-object', { fadeIn: 5 as unknown as LoadingClip['fadeIn'] }, 'fadeIn'],
      ['fadeIn missing duration', { fadeIn: {} as unknown as LoadingClip['fadeIn'] }, 'fadeIn'],
      ['fadeIn NaN', { fadeIn: { duration: NaN } }, 'fadeIn'],
      ['fadeIn Infinity', { fadeIn: { duration: Infinity } }, 'fadeIn'],
      ['fadeIn negative', { fadeIn: { duration: -0.2 } }, 'fadeIn'],
      ['fadeOut string', { fadeOut: { duration: '1' as unknown as number } }, 'fadeOut'],
      ['fadeOut negative', { fadeOut: { duration: -1 } }, 'fadeOut'],
    ];
    for (const [_label, overrides, expectedField] of badCases) {
      const loading: LoadingClip = { id: 'l1', src: '/a.wav', ...overrides };
      const res = resolveLoadingClip(loading, buf);
      expect('unusable' in res && res.unusable).toContain(expectedField);
    }

    const ok = resolveLoadingClip(
      {
        id: 'l-ok',
        src: '/a.wav',
        gain: 0.5,
        fadeIn: { duration: 0.15 },
        fadeOut: { duration: 0 },
      },
      buf
    );
    expect('clip' in ok).toBe(true);
  });
});

describe('EditorEngine ppqn validation (#985)', () => {
  function adapterWithPpqn(ppqn: number): PlayoutAdapter {
    const base = recordingAdapter();
    return { ...base, ppqn };
  }

  it.each([0, -1, 480.5, NaN, Infinity, 2 ** 53])(
    'ignores invalid adapter.ppqn (%s) and falls back to options.ppqn',
    (badPpqn) => {
      const engine = new EditorEngine({
        adapter: adapterWithPpqn(badPpqn),
        ppqn: 480,
        sampleRate: SAMPLE_RATE,
      });
      expect(engine.getState().ppqn).toBe(480);
      expect(console.warn).toHaveBeenCalledWith(
        `[waveform-playlist/engine] EditorEngine: adapter ppqn ${badPpqn} is not a whole number from 1 to 2^53 - 1; ignoring it, using 480`
      );
      engine.dispose();
    }
  );

  it.each([0, -10, 12.5, NaN, Infinity, 2 ** 53])(
    'ignores invalid options.ppqn (%s) and falls back to default 960',
    (badPpqn) => {
      const engine = new EditorEngine({ ppqn: badPpqn, sampleRate: SAMPLE_RATE });
      expect(engine.getState().ppqn).toBe(960);
      expect(console.warn).toHaveBeenCalledWith(
        `[waveform-playlist/engine] EditorEngine: ppqn ${badPpqn} is not a whole number from 1 to 2^53 - 1; ignoring it, using 960`
      );
      engine.dispose();
    }
  );

  it('a ppqn that is not given (undefined or null) is passed over without a warning', () => {
    const engine = new EditorEngine({
      adapter: adapterWithPpqn(null as unknown as number),
      ppqn: null as unknown as number,
      sampleRate: SAMPLE_RATE,
    });
    expect(engine.getState().ppqn).toBe(960);
    expect(console.warn).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('prefers valid adapter.ppqn over options.ppqn', () => {
    const engine = new EditorEngine({
      adapter: adapterWithPpqn(192),
      ppqn: 480,
      sampleRate: SAMPLE_RATE,
    });
    expect(engine.getState().ppqn).toBe(192);
    engine.dispose();
  });
});

describe('EditorEngine constructor sampleRate/bpm and setMasterVolume validation (#985)', () => {
  it.each([
    ['sampleRate NaN', { sampleRate: NaN }, TypeError],
    ['sampleRate Infinity', { sampleRate: Infinity }, TypeError],
    ['sampleRate 0', { sampleRate: 0 }, RangeError],
    ['sampleRate negative', { sampleRate: -48000 }, RangeError],
    ['bpm NaN', { bpm: NaN }, TypeError],
    ['bpm Infinity', { bpm: Infinity }, TypeError],
    ['bpm 0', { bpm: 0 }, RangeError],
    ['bpm negative', { bpm: -120 }, RangeError],
  ] as const)(
    'rejects invalid %s before touching adapter or arrangement',
    (_label, opts, ErrorClass) => {
      const onPlaybackEnded = vi.fn();
      const adapter: PlayoutAdapter = { ...recordingAdapter(), onPlaybackEnded };
      const arrangement = createArrangement({ tracks: [makeTrack('A')] });
      const before = snapshot(arrangement);

      expect(() => new EditorEngine({ ...opts, adapter, arrangement })).toThrow(ErrorClass);
      expect(() => new EditorEngine({ ...opts, adapter, arrangement })).toThrow(
        /^\[waveform-playlist\] /
      );
      expect(onPlaybackEnded).not.toHaveBeenCalled();
      expect(snapshot(arrangement)).toEqual(before);
      expect((arrangement.getTracks()[0].clips[0] as AudioClip).startTick).toBeUndefined();
    }
  );

  it.each([
    ['NaN', NaN, TypeError],
    ['Infinity', Infinity, TypeError],
    ['-Infinity', -Infinity, TypeError],
    ['string', '0.5' as unknown as number, TypeError],
    ['negative', -0.1, RangeError],
  ] as const)(
    'setMasterVolume rejects %s without mutating state or calling adapter',
    (_label, badVol, ErrorClass) => {
      const setMasterVolume = vi.fn();
      const adapter: PlayoutAdapter = { ...recordingAdapter(), setMasterVolume };
      const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
      const states: unknown[] = [];
      engine.on('statechange', (s) => states.push(s));

      expect(() => engine.setMasterVolume(badVol)).toThrow(ErrorClass);
      expect(() => engine.setMasterVolume(badVol)).toThrow(/^\[waveform-playlist\] /);
      expect(engine.getState().masterVolume).toBe(1.0);
      expect(setMasterVolume).not.toHaveBeenCalled();
      expect(states).toHaveLength(0);
      engine.dispose();
    }
  );

  it('setMasterVolume accepts valid values (0, and above 1)', () => {
    const setMasterVolume = vi.fn();
    const adapter: PlayoutAdapter = { ...recordingAdapter(), setMasterVolume };
    const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });

    engine.setMasterVolume(0);
    expect(engine.getState().masterVolume).toBe(0);
    expect(setMasterVolume).toHaveBeenLastCalledWith(0);

    engine.setMasterVolume(1.5);
    expect(engine.getState().masterVolume).toBe(1.5);
    expect(setMasterVolume).toHaveBeenLastCalledWith(1.5);
    engine.dispose();
  });
});

describe('null is a value that was not given (#985)', () => {
  it('a track and a loaded clip with null fields enter with the defaults', () => {
    const clip = makeClip('c1', {
      gain: null as unknown as number,
      sourceDuration: null as unknown as number,
      startTick: null as unknown as number,
      fadeIn: null as unknown as AudioClip['fadeIn'],
      fadeOut: null as unknown as AudioClip['fadeOut'],
    });
    const track = makeTrack('A', [clip], {
      volume: null as unknown as number,
      pan: null as unknown as number,
    });
    const arrangement = createArrangement({ tracks: [track] });
    expect(arrangement.getMixer().get('A')).toMatchObject({ volume: 1, pan: 0 });
    const entered = arrangement.getTracks()[0].clips[0] as AudioClip;
    expect(entered.gain).toBe(1);
    expect(entered.sourceDuration).toBe(1);
    expect(entered.fadeIn).toBeUndefined();
    expect(entered.fadeOut).toBeUndefined();
  });

  it('with an engine, a null startTick is worked out from the start', () => {
    const arrangement = createArrangement();
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE, bpm: 120, ppqn: 960 });
    arrangement.setTracks([
      makeTrack('A', [makeClip('c1', { start: 0.5, startTick: null as unknown as number })]),
    ]);
    // 0.5 s at 120 bpm is one beat: 960 ticks.
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).startTick).toBe(960);
    engine.dispose();
  });

  it('a loading clip with a null gain or fade loads with the defaults', () => {
    const buf = { sampleRate: SAMPLE_RATE, length: 48000, duration: 1, numberOfChannels: 1 };
    const res = resolveLoadingClip(
      {
        id: 'l1',
        src: '/a.wav',
        gain: null as unknown as number,
        fadeIn: null as unknown as LoadingClip['fadeIn'],
        fadeOut: null as unknown as LoadingClip['fadeOut'],
      },
      buf as AudioBuffer
    );
    expect('clip' in res && res.clip).toMatchObject({
      gain: 1,
      fadeIn: undefined,
      fadeOut: undefined,
    });
  });

  it('EditorEngine takes the defaults for a null sampleRate or bpm', () => {
    const engine = new EditorEngine({
      sampleRate: null as unknown as number,
      bpm: null as unknown as number,
    });
    expect(engine.getState()).toMatchObject({ sampleRate: 48000 });
    engine.dispose();
  });
});

describe('a refused call changes nothing, also with history and an open transaction (#985)', () => {
  it('setTracks', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    arrangement.setTrackVolume('A', 0.5);
    arrangement.beginTransaction();
    arrangement.setTrackVolume('A', 0.25);
    const before = { ...snapshot(arrangement), inTransaction: arrangement.inTransaction };

    expect(() => arrangement.setTracks([makeTrack('B', [makeClip('c1', { start: -1 })])])).toThrow(
      RangeError
    );

    expect({ ...snapshot(arrangement), inTransaction: arrangement.inTransaction }).toEqual(before);
    arrangement.commitTransaction();
    arrangement.undo();
    expect(arrangement.getMixer().get('A')?.volume).toBe(0.5);
  });

  it('addTrack as an undo step', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    const before = snapshot(arrangement);
    expect(() =>
      arrangement.addTrack(makeTrack('B', [makeClip('c1', { gain: -1 })]), { undoable: true })
    ).toThrow(RangeError);
    expect(snapshot(arrangement)).toEqual(before);
  });

  it('addClip to an id no track has: an invalid clip throws, a valid one does nothing', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    const before = snapshot(arrangement);
    expect(() => arrangement.addClip('missing', makeClip('c2', { gain: NaN }))).toThrow(TypeError);
    arrangement.addClip('missing', makeClip('c2'));
    expect(snapshot(arrangement)).toEqual(before);
  });
});

describe('the filled-in source length (#985)', () => {
  const bare = (over: Partial<AudioClip>): AudioClip =>
    ({ id: 'c1', start: 0, duration: 1, offset: 0, ...over }) as AudioClip;
  const sourceOf = (clip: AudioClip) =>
    (createArrangement({ tracks: [makeTrack('A', [clip])] }).getTracks()[0].clips[0] as AudioClip)
      .sourceDuration;

  it('takes a waveform duration as it is: no rate, no rounding', () => {
    const waveformData = {
      duration: 1.00001,
      sample_rate: SAMPLE_RATE,
    } as AudioClip['waveformData'];
    expect(sourceOf(bare({ waveformData }))).toBe(1.00001);
  });

  it('without audio or peaks, counts the offset as well as the duration', () => {
    expect(sourceOf(bare({ offset: 0.25 }))).toBe(1.25);
  });
});

describe('a clip of the old shape (sample counts and a sampleRate) is refused by name (#913)', () => {
  const old = {
    id: 'c1',
    startSample: 0,
    durationSamples: 48000,
    offsetSamples: 0,
    sampleRate: SAMPLE_RATE,
    sourceDurationSamples: 96000,
    gain: 1,
  } as unknown as AudioClip;

  it.each([
    ['createArrangement', () => createArrangement({ tracks: [makeTrack('A', [old])] })],
    ['setTracks', () => createArrangement().setTracks([makeTrack('A', [old])])],
    ['addClip', () => createArrangement({ tracks: [makeTrack('A', [])] }).addClip('A', old)],
  ] as const)('%s', (_name, enter) => {
    expect(enter).toThrow(
      '[waveform-playlist] Track "A", clip "c1": start must be a finite number >= 0, got undefined'
    );
  });
});

describe('a loading clip of the old shape is refused, not loaded with its sample fields dropped (#1007)', () => {
  const loading = (fields: Record<string, unknown>) =>
    ({ id: 'c1', src: 'x.mp3', ...fields }) as unknown as AudioClip;
  const old = loading({ startSample: 24000, offsetSamples: 0, durationSamples: 48000 });

  it.each([
    ['createArrangement', () => createArrangement({ tracks: [makeTrack('A', [old])] })],
    ['setTracks', () => createArrangement().setTracks([makeTrack('A', [old])])],
    ['addTrack', () => createArrangement().addTrack(makeTrack('A', [old]))],
    [
      'updateTrack',
      () => {
        const arrangement = createArrangement({ tracks: [makeTrack('A', [])] });
        arrangement.updateTrack('A', (track) => ({ ...track, clips: [old] }));
      },
    ],
    ['addClip', () => createArrangement({ tracks: [makeTrack('A', [])] }).addClip('A', old)],
  ] as const)('%s', (_name, enter) => {
    expect(enter).toThrow(
      new TypeError(
        '[waveform-playlist] Track "A", clip "c1": startSample is no longer a clip field; give start, offset and duration in seconds'
      )
    );
  });

  it.each(['startSample', 'durationSamples', 'offsetSamples', 'sourceDurationSamples'])(
    '%s alone, also with the value 0',
    (name) => {
      const enter = () => createArrangement().setTracks([makeTrack('A', [loading({ [name]: 0 })])]);
      expect(enter).toThrow(`clip "c1": ${name} is no longer a clip field`);
    }
  );

  it('an old field that is undefined or null is not given, and sampleRate is ignored', () => {
    const clip = loading({
      start: 1,
      startSample: undefined,
      durationSamples: null,
      sampleRate: 48000,
    });
    const arrangement = createArrangement({ tracks: [makeTrack('A', [clip])] });
    expect(arrangement.getTracks()[0].clips).toHaveLength(1);
  });

  it.each(['startSample', 'durationSamples', 'offsetSamples', 'sourceDurationSamples'])(
    'a loaded clip with its seconds and a leftover %s is refused too',
    (name) => {
      const clip = { ...makeClip('c1'), [name]: 0 } as unknown as AudioClip;
      const message = `[waveform-playlist] Track "A", clip "c1": ${name} is no longer a clip field; give start, offset and duration in seconds`;
      expect(() => createArrangement({ tracks: [makeTrack('A', [clip])] })).toThrow(
        new TypeError(message)
      );
      const arrangement = createArrangement({ tracks: [makeTrack('A', [])] });
      expect(() => arrangement.addClip('A', clip)).toThrow(new TypeError(message));
    }
  );

  it('a loaded clip whose leftover field is undefined or null is accepted', () => {
    const clip = { ...makeClip('c1'), startSample: undefined, durationSamples: null };
    const arrangement = createArrangement({
      tracks: [makeTrack('A', [clip as unknown as AudioClip])],
    });
    expect(arrangement.getTracks()[0].clips).toHaveLength(1);
  });

  it('nothing changes when it is refused', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A', [])] });
    const before = arrangement.getTracks();
    expect(() => arrangement.addClip('A', old)).toThrow(TypeError);
    expect(arrangement.getTracks()).toBe(before);
  });
});

it('the shortest clip is a tenth of a second at every rate: a trim is clamped there, not refused', () => {
  const clip = makeClip('c1', { duration: 0.6, sourceDuration: 2 });
  const arrangement = createArrangement({ tracks: [makeTrack('A', [clip])] });
  arrangement.trimClip('c1', 'right', -0.6);
  expect((arrangement.getTracks()[0].clips[0] as AudioClip).duration).toBe(0.1);
});

it('a fade that is not an object is named as such, not by its missing duration (#985)', () => {
  const arrangement = createArrangement({ tracks: [makeTrack('A')] });
  expect(() =>
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [makeClip('c1', { fadeIn: 42 as unknown as AudioClip['fadeIn'] })],
    }))
  ).toThrow('[waveform-playlist] Track "A", clip "c1": fadeIn must be an object');
});

it.each([
  ['bogus', 'the string "bogus"'],
  ['', 'the string ""'],
  [3, '3'],
])('a fade whose type is not a fade curve type (%j) is refused (#489)', (type, shown) => {
  const arrangement = createArrangement({ tracks: [makeTrack('A')] });
  const before = arrangement.getTracks();
  const fade = { duration: 1, type } as unknown as AudioClip['fadeOut'];
  expect(() =>
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [makeClip('c1', { fadeOut: fade })] }))
  ).toThrow(
    `[waveform-playlist] Track "A", clip "c1": fadeOut.type must be one of linear, logarithmic, sCurve, exponential, got ${shown}`
  );
  expect(arrangement.getTracks()).toBe(before);
});

it('a fade with each fade curve type, or with no type, is accepted (#489)', () => {
  const arrangement = createArrangement({ tracks: [makeTrack('A')] });
  for (const type of ['linear', 'logarithmic', 'sCurve', 'exponential', undefined] as const) {
    arrangement.updateTrack('A', (t) => ({
      ...t,
      clips: [makeClip('c1', { fadeIn: { duration: 0.5, type } })],
    }));
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).fadeIn?.type).toBe(type);
  }
});

it('a loading clip whose fade is not an object is refused by name, not by its missing duration (#985)', () => {
  const buf = { sampleRate: SAMPLE_RATE, length: 48000, duration: 1, numberOfChannels: 1 };
  const res = resolveLoadingClip(
    { id: 'l1', src: '/a.wav', fadeIn: 5 as unknown as LoadingClip['fadeIn'] },
    buf as AudioBuffer
  );
  expect('unusable' in res && res.unusable).toBe(
    'clip "l1": fadeIn must be an object with a finite duration >= 0, got 5'
  );
});

it('an invalid ppqn option names the adapter ppqn the engine uses instead (#985)', () => {
  const engine = new EditorEngine({
    adapter: { ...recordingAdapter(), ppqn: 480 },
    ppqn: 0.5,
    sampleRate: SAMPLE_RATE,
  });
  expect(engine.getState().ppqn).toBe(480);
  expect(console.warn).toHaveBeenCalledWith(
    '[waveform-playlist/engine] EditorEngine: ppqn 0.5 is not a whole number from 1 to 2^53 - 1; ignoring it, using 480'
  );
  engine.dispose();
});

describe('a loaded clip holds at least one unit of the clip-time grid, within the grid (#913)', () => {
  it('refuses a duration that rounds to no unit', () => {
    const arrangement = createArrangement();
    expect(() =>
      arrangement.setTracks([makeTrack('t1', [makeClip('c1', { duration: 1e-10 })])])
    ).toThrow(
      new RangeError('[waveform-playlist] Track "t1", clip "c1": duration is too short, got 1e-10')
    );
    expect(arrangement.getTracks()).toEqual([]);
  });

  it('accepts a clip exactly one unit long', () => {
    const arrangement = createArrangement();
    arrangement.setTracks([makeTrack('t1', [makeClip('c1', { duration: 1 / 282_240_000 })])]);
    expect(arrangement.getTracks()[0].clips).toHaveLength(1);
  });

  it('refuses an end at or past 2^22 s, and accepts one a unit below it (#1066)', () => {
    const arrangement = createArrangement();
    for (const duration of [2 ** 22, 3.2e7, 1e300]) {
      expect(() =>
        arrangement.setTracks([
          makeTrack('t1', [makeClip('c1', { duration, sourceDuration: duration })]),
        ])
      ).toThrow(
        new RangeError(
          '[waveform-playlist] Track "t1", clip "c1": the end (start + duration) must be less ' +
            `than 4194304 seconds (2^22, about 48 days), got ${String(duration)}`
        )
      );
    }
    expect(arrangement.getTracks()).toEqual([]);
    const lastUnit = (2 ** 22 * 282_240_000 - 1) / 282_240_000;
    arrangement.setTracks([
      makeTrack('t1', [makeClip('c1', { duration: lastUnit, sourceDuration: lastUnit })]),
    ]);
    expect(arrangement.getTracks()[0].clips).toHaveLength(1);
  });

  it('a loading clip whose audio leaves it no unit of length on the grid is removed, not made', () => {
    const U = 282_240_000;
    const buffer = { sampleRate: 96000, length: 1, duration: 1 / 96000 } as AudioBuffer;
    const loading = {
      id: 'L',
      src: 'l.opus',
      start: 0.5 / U,
      offset: 1 / 96000 - 1 / U,
      duration: 1e9,
    } as LoadingClip;
    expect(resolveLoadingClip(loading, buffer)).not.toHaveProperty('clip');
  });

  it.each([
    ['start', { start: 2 ** 22 }, 2 ** 22],
    ['start', { start: 4e7 }, 4e7],
    ['offset', { offset: 2 ** 22, sourceDuration: 2 ** 24 }, 2 ** 22],
    ['offset', { offset: 4e7, sourceDuration: 5e7 }, 4e7],
    [
      'the end in the source (offset + duration)',
      { offset: 2 ** 22 - 1, duration: 1, sourceDuration: 2 ** 24 },
      2 ** 22,
    ],
  ])('refuses a %s at or past 2^22 s, as a loading clip is (#1066)', (name, overrides, value) => {
    const arrangement = createArrangement();
    expect(() => arrangement.setTracks([makeTrack('t1', [makeClip('c1', overrides)])])).toThrow(
      new RangeError(
        `[waveform-playlist] Track "t1", clip "c1": ${name} must be less than 4194304 ` +
          `seconds (2^22, about 48 days), got ${String(value)}`
      )
    );
    expect(arrangement.getTracks()).toEqual([]);
  });

  it('accepts a start and an offset just below 2^22 s (#1066)', () => {
    const arrangement = createArrangement();
    arrangement.setTracks([
      makeTrack('t1', [
        makeClip('c1', { start: 2 ** 22 - 2, duration: 1 }),
        makeClip('c2', { start: 0, offset: 2 ** 22 - 2, duration: 1, sourceDuration: 2 ** 22 }),
      ]),
    ]);
    expect(arrangement.getTracks()[0].clips).toHaveLength(2);
  });
});

describe('a refused string is named as a string, not as the number it holds (#1156)', () => {
  const S = (text: string) => `got the string "${text}"`;

  it('a loaded clip fade, a track index and a tempo', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    expect(() =>
      arrangement.updateTrack('A', (t) => ({
        ...t,
        clips: [makeClip('c1', { fadeIn: 'x' as unknown as AudioClip['fadeIn'] })],
      }))
    ).toThrow(S('x'));
    expect(() => arrangement.addTrack(makeTrack('B'), { index: '1' as never })).toThrow(S('1'));
    expect(() => new EditorEngine({ bpm: '120' as never, sampleRate: SAMPLE_RATE })).toThrow(
      S('120')
    );
  });

  it("the adapter's ppqn", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new EditorEngine({
      adapter: { ...recordingAdapter(), ppqn: '480' as never },
      sampleRate: SAMPLE_RATE,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('adapter ppqn the string "480" is not a whole number')
    );
    warn.mockRestore();
  });

  it.each([
    ['fadeIn', 'x', 'fadeIn must be an object with a finite duration >= 0, got the string "x"'],
    [
      'fadeIn',
      { duration: '1' },
      'fadeIn.duration must be a finite number >= 0, got the string "1"',
    ],
    [
      'fadeOut',
      { duration: 1, type: 'bogus' },
      'fadeOut.type must be one of linear, logarithmic, sCurve, exponential, got the string "bogus"',
    ],
    ['offset', '1', 'offset must be a finite number of seconds >= 0, got the string "1"'],
    ['duration', '2', 'duration must be a positive, finite number of seconds, got the string "2"'],
    ['gain', '1', 'gain must be a finite number >= 0, got the string "1"'],
  ])('a loading clip whose %s is %j', (field, value, message) => {
    const buf = { sampleRate: SAMPLE_RATE, length: 48000, duration: 1, numberOfChannels: 1 };
    const res = resolveLoadingClip(
      { id: 'l1', src: '/a.wav', [field]: value } as unknown as LoadingClip,
      buf as AudioBuffer
    );
    expect('unusable' in res && res.unusable).toBe(`clip "l1": ${message}`);
  });
});
