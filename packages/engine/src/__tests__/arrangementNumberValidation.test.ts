/**
 * The arrangement refuses non-finite, negative and out-of-range mixer and
 * loaded-clip numbers before mutating tracks, mixer, history or adapter, and
 * EditorEngine ignores a non-integer or < 1 ppqn (#985).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createClip, createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipTrack, LoadingClip } from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '../index';
import type { Arrangement, PlayoutAdapter } from '../index';
import { resolveLoadingClip } from '../arrangement/resolveLoadingClip';
import { recordingAdapter } from './helpers/recordingAdapter';

const SAMPLE_RATE = 48000;

function makeClip(id: string, overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    ...createClip({
      startSample: 0,
      durationSamples: 48000,
      offsetSamples: 0,
      sampleRate: SAMPLE_RATE,
      sourceDurationSamples: 96000,
    }),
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
    ['startSample NaN', { startSample: NaN }, TypeError],
    ['startSample Infinity', { startSample: Infinity }, TypeError],
    ['startSample negative', { startSample: -1 }, RangeError],
    ['offsetSamples NaN', { offsetSamples: NaN }, TypeError],
    ['offsetSamples negative', { offsetSamples: -10 }, RangeError],
    ['durationSamples NaN', { durationSamples: NaN }, TypeError],
    ['durationSamples 0', { durationSamples: 0 }, RangeError],
    ['durationSamples negative', { durationSamples: -5 }, RangeError],
    ['gain NaN', { gain: NaN }, TypeError],
    ['gain null', { gain: null as unknown as number }, TypeError],
    ['gain Infinity', { gain: Infinity }, TypeError],
    ['gain negative', { gain: -0.5 }, RangeError],
    ['sampleRate 0', { sampleRate: 0 }, RangeError],
    ['sampleRate negative', { sampleRate: -48000 }, RangeError],
    ['sourceDurationSamples NaN', { sourceDurationSamples: NaN }, TypeError],
    ['sourceDurationSamples negative', { sourceDurationSamples: -1 }, RangeError],
    ['startTick NaN', { startTick: NaN }, TypeError],
    ['startTick negative', { startTick: -1 }, RangeError],
    ['fadeIn null', { fadeIn: null as unknown as AudioClip['fadeIn'] }, TypeError],
    ['fadeIn non-object', { fadeIn: 42 as unknown as AudioClip['fadeIn'] }, TypeError],
    ['fadeIn missing duration', { fadeIn: {} as unknown as AudioClip['fadeIn'] }, TypeError],
    ['fadeIn string duration', { fadeIn: { duration: '1' as unknown as number } }, TypeError],
    ['fadeIn NaN', { fadeIn: { duration: NaN } }, TypeError],
    ['fadeIn Infinity', { fadeIn: { duration: Infinity } }, TypeError],
    ['fadeIn negative', { fadeIn: { duration: -0.5 } }, RangeError],
    ['fadeOut null', { fadeOut: null as unknown as AudioClip['fadeOut'] }, TypeError],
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

      expect(() =>
        arrangement.updateTrack('A', (t) => ({
          ...t,
          clips: [makeClip('c1', overrides)],
        }))
      ).toThrow(ErrorClass);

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
      // After c1 (0 to 48000), so only the bad number can refuse it.
      const clip = makeClip('c2', { startSample: 96000, ...overrides });

      expect(() => arrangement.addClip('A', clip)).toThrow(ErrorClass);
      expect(() => arrangement.addClip('A', clip, { undoable: true })).toThrow(ErrorClass);

      expect(snapshot(arrangement)).toEqual(before);
      expect(arrangement.getTracks()).toBe(before.tracks);
      expect(subscriber).not.toHaveBeenCalled();
    }
  );

  it('addClip accepts a valid clip after the same checks', () => {
    const arrangement = createArrangement({ tracks: [makeTrack('A')] });
    arrangement.addClip('A', makeClip('c2', { startSample: 96000 }));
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
      arrangement.setTracks([makeTrack('B', [makeClip('b1', { durationSamples: -5 })])])
    ).toThrow(RangeError);
    expect(() =>
      arrangement.addTrack(makeTrack('B', [makeClip('b1', { startSample: NaN })]))
    ).toThrow(TypeError);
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

  describe('a loaded clip without gain or sourceDurationSamples gets the values createClip() gives', () => {
    // A clip built in plain JavaScript without createClip().
    const partialClip = (over: Partial<AudioClip> = {}): AudioClip =>
      ({
        id: 'c1',
        startSample: 0,
        durationSamples: 48000,
        offsetSamples: 0,
        sampleRate: SAMPLE_RATE,
        ...over,
      }) as AudioClip;
    const entered = (arrangement: Arrangement, clipId = 'c1') =>
      arrangement.getTracks()[0].clips.find((c) => c.id === clipId) as AudioClip;

    it('without audio: gain 1 and the part it plays, and a right trim stops there', () => {
      const arrangement = createArrangement({ tracks: [makeTrack('A', [partialClip()])] });
      expect(entered(arrangement).gain).toBe(1);
      expect(entered(arrangement).sourceDurationSamples).toBe(48000);

      arrangement.trimClip('A', 'c1', 'right', 1000);
      expect(entered(arrangement).durationSamples).toBe(48000);
      arrangement.trimClip('A', 'c1', 'right', -12000);
      expect(entered(arrangement).durationSamples).toBe(36000);
    });

    it("with an audioBuffer: the buffer's length", () => {
      const audioBuffer = {
        length: 96000,
        duration: 2,
        sampleRate: SAMPLE_RATE,
        numberOfChannels: 1,
      } as unknown as AudioBuffer;
      const arrangement = createArrangement({
        tracks: [makeTrack('A', [partialClip({ audioBuffer })])],
      });
      expect(entered(arrangement).sourceDurationSamples).toBe(96000);
    });

    it("with waveform data only: its duration at the clip's sample rate", () => {
      const waveformData = { duration: 3, sample_rate: SAMPLE_RATE } as AudioClip['waveformData'];
      const arrangement = createArrangement({
        tracks: [makeTrack('A', [partialClip({ waveformData })])],
      });
      expect(entered(arrangement).sourceDurationSamples).toBe(3 * SAMPLE_RATE);
    });

    it('keeps the values a clip carries', () => {
      const arrangement = createArrangement({
        tracks: [makeTrack('A', [partialClip({ gain: 0.5, sourceDurationSamples: 96000 })])],
      });
      expect(entered(arrangement).gain).toBe(0.5);
      expect(entered(arrangement).sourceDurationSamples).toBe(96000);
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
      expect(entered(arrangement)).toMatchObject({ gain: 1, sourceDurationSamples: 48000 });
    });

    it.each([false, true])(
      'through addClip (undoable: %s), also after an undo and a redo',
      (undoable) => {
        const arrangement = createArrangement({ tracks: [makeTrack('A')] });
        arrangement.addClip('A', partialClip({ id: 'c2', startSample: 96000 }), { undoable });
        expect(entered(arrangement, 'c2')).toMatchObject({ gain: 1, sourceDurationSamples: 48000 });
        if (!undoable) return;
        arrangement.undo();
        arrangement.redo();
        expect(entered(arrangement, 'c2')).toMatchObject({ gain: 1, sourceDurationSamples: 48000 });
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

      expect(() => arrangement.moveClip('A', 'c1', badDelta)).toThrow(TypeError);
      expect(() => engine.moveClip('A', 'c1', badDelta)).toThrow(TypeError);
      expect(() => arrangement.trimClip('A', 'c1', 'left', badDelta)).toThrow(TypeError);
      expect(() => arrangement.trimClip('A', 'c1', 'right', badDelta)).toThrow(TypeError);
      expect(() => engine.trimClip('A', 'c1', 'left', badDelta)).toThrow(TypeError);
      expect(() => arrangement.splitClip('A', 'c1', badDelta)).toThrow(TypeError);
      expect(() => engine.splitClip('A', 'c1', badDelta)).toThrow(TypeError);

      expect(snapshot(arrangement)).toEqual(before);
      expect((arrangement.getTracks()[0].clips[0] as AudioClip).startSample).toBe(0);
      expect((arrangement.getTracks()[0].clips[0] as AudioClip).durationSamples).toBe(48000);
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
          startSample: 0,
          offsetSamples: 0,
          durationSamples: 1,
          gain: 0,
          fadeIn: { duration: 0 },
          fadeOut: { duration: 0.25 },
        }),
        makeClip('c2', {
          startSample: 1,
          offsetSamples: 0,
          durationSamples: 100,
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
      ['fadeIn null', { fadeIn: null as unknown as LoadingClip['fadeIn'] }, 'fadeIn'],
      ['fadeIn non-object', { fadeIn: 5 as unknown as LoadingClip['fadeIn'] }, 'fadeIn'],
      ['fadeIn missing duration', { fadeIn: {} as unknown as LoadingClip['fadeIn'] }, 'fadeIn'],
      ['fadeIn NaN', { fadeIn: { duration: NaN } }, 'fadeIn'],
      ['fadeIn Infinity', { fadeIn: { duration: Infinity } }, 'fadeIn'],
      ['fadeIn negative', { fadeIn: { duration: -0.2 } }, 'fadeIn'],
      ['fadeOut null', { fadeOut: null as unknown as LoadingClip['fadeOut'] }, 'fadeOut'],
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

  it.each([0, -1, 480.5, NaN, Infinity])(
    'ignores invalid adapter.ppqn (%s) and falls back to options.ppqn',
    (badPpqn) => {
      const engine = new EditorEngine({
        adapter: adapterWithPpqn(badPpqn),
        ppqn: 480,
        sampleRate: SAMPLE_RATE,
      });
      expect(engine.getState().ppqn).toBe(480);
      engine.dispose();
    }
  );

  it.each([0, -10, 12.5, NaN, Infinity])(
    'ignores invalid options.ppqn (%s) and falls back to default 960',
    (badPpqn) => {
      const engine = new EditorEngine({ ppqn: badPpqn, sampleRate: SAMPLE_RATE });
      expect(engine.getState().ppqn).toBe(960);
      engine.dispose();
    }
  );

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
