// The take on the arrangement (#1294): useIntegratedRecording adds it when it
// starts and removes it on every way it ends, and the playback controls end
// it there.
import { renderHook, act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipTimelineSamples, createValueSource, peaksScaleAtZoom } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip } from '@waveform-playlist/core';
import { attachPlayback, type Arrangement, type TakePhase } from '@waveform-playlist/engine';
import { attachedArrangement } from './helpers/attachedArrangement';
import {
  env,
  pushSamples,
  recordingWorkletStarted,
  resetRecordingEnv,
} from './helpers/recordingEnv';
import { endedListener } from './helpers/endedListener';
import { renderHookInActivity } from './helpers/activity';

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
const { coreOverrides, playoutModule, workletsModule } = await import('./helpers/recordingEnv');

type Hook = { current: ReturnType<typeof useIntegratedRecording> };

const track = { id: 't1', name: 't1', kind: 'audio', clips: [] } as unknown as ArrangementTrack;
const arrangementWithTrack = () => attachedArrangement({ tracks: [track] });
const clips = (arrangement: ReturnType<typeof arrangementWithTrack>) =>
  arrangement.getTracks()[0].clips;

async function openMic(result: Hook) {
  await act(async () => {
    await result.current.requestMicAccess();
  });
}

const unplug = (result: Hook) => endedListener(result.current.stream as MediaStream)();

async function startTake(result: Hook) {
  await openMic(result);
  await act(async () => {
    expect(await result.current.startRecording()).toBe(true);
  });
  act(() => pushSamples(1024));
}

/** Makes the next worklet load wait; returns what lets it go on. */
function parkWorkletLoad(): () => void {
  let release = () => {};
  workletsModule.addRecordingWorkletModule.mockImplementationOnce(
    () => new Promise<void>((resolve) => (release = resolve))
  );
  return () => release();
}

beforeEach(() => {
  coreOverrides.appendPeaks.mockImplementation((existing) => existing);
  resetRecordingEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('the running take on the arrangement', () => {
  it('is added with the call to startRecording(), and records once the capture runs', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    let started: Promise<boolean> | undefined;
    act(() => {
      started = result.current.startRecording();
    });
    expect(arrangement.takes.map((t) => [t.trackId, t.phase.getSnapshot()])).toEqual([
      ['t1', 'starting'],
    ]);
    expect(arrangement.recordingTrackIds.size).toBe(0);
    await act(async () => {
      await started;
    });
    expect(arrangement.takes[0].phase.getSnapshot()).toBe('recording');
    expect([...arrangement.recordingTrackIds]).toEqual(['t1']);
  });

  it('stop() on the take saves it as stopRecording() does, once, and removes it', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await startTake(result);
    const [take] = arrangement.takes;
    await act(async () => {
      const stopped = take.stop();
      expect(take.phase.getSnapshot()).toBe('stopping');
      expect(arrangement.takes).toEqual([]);
      // Still being saved: what it replaces stays muted.
      expect([...arrangement.recordingTrackIds]).toEqual(['t1']);
      expect(take.stop()).toBe(stopped);
      await Promise.all([stopped, result.current.stopRecording()]);
    });
    expect(clips(arrangement)).toHaveLength(1);
    expect(arrangement.recordingTrackIds.size).toBe(0);
    expect(result.current.isRecording).toBe(false);
    act(() => arrangement.undo());
    expect(clips(arrangement)).toHaveLength(0);
  });

  it('is removed when it is unmounted mid-take, and a later take is another one', async () => {
    const arrangement = arrangementWithTrack();
    const { result, hide, show } = renderHookInActivity(() =>
      useIntegratedRecording(arrangement, 't1')
    );
    await startTake(result as Hook);
    const [first] = arrangement.takes;
    await act(async () => hide());
    expect(arrangement.takes).toEqual([]);
    await act(async () => first.stop());
    expect(arrangement.recordingTrackIds.size).toBe(0);
    expect(clips(arrangement)).toHaveLength(1);
    await act(async () => show());
    await startTake(result as Hook);
    expect(arrangement.takes).toHaveLength(1);
    expect(arrangement.takes[0]).not.toBe(first);
  });

  it('is removed when it is hidden while still starting', async () => {
    const arrangement = arrangementWithTrack();
    const { result, hide } = renderHookInActivity(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result as Hook);
    const release = parkWorkletLoad();
    act(() => void result.current.startRecording());
    expect(arrangement.takes).toHaveLength(1);
    await act(async () => hide());
    expect(arrangement.takes).toEqual([]);
    await act(async () => release());
    expect(arrangement.takes).toEqual([]);
  });

  it('a refused start adds none, and one that fails removes its take', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    // No microphone: useRecording refuses.
    await act(async () => {
      expect(await result.current.startRecording()).toBe(false);
    });
    expect(arrangement.takes).toEqual([]);
    playoutModule.resumeGlobalAudioContext.mockClear();
    const { result: missing } = renderHook(() => useIntegratedRecording(arrangement, 'gone'));
    const seen = vi.fn();
    arrangement.subscribe(seen);
    await act(async () => {
      expect(await missing.current.startRecording()).toBe(false);
    });
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('a take that is still starting', () => {
  for (const how of ['the take', 'the hook'] as const) {
    it(`a stop through ${how} cancels it: nothing records when the wait is over`, async () => {
      const arrangement = arrangementWithTrack();
      const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
      await openMic(result);
      const release = parkWorkletLoad();
      let started: Promise<boolean> | undefined;
      act(() => {
        started = result.current.startRecording({ clipName: 'Cancelled' });
      });
      await act(async () => {});
      await act(async () => {
        await (how === 'the take' ? arrangement.takes[0].stop() : result.current.stopRecording());
      });
      // The stop does not wait for the start, which may never settle (#1052).
      expect(arrangement.takes).toEqual([]);
      await act(async () => {
        release();
        expect(await started).toBe(false);
      });
      expect(recordingWorkletStarted()).toBe(false);
      expect(result.current.isRecording).toBe(false);
      expect(result.current.error).toBeNull();
      expect(arrangement.recordingTrackIds.size).toBe(0);
    });
  }

  it('a start after the cancelled one records, also while that one still waits', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    const release = parkWorkletLoad();
    act(() => void result.current.startRecording({ clipName: 'First' }));
    await act(async () => {});
    await act(async () => {
      await result.current.stopRecording();
      expect(await result.current.startRecording({ clipName: 'Second' })).toBe(true);
    });
    await act(async () => release());
    expect(result.current.isRecording).toBe(true);
    expect(result.current.recordingClipName).toBe('Second');
    act(() => pushSamples(512));
    await act(async () => result.current.stopRecording());
    expect(clips(arrangement).map((c) => c.name)).toEqual(['Second']);
  });

  it('a stop from a listener as it is added cancels it, and it is let go', async () => {
    const arrangement = arrangementWithTrack();
    const removed = vi.fn();
    const addTake = arrangement.addTake.bind(arrangement);
    arrangement.addTake = (take) => {
      const remove = addTake(take);
      return () => {
        removed();
        remove();
      };
    };
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    const unsubscribe = arrangement.subscribe(() => void arrangement.takes[0]?.stop());
    await act(async () => {
      expect(await result.current.startRecording()).toBe(false);
    });
    unsubscribe();
    expect(removed).toHaveBeenCalledTimes(1);
    expect(recordingWorkletStarted()).toBe(false);
    expect(result.current.error).toBeNull();
    // Nothing of it is in the way of the next one.
    await startTake(result);
    expect(arrangement.takes).toHaveLength(1);
  });

  it('a stop from a listener as it begins to record ends and saves it', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    let stopped: Promise<void> | undefined;
    arrangement.subscribe(() => {
      const [take] = arrangement.takes;
      if (take?.phase.getSnapshot() !== 'recording') return;
      pushSamples(1024);
      stopped = take.stop();
    });
    await act(async () => {
      await result.current.startRecording();
      await stopped;
    });
    expect(stopped).toBeDefined();
    expect(arrangement.takes).toEqual([]);
    expect(clips(arrangement)).toHaveLength(1);
    expect(result.current.isRecording).toBe(false);
  });

  it('a cancelled start whose worklet then fails to load reports no error', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    let fail = (_err: Error) => {};
    workletsModule.addRecordingWorkletModule.mockImplementationOnce(
      () => new Promise<void>((_resolve, reject) => (fail = reject))
    );
    act(() => void result.current.startRecording());
    await act(async () => {});
    await act(async () => result.current.stopRecording());
    await act(async () => fail(new Error('no module')));
    expect(result.current.error).toBeNull();
  });
});

describe('the end of a take', () => {
  it('stop() on a take that is over does not reach the next one', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await startTake(result);
    const [first] = arrangement.takes;
    // It ends without a stop: the microphone is unplugged.
    await act(async () => {
      unplug(result);
    });
    await act(async () => vi.waitFor(() => expect(clips(arrangement)).toHaveLength(1)));
    await startTake(result);
    const [second] = arrangement.takes;
    await act(async () => {
      expect(first.stop()).toBe(first.stop());
      await first.stop();
    });
    expect(arrangement.takes).toEqual([second]);
    expect(result.current.isRecording).toBe(true);
  });

  it('it is out of `takes` as soon as its microphone is unplugged', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await startTake(result);
    await act(async () => {
      unplug(result);
      expect(arrangement.takes).toEqual([]);
      expect([...arrangement.recordingTrackIds]).toEqual(['t1']);
    });
  });

  it('another arrangement ends it, and it is saved into its own', async () => {
    const own = arrangementWithTrack();
    const other = arrangementWithTrack();
    const { result, rerender } = renderHook(
      ({ arrangement }: { arrangement: Arrangement }) => useIntegratedRecording(arrangement, 't1'),
      { initialProps: { arrangement: own } }
    );
    await startTake(result);
    expect(result.current.recordingTrackId).toBe('t1');
    rerender({ arrangement: other });
    expect(own.takes).toEqual([]);
    // Still being saved: `other` has a track of the same id, which records nothing.
    expect(result.current.isRecording).toBe(true);
    expect(result.current.recordingTrackId).toBeNull();
    expect(result.current.recordingStartSample).toBeNull();
    await act(async () => vi.waitFor(() => expect(clips(own)).toHaveLength(1)));
    expect(clips(other)).toHaveLength(0);
    expect(result.current.isRecording).toBe(false);
  });

  it('another arrangement whose own take is starting: this one is shown until it is saved', async () => {
    const own = arrangementWithTrack();
    const other = arrangementWithTrack();
    const { source: phase } = createValueSource<TakePhase>('starting');
    other.addTake({ trackId: 't1', phase, captureStart: () => null, stop: async () => {} });
    const { result, rerender } = renderHook(
      ({ arrangement }: { arrangement: Arrangement }) => useIntegratedRecording(arrangement, 't1'),
      { initialProps: { arrangement: own } }
    );
    await startTake(result);
    rerender({ arrangement: other });
    expect(other.takes).toHaveLength(1);
    expect(result.current.isRecording).toBe(true);
    await act(async () => vi.waitFor(() => expect(clips(own)).toHaveLength(1)));
    expect(result.current.isRecording).toBe(false);
  });

  it('the microphone cannot be changed as soon as the take captures', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    env.getUserMedia.mockClear();
    await act(async () => {
      await result.current.startRecording();
      // Before the render that says `isRecording`.
      await result.current.changeDevice('other');
      await result.current.requestMicAccess();
    });
    expect(env.getUserMedia).not.toHaveBeenCalled();
    expect(result.current.error?.message).toMatch(/while recording/);
  });
});

describe('where and when a take starts', () => {
  it('while the playlist plays, or is about to, it is refused with an error', async () => {
    const arrangement = arrangementWithTrack();
    attachPlayback(arrangement, { isPlaying: () => true, position: () => 3 });
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    await act(async () => {
      expect(await result.current.startRecording()).toBe(false);
    });
    expect(result.current.error?.message).toMatch(
      /^Cannot start recording: the playlist is playing/
    );
    expect(arrangement.takes).toEqual([]);
    expect(recordingWorkletStarted()).toBe(false);
  });

  it('it lands where the player is as the capture begins, not where it was asked for', async () => {
    const arrangement = arrangementWithTrack();
    let position = 2;
    let isPlaying = false;
    attachPlayback(arrangement, { isPlaying: () => isPlaying, position: () => position });
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    expect(result.current.recordingStartSample).toBeNull();
    const release = parkWorkletLoad();
    act(() => void result.current.startRecording());
    await act(async () => {});
    expect(result.current.recordingStartSample).toBeNull();
    // The app's overdub began to play while the worklet loaded.
    isPlaying = true;
    position = 2.50001;
    await act(async () => release());
    position = 4;
    act(() => pushSamples(1024));
    expect(result.current.isRecording).toBe(true);
    const start = result.current.recordingStartSample!;
    const { sampleRate } = env.rawAudioContext;
    expect(start).toBe(Math.floor(2.50001 * sampleRate));
    await act(async () => result.current.stopRecording());
    expect(result.current.recordingStartSample).toBeNull();
    const clip = clips(arrangement)[0] as AudioClip;
    expect(clipTimelineSamples(clip, sampleRate).startSample).toBe(start);
  });

  it("the preview's start is counted at the provider's rate, whatever rate the take is recorded at", async () => {
    resetRecordingEnv(48000);
    const arrangement = arrangementWithTrack();
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 2.50001,
      sampleRate: () => 44100,
    });
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await startTake(result);
    act(() => pushSamples(4800));
    const start = Math.floor(2.50001 * 44100);
    expect(result.current.recordingStartSample).toBe(start);
    await act(async () => result.current.stopRecording());
    const clip = clips(arrangement)[0] as AudioClip;
    expect(clip.start).toBe(start / 44100);
    expect(clipTimelineSamples(clip, 44100).startSample).toBe(start);
    // Its length is of its own audio, at the rate it was recorded at.
    expect(clip.audioBuffer?.sampleRate).toBe(48000);
    expect(clip.duration).toBeCloseTo(clip.audioBuffer!.length / 48000, 9);
  });

  it("the provider's rate changes during the take: the preview's start and peaks follow", async () => {
    const { appendPeaks, concatenateAudioData } =
      await vi.importActual<typeof import('@waveform-playlist/core')>('@waveform-playlist/core');
    coreOverrides.appendPeaks.mockImplementation(appendPeaks as never);
    coreOverrides.concatenateAudioData.mockImplementationOnce(concatenateAudioData as never);
    const arrangement = arrangementWithTrack();
    let rate = 48000;
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 10,
      sampleRate: () => rate,
      samplesPerPixel: () => 512,
    });
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    await act(async () => void (await result.current.startRecording()));
    act(() => pushSamples(48000));
    expect(result.current.recordingStartSample).toBe(480000);

    rate = 44100;
    act(() => pushSamples(48000));
    // Cut again from the audio: the peaks so far were for the old rate.
    expect(coreOverrides.concatenateAudioData).toHaveBeenCalledTimes(1);
    act(() => pushSamples(128));
    expect(coreOverrides.concatenateAudioData).toHaveBeenCalledTimes(1);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(result.current.recordingStartSample).toBe(441000);
    const [peaks] = result.current.progress.getSnapshot().peaks;
    expect(peaks.length / 2).toBe(Math.ceil(((96128 / 48000) * 44100) / 512));
    for (let x = 0; x < peaks.length / 2; x++) expect(peaks[2 * x + 1]).toBeGreaterThan(0);

    await act(async () => result.current.stopRecording());
    expect((clips(arrangement)[0] as AudioClip).start).toBe(10);
  });

  it("the provider is zoomed during the take: the preview's peaks are cut again, once", async () => {
    const { appendPeaks, concatenateAudioData } =
      await vi.importActual<typeof import('@waveform-playlist/core')>('@waveform-playlist/core');
    coreOverrides.appendPeaks.mockImplementation(appendPeaks as never);
    coreOverrides.concatenateAudioData.mockClear();
    coreOverrides.concatenateAudioData.mockImplementationOnce(concatenateAudioData as never);
    const arrangement = arrangementWithTrack();
    let zoom = 2048;
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 0,
      sampleRate: () => 48000,
      samplesPerPixel: () => zoom,
    });
    // The provider's zoom counts, not the hook's option.
    const { result } = renderHook(() =>
      useIntegratedRecording(arrangement, 't1', { samplesPerPixel: 1024 })
    );
    const drawn = async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
      return result.current.progress.getSnapshot().peaks[0];
    };
    await openMic(result);
    await act(async () => void (await result.current.startRecording()));
    const push = (value: number) =>
      act(() =>
        env.recNode.port.onmessage!({
          data: { channels: [new Float32Array(2048).fill(value)] },
        } as MessageEvent)
      );
    push(0.5);
    push(0);
    expect((await drawn()).length / 2).toBe(2);
    expect(coreOverrides.concatenateAudioData).not.toHaveBeenCalled();

    zoom = 256;
    push(0);
    push(0);
    push(0);
    const peaks = await drawn();
    // As fine as the audio: eight pixels for each message, the first eight loud.
    expect(peaks.length / 2).toBe(40);
    const loud = Array.from({ length: 40 }, (_, x) => peaks[2 * x + 1] > 0);
    expect(loud).toEqual(Array.from({ length: 40 }, (_, x) => x < 8));
    expect(coreOverrides.concatenateAudioData).toHaveBeenCalledTimes(1);
    await act(async () => result.current.stopRecording());
  });

  it.each([
    [48000, 48000, 2],
    [44100, 48000, 2 * (48000 / 44100)],
    [44100, 48000, 1],
    [48000, 48000, 4],
  ])(
    'at the closest zooms the preview has each sample: provider %i Hz, take %i Hz, zoom %d',
    async (viewRate, rate, zoom) => {
      const { appendPeaks } =
        await vi.importActual<typeof import('@waveform-playlist/core')>('@waveform-playlist/core');
      coreOverrides.appendPeaks.mockImplementation(appendPeaks as never);
      resetRecordingEnv(rate);
      const arrangement = arrangementWithTrack();
      attachPlayback(arrangement, {
        isPlaying: () => false,
        position: () => 0,
        sampleRate: () => viewRate,
        samplesPerPixel: () => zoom,
      });
      const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
      await openMic(result);
      await act(async () => void (await result.current.startRecording()));
      act(() => pushSamples(480));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
      const { peaks, lineSamplesPerPixel } = result.current.progress.getSnapshot();
      const ownZoom = (zoom * rate) / viewRate;
      const isLine = ownZoom <= 2;
      if (isLine) expect(lineSamplesPerPixel).toBeCloseTo(ownZoom, 10);
      else expect(lineSamplesPerPixel).toBeUndefined();
      expect(peaks[0].length / 2).toBe(isLine ? 480 : Math.ceil(480 / ownZoom));
      await act(async () => result.current.stopRecording());
      // The next take starts with no peaks, and says nothing of the last ones.
      await act(async () => void (await result.current.startRecording()));
      expect(result.current.progress.getSnapshot().lineSamplesPerPixel).toBeUndefined();
      await act(async () => result.current.stopRecording());
    }
  );

  it.each([
    [44100, 48000],
    [48000, 44100],
    [undefined, 44100],
  ])("the preview's peaks fill its box: provider %s Hz, take %i Hz", async (viewRate, rate) => {
    const { appendPeaks } =
      await vi.importActual<typeof import('@waveform-playlist/core')>('@waveform-playlist/core');
    coreOverrides.appendPeaks.mockImplementation(appendPeaks as never);
    resetRecordingEnv(rate);
    const arrangement = arrangementWithTrack();
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 0,
      ...(viewRate && { sampleRate: () => viewRate }),
    });
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await openMic(result);
    await act(async () => void (await result.current.startRecording()));
    // Ten seconds in messages, the first of each second loud.
    for (let i = 0; i < 100; i++) {
      const samples = new Float32Array(rate / 10).fill(i % 10 === 0 ? 0.5 : 0);
      act(() => env.recNode.port.onmessage!({ data: { channels: [samples] } } as MessageEvent));
    }
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    const [peaks] = result.current.progress.getSnapshot().peaks;
    const pixelsPerSecond = (viewRate ?? rate) / 1024;
    expect(peaks.length / 2).toBe(Math.ceil(10 * pixelsPerSecond));
    const isLoud = (x: number) => peaks[2 * x + 1] > 0;
    for (let second = 0; second < 10; second++) {
      expect(isLoud(Math.floor((second + 0.05) * pixelsPerSecond))).toBe(true);
      expect(isLoud(Math.floor((second + 0.15) * pixelsPerSecond))).toBe(false);
      expect(isLoud(Math.floor((second + 0.95) * pixelsPerSecond))).toBe(false);
    }
    expect(coreOverrides.appendPeaks.mock.lastCall![2 as 0]).toBe(
      peaksScaleAtZoom(1024, viewRate ?? rate, rate)
    );
    await act(async () => result.current.stopRecording());
  });
});
