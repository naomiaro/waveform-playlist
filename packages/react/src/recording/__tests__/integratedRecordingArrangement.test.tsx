// #812: useIntegratedRecording works on the arrangement that owns the tracks.
// It reads the tracks from `arrangement.getTracks()` when it needs them, adds
// a take with one `arrangement.updateTrack()` (one undo step), and refuses to
// start on a track that is not in the arrangement or that holds a clip whose
// audio is not loaded (a punch-in can only carve loaded clips).
import { renderHook, act, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  announceArrangement,
  attachDecodeContext,
  attachPlayback,
} from '@waveform-playlist/engine';
import { attachedArrangement } from './helpers/attachedArrangement';
import type { Arrangement, LoadSource } from '@waveform-playlist/engine';
import { clipTimeUnits, createAnnouncer, isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';
import {
  env,
  fakeBuffer,
  pushSamples,
  recordingWorkletStarted,
  resetRecordingEnv,
} from './helpers/recordingEnv';

vi.mock(
  '@waveform-playlist/playout',
  async () => (await import('./helpers/recordingEnv')).playoutModule
);
vi.mock(
  '@waveform-playlist/worklets',
  async () => (await import('./helpers/recordingEnv')).workletsModule
);
vi.mock('@waveform-playlist/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/core')>();
  return { ...actual, ...(await import('./helpers/recordingEnv')).coreOverrides };
});

const { useIntegratedRecording } = await import('../hooks/useIntegratedRecording');
type IntegratedRecordingOptions =
  import('../hooks/useIntegratedRecording').IntegratedRecordingOptions;

const RATE = 48000;

function track(id: string, clips: ArrangementTrack['clips'] = [], name = id): ArrangementTrack {
  return { id, kind: 'audio', name, clips, muted: false, soloed: false, volume: 1, pan: 0 };
}

function loadedClip(id: string, startSample: number, durationSamples: number): AudioClip {
  return {
    id,
    start: startSample / RATE,
    duration: durationSamples / RATE,
    offset: 0,
    sourceDuration: durationSamples / RATE,
    gain: 1,
  };
}

/** A context that is never used to decode: the loadSource of each test decides. */
const DECODE_CONTEXT = { sampleRate: RATE } as unknown as BaseAudioContext;

function arrangementOf(tracks: ArrangementTrack[], loadSource?: LoadSource): Arrangement {
  const arrangement = attachedArrangement({
    tracks,
    loadSource: loadSource ?? (() => new Promise<AudioBuffer>(() => {})),
  });
  attachDecodeContext(arrangement, async () => DECODE_CONTEXT);
  return arrangement;
}

async function mount(
  arrangement: Arrangement,
  selected: string | null = 'track-1',
  options: IntegratedRecordingOptions = {}
) {
  const rendered = renderHook(
    ({ id }: { id: string | null }) => useIntegratedRecording(arrangement, id, options),
    { initialProps: { id: selected } }
  );
  await act(async () => {
    await rendered.result.current.requestMicAccess();
  });
  return rendered;
}

type Rendered = Awaited<ReturnType<typeof mount>>;

/** Start a take, push `samples`, stop it. Returns what startRecording resolved. */
async function recordTake(rendered: Rendered, samples = 1024): Promise<boolean> {
  let started = false;
  await act(async () => {
    started = await rendered.result.current.startRecording();
  });
  if (!started) return false;
  act(() => pushSamples(samples));
  await act(async () => {
    await rendered.result.current.stopRecording();
  });
  return true;
}

const clipsOf = (arrangement: Arrangement, id: string) =>
  arrangement.getTracks().find((t) => t.id === id)!.clips;

beforeEach(() => {
  resetRecordingEnv(RATE);
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('a take is an edit of the arrangement (#812)', () => {
  it('a take is one undo step and undo removes it', async () => {
    const existing = loadedClip('existing', RATE, RATE);
    const arrangement = arrangementOf([track('track-1', [existing])]);
    const rendered = await mount(arrangement);
    expect(arrangement.canUndo).toBe(false);

    expect(await recordTake(rendered)).toBe(true);
    const clips = clipsOf(arrangement, 'track-1');
    expect(clips).toHaveLength(2);
    const take = clips.find((c) => c.id !== 'existing') as AudioClip;
    expect(take).toMatchObject({ start: 0, duration: 1024 / RATE, offset: 0 });
    // Core's generated id: one from the time alone could repeat (#1313).
    expect(take.id).toMatch(/^clip_[0-9a-f-]{36}$/);
    expect(arrangement.canUndo).toBe(true);

    act(() => arrangement.undo());
    expect(clipsOf(arrangement, 'track-1').map((c) => c.id)).toEqual(['existing']);
    // One step: nothing more to undo.
    expect(arrangement.canUndo).toBe(false);
  });

  it('a take the playout adapter throws on is saved, with no error of the hook (#1225)', async () => {
    const arrangement = arrangementOf([track('track-1')]);
    const rendered = await mount(arrangement);
    const updateTrack = arrangement.updateTrack.bind(arrangement);
    // As the arrangement does for an adapter that throws: after the change was made.
    vi.spyOn(arrangement, 'updateTrack').mockImplementation((...args) => {
      updateTrack(...args);
      throw new Error('adapter down');
    });

    expect(await recordTake(rendered)).toBe(true);

    expect(clipsOf(arrangement, 'track-1')).toHaveLength(1);
    expect(rendered.result.current.error).toBeNull();
  });

  it('punch-in over a clip that loaded and was never edited carves it', async () => {
    const source: LoadingClip = { id: 'loaded-later', src: '/a.wav' };
    const arrangement = arrangementOf([track('track-1', [source])], async () => fakeBuffer(4096));
    await waitFor(() => expect(isLoadingClip(clipsOf(arrangement, 'track-1')[0])).toBe(false));
    const rendered = await mount(arrangement);

    expect(await recordTake(rendered)).toBe(true);
    const clips = clipsOf(arrangement, 'track-1') as AudioClip[];
    const carved = clips.find((c) => c.id === 'loaded-later')!;
    expect(carved).toMatchObject({
      start: 1024 / RATE,
      offset: 1024 / RATE,
      duration: 3072 / RATE,
    });
    expect(clips.find((c) => c.id !== 'loaded-later')).toMatchObject({
      start: 0,
      duration: 1024 / RATE,
    });
  });

  it('a loading clip that came back during the take and has less than a unit of its peaks after it is reported as removed (#1067)', async () => {
    const arrangement = arrangementOf([track('track-1')]);
    const rendered = await mount(arrangement);
    const changes: unknown[] = [];
    arrangement.subscribe(({ edit, ...change }) => {
      // The take's own announcements ('recording') are not edits.
      if (change.type !== 'recording') changes.push({ ...change, kind: edit?.kind });
    });
    let started = false;
    await act(async () => {
      started = await rendered.result.current.startRecording();
    });
    expect(started).toBe(true);
    // A clip still loading enters during the take (an undo brings one back),
    // inside the take's range [0, 1024 samples), with its peaks ending one
    // grid unit after the take ends: carved at the take's end, nothing of
    // its peaks is left, and the carve drops it.
    const loading: LoadingClip = {
      id: 'L',
      src: '/l.wav',
      start: 0.007087933891452848,
      offset: 0.1042700563557446,
      waveformData: { sample_rate: RATE, scale: 256, duration: 0.11851545999268359 } as never,
    };
    act(() => arrangement.updateTrack('track-1', (t) => ({ ...t, clips: [loading] })));
    changes.length = 0;
    act(() => pushSamples(1024));
    await act(async () => {
      await rendered.result.current.stopRecording();
    });
    expect(clipsOf(arrangement, 'track-1').map((c) => c.id)).not.toContain('L');
    expect(changes).toEqual([
      {
        type: 'update',
        kind: 'clipAdd',
        removedClips: [{ trackId: 'track-1', clipId: 'L', cause: 'requested' }],
      },
    ]);
  });

  it('the tail of a clip the take splits takes no id another track holds, and the take is saved (#1119)', async () => {
    const split = loadedClip('S', 0, 4096);
    const tailId = `S-carve-${clipTimeUnits(2048 / RATE)}`;
    const holder = loadedClip(tailId, 0, 1024);
    const arrangement = arrangementOf([track('track-1', [split]), track('track-2', [holder])]);
    // The take starts at 1024 samples, inside S: S keeps a head and a tail.
    attachPlayback(arrangement, { isPlaying: () => false, position: () => 1024 / RATE });
    const rendered = await mount(arrangement, 'track-1');
    expect(await recordTake(rendered)).toBe(true);
    expect(rendered.result.current.error).toBeNull();
    const ids = clipsOf(arrangement, 'track-1').map((c) => c.id);
    expect(ids).toEqual(['S', `${tailId}-2`, expect.any(String)]);
    expect(clipsOf(arrangement, 'track-2').map((c) => c.id)).toEqual([tailId]);
  });

  it('a take on a track the app added to an empty arrangement lands on it, and undo removes the take and not the track', async () => {
    const arrangement = arrangementOf([]);
    const rendered = await mount(arrangement, 'new-track');

    let started = false;
    await act(async () => {
      arrangement.addTrack(track('new-track'));
      started = await rendered.result.current.startRecording();
    });
    expect(started).toBe(true);
    act(() => pushSamples(1024));
    await act(async () => {
      await rendered.result.current.stopRecording();
    });
    expect(clipsOf(arrangement, 'new-track')).toHaveLength(1);

    act(() => arrangement.undo());
    expect(arrangement.getTracks().map((t) => t.id)).toEqual(['new-track']);
    expect(clipsOf(arrangement, 'new-track')).toHaveLength(0);
  });

  // The maintainer's rulings of 2026-12-24, as <daw-editor>'s take has them
  // (daw-editor-take-transport.test.ts). The refusal itself: engine's
  // trackOfATake.test.ts.
  describe('the track of a take', () => {
    const LOST = 'The recording on "Vocals" could not be saved: the track is gone.';
    /** A take on a track whose adding is the newest undo step. */
    async function takeOnNewTrack() {
      const arrangement = arrangementOf([track('track-1')]);
      arrangement.addTrack(track('new', [], 'Vocals'), { undoable: true });
      const rendered = await mount(arrangement, 'new');
      await act(async () => {
        await rendered.result.current.startRecording();
      });
      act(() => pushSamples(1024));
      const stop = () =>
        act(async () => {
          await rendered.result.current.stopRecording();
        });
      return { arrangement, rendered, stop };
    }

    it('cannot be removed until the take is saved', async () => {
      const { arrangement, stop } = await takeOnNewTrack();
      expect(() => arrangement.removeTrack('new')).toThrow('Cannot remove track "Vocals"');
      // Also by a listener of the change that brings the clip.
      const refusals: string[] = [];
      const unsubscribe = arrangement.subscribe(({ type }) => {
        if (type !== 'update') return;
        try {
          arrangement.removeTrack('new');
        } catch (err) {
          refusals.push(String(err));
        }
      });
      await stop();
      unsubscribe();
      expect(refusals).toEqual([expect.stringContaining('Cannot remove track "Vocals"')]);
      expect(clipsOf(arrangement, 'new')).toHaveLength(1);
      arrangement.removeTrack('new');
      expect(arrangement.getTracks().map((t) => t.id)).toEqual(['track-1']);
    });

    it('taken away by an Undo: the take goes on, and its loss is told at Stop with its audio', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { arrangement, rendered, stop } = await takeOnNewTrack();
      act(() => arrangement.undo());
      expect(rendered.result.current.isRecording).toBe(true);
      expect(rendered.result.current.error).toBeNull();
      act(() => pushSamples(1024));
      const after = arrangement.getTracks();
      // The editor that plays the arrangement announces the error, once.
      const say = vi.fn();
      const release = vi.fn();
      announceArrangement(arrangement, { ...createAnnouncer(), say, hold: () => release });
      await stop();
      // In place of "Recording stopped", which would wait for the take's clip.
      expect(release).toHaveBeenCalledTimes(1);

      expect(arrangement.getTracks()).toBe(after);
      expect(rendered.result.current.error?.message).toBe(LOST);
      expect(warn).toHaveBeenCalledWith(`[waveform-playlist] ${LOST}`);
      expect(rendered.result.current.lostTake).toEqual({
        trackId: 'new',
        audioBuffer: expect.objectContaining({ length: 2048 }),
        start: 0,
        duration: 2048 / RATE,
        offset: 0,
      });

      rendered.rerender({ id: 'track-1' });
      const failures = say.mock.calls.filter(([name]) => name === 'recordingFailed');
      expect(failures.map(([, facts]) => facts())).toEqual([
        { error: rendered.result.current.error },
      ]);
      // The next take lets go of both.
      await act(async () => {
        await rendered.result.current.startRecording();
      });
      expect(rendered.result.current.lostTake).toBeNull();
      expect(rendered.result.current.error).toBeNull();
    });

    it('brought back by a Redo before Stop: the take is saved', async () => {
      const { arrangement, rendered, stop } = await takeOnNewTrack();
      act(() => arrangement.undo());
      act(() => arrangement.redo());
      await stop();
      expect(clipsOf(arrangement, 'new')).toHaveLength(1);
      expect(rendered.result.current.lostTake).toBeNull();
      expect(rendered.result.current.error).toBeNull();
    });

    it.each(['a Redo of its removal', 'an aborted transaction'])(
      'taken away by %s: the loss is told, with its audio',
      async (way) => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const arrangement = arrangementOf([track('track-1')]);
        const redo = way.startsWith('a Redo');
        if (!redo) arrangement.beginTransaction();
        arrangement.addTrack(track('new', [], 'Vocals'), { undoable: true });
        if (redo) {
          arrangement.removeTrack('new');
          arrangement.undo();
        }
        const rendered = await mount(arrangement, 'new');
        await act(async () => {
          await rendered.result.current.startRecording();
        });
        act(() => pushSamples(1024));
        act(() => void (redo ? arrangement.redo() : arrangement.abortTransaction()));
        expect(arrangement.getTracks().map((t) => t.id)).toEqual(['track-1']);
        await act(async () => {
          await rendered.result.current.stopRecording();
        });
        expect(rendered.result.current.error?.message).toBe(LOST);
        expect(rendered.result.current.lostTake?.audioBuffer.length).toBe(1024);
        expect(arrangement.takeTrackIds.size).toBe(0);
      }
    );

    it('the app hands in another arrangement: the take is saved in its own, or told as lost once', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      for (const gone of [false, true]) {
        const own = arrangementOf([]);
        own.addTrack(track('new', [], 'Vocals'), { undoable: true });
        const other = arrangementOf([track('new', [], 'Other')]);
        const rendered = renderHook(
          ({ arrangement }) => useIntegratedRecording(arrangement, 'new'),
          { initialProps: { arrangement: own } }
        );
        await act(async () => {
          await rendered.result.current.requestMicAccess();
        });
        await act(async () => {
          await rendered.result.current.startRecording();
        });
        act(() => pushSamples(1024));
        if (gone) act(() => own.undo());
        await act(async () => {
          rendered.rerender({ arrangement: other });
        });
        await act(async () => {
          await rendered.result.current.stopRecording();
        });
        const told = warn.mock.calls.filter(([text]) => String(text).includes(LOST));
        expect(told).toHaveLength(gone ? 1 : 0);
        expect(rendered.result.current.lostTake?.audioBuffer.length).toBe(gone ? 1024 : undefined);
        if (!gone) expect(clipsOf(own, 'new')).toHaveLength(1);
        expect(clipsOf(other, 'new')).toEqual([]);
        expect(own.takeTrackIds.size + other.takeTrackIds.size).toBe(0);
        rendered.unmount();
      }
    });
  });

  it('a track that became a MIDI track during the take: the arrangement refuses the take, the hook reports it, nothing changes', async () => {
    const arrangement = arrangementOf([track('track-1')]);
    const rendered = await mount(arrangement);
    await act(async () => {
      await rendered.result.current.startRecording();
    });
    act(() => pushSamples(1024));
    act(() => arrangement.updateTrack('track-1', (t) => ({ ...t, kind: 'midi' })));
    const after = arrangement.getTracks();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => {
      await rendered.result.current.stopRecording();
    });

    expect(arrangement.getTracks()).toBe(after);
    const error = rendered.result.current.error as Error & { cause?: unknown };
    expect(error.message).toBe(
      'The recording on "track-1" could not be saved: the track does not take it.'
    );
    // The arrangement's own error is kept.
    expect((error.cause as Error).message).toContain('Track "track-1" is a midi track');
    expect(warn).toHaveBeenCalledWith(`[waveform-playlist] ${error.message}`, error.cause);
    expect(rendered.result.current.lostTake).toMatchObject({
      trackId: 'track-1',
      duration: 1024 / RATE,
    });
  });
});

describe('the take is named as in <daw-editor> (#1179)', () => {
  async function takeName(clipName?: string) {
    const arrangement = arrangementOf([track('track-1')]);
    const rendered = await mount(arrangement);
    await act(async () => {
      await rendered.result.current.startRecording(
        clipName === undefined ? undefined : { clipName }
      );
    });
    const whileRecording = rendered.result.current.recordingClipName;
    act(() => pushSamples(1024));
    await act(async () => {
      await rendered.result.current.stopRecording();
    });
    const take = clipsOf(arrangement, 'track-1')[0] as AudioClip;
    return { saved: take.name, whileRecording, after: rendered.result.current.recordingClipName };
  }

  it('without a clipName the clip is saved as Recording', async () => {
    expect(await takeName()).toEqual({ saved: 'Recording', whileRecording: null, after: null });
  });

  it('a clipName names the clip, trimmed, and is recordingClipName while the take runs', async () => {
    expect(await takeName('  Vocal take ')).toEqual({
      saved: 'Vocal take',
      whileRecording: '  Vocal take ',
      after: null,
    });
  });

  it('a blank clipName is no name', async () => {
    expect((await takeName('   ')).saved).toBe('Recording');
  });
});

describe('a second start before the first take is drawn (#1179)', () => {
  it('is refused and leaves the running take its name and its recordingTrackId', async () => {
    const arrangement = arrangementOf([track('track-1')]);
    const rendered = renderHook(() => useIntegratedRecording(arrangement, 'track-1', {}));
    await act(async () => {
      await rendered.result.current.requestMicAccess();
    });
    let first = false;
    let second = true;
    await act(async () => {
      first = await rendered.result.current.startRecording({ clipName: 'A' });
      // No render in between: the second start sees what the first left.
      second = await rendered.result.current.startRecording({ clipName: 'B' });
    });
    expect([first, second]).toEqual([true, false]);
    expect(rendered.result.current.recordingTrackId).toBe('track-1');
    expect(rendered.result.current.recordingClipName).toBe('A');
    act(() => pushSamples(1024));
    await act(async () => {
      await rendered.result.current.stopRecording();
    });
    expect(clipsOf(arrangement, 'track-1').map((c) => c.name)).toEqual(['A']);
  });
});

describe('startRecording refuses before anything is recorded (#812)', () => {
  async function refusal(arrangement: Arrangement, selected = 'track-1') {
    const rendered = await mount(arrangement, selected);
    const tracksBefore = arrangement.getTracks();
    let started: boolean | undefined;
    await act(async () => {
      started = await rendered.result.current.startRecording();
    });
    expect(started).toBe(false);
    expect(rendered.result.current.isRecording).toBe(false);
    expect(rendered.result.current.recordingTrackId).toBeNull();
    expect(recordingWorkletStarted()).toBe(false);
    expect(arrangement.getTracks()).toBe(tracksBefore);
    return rendered.result.current.error?.message;
  }

  it('refuses over a pending clip, a failed load and an unusable clip, each with its own message', async () => {
    // The first load pending: the playlist is not ready yet (#1203).
    const first = arrangementOf([track('track-1', [{ id: 'p', src: '/pending.wav' }], 'Vocals')]);
    expect(await refusal(first)).toBe(
      'Cannot start recording: the playlist is not ready yet. Start the take once it is ' +
        '(`canPlay`: `useIsPlaying().canPlay`, or `daw-ready` on `<daw-editor>`).'
    );

    // A clip added after the first ready, still loading.
    const pending = arrangementOf([track('track-1', [], 'Vocals')]);
    await waitFor(() => expect(pending.canPlay).toBe(true));
    pending.addClip('track-1', { id: 'p', src: '/pending.wav' } as never);
    expect(await refusal(pending)).toBe(
      'Cannot start recording: "Vocals" holds a clip whose audio is still loading ("p"). ' +
        'Start the take once it has loaded.'
    );

    const failed = arrangementOf(
      [track('track-1', [{ id: 'f', src: '/missing.wav' }], 'Vocals')],
      async () => {
        throw new Error('404 Not Found');
      }
    );
    await waitFor(() => expect(failed.sources.getSnapshot().failedCount).toBe(1));
    expect(await refusal(failed)).toBe(
      'Cannot start recording: the audio of clip "f" on "Vocals" could not be loaded ' +
        '(404 Not Found). Retry it with arrangement.retry(), or remove the clip.'
    );

    // A duration that is not usable: the audio loads, the clip cannot be made.
    const unusable = arrangementOf(
      [track('track-1', [{ id: 'u', src: '/short.wav', duration: -1 }], 'Vocals')],
      async () => fakeBuffer(1000)
    );
    await waitFor(() => expect(unusable.sources.getSnapshot().failedCount).toBe(1));
    expect(await refusal(unusable)).toBe(
      'Cannot start recording: a clip on "Vocals" cannot be made from its audio ' +
        '(clip "u": duration must be a positive, finite number of seconds, got -1). Correct or remove the clip.'
    );
  });

  it('refuses a selected track id the arrangement does not hold, naming it', async () => {
    const arrangement = arrangementOf([track('track-1')]);
    expect(await refusal(arrangement, 'not-there')).toBe(
      'Cannot start recording: the selected track "not-there" is not in the arrangement. ' +
        'Add it with arrangement.addTrack() first.'
    );
  });

  it('a track added in the same handler as the start is accepted', async () => {
    const arrangement = arrangementOf([]);
    const rendered = await mount(arrangement, 'added');
    let started: boolean | undefined;
    await act(async () => {
      arrangement.addTrack(track('added'));
      started = await rendered.result.current.startRecording();
    });
    expect(started).toBe(true);
    expect(rendered.result.current.recordingTrackId).toBe('added');
    expect(rendered.result.current.error).toBeNull();
  });
});

describe('a take that never captures lets its track go', () => {
  /** A start that waits for the audio context for ever. */
  const never = () => {
    env.context.state = 'suspended';
    env.context.resume = vi.fn(() => new Promise<void>(() => {}));
  };
  const setup = async () => {
    const arrangement = arrangementOf([track('track-1')]);
    const rendered = await mount(arrangement);
    return { arrangement, rendered, hook: rendered.result };
  };
  const isFree = (arrangement: Arrangement) => {
    expect([...arrangement.takeTrackIds]).toEqual([]);
    arrangement.removeTrack('track-1');
    expect(arrangement.getTracks()).toEqual([]);
  };

  it('when its start fails', async () => {
    const { arrangement, hook } = await setup();
    env.context.createAudioWorkletNode = vi.fn(() => {
      throw new Error('no node');
    });
    let started: boolean | undefined;
    await act(async () => {
      started = await hook.current.startRecording();
    });
    expect(started).toBe(false);
    isFree(arrangement);
  });

  it('when it is stopped before its start settles', async () => {
    const { arrangement, hook } = await setup();
    never();
    act(() => void hook.current.startRecording());
    expect(() => arrangement.removeTrack('track-1')).toThrow('Cannot remove track');
    await act(async () => hook.current.stopRecording());
    isFree(arrangement);
  });

  it('when its component unmounts before its start settles', async () => {
    const { arrangement, rendered, hook } = await setup();
    never();
    act(() => void hook.current.startRecording());
    expect(arrangement.takeTrackIds.size).toBe(1);
    rendered.unmount();
    isFree(arrangement);
  });
});
