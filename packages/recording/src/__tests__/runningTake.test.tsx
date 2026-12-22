// The take on the arrangement (#1294): useIntegratedRecording adds it when it
// starts and removes it on every way it ends, and the playback controls pause,
// resume and stop it there.
import { renderHook, act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArrangementTrack } from '@waveform-playlist/core';
import { attachedArrangement } from './helpers/attachedArrangement';
import {
  env,
  pushSamples,
  recordingWorkletStarted,
  resetRecordingEnv,
} from './helpers/recordingEnv';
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
const { playoutModule, workletsModule } = await import('./helpers/recordingEnv');

type Hook = { current: ReturnType<typeof useIntegratedRecording> };

const track = { id: 't1', name: 't1', kind: 'audio', clips: [] } as unknown as ArrangementTrack;
const arrangementWithTrack = () => attachedArrangement({ tracks: [track] });
const clips = (arrangement: ReturnType<typeof arrangementWithTrack>) =>
  arrangement.getTracks()[0].clips;
const commands = () =>
  env.recNode.port.postMessage.mock.calls.map(([msg]) => (msg as { command: string }).command);

async function openMic(result: Hook) {
  await act(async () => {
    await result.current.requestMicAccess();
  });
}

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

  it('pauses and resumes the capture, from the take and from the hook', async () => {
    const arrangement = arrangementWithTrack();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
    await startTake(result);
    const [take] = arrangement.takes;
    act(() => take.pause());
    expect(result.current.isPaused).toBe(true);
    expect(take.phase.getSnapshot()).toBe('paused');
    act(() => take.resume());
    expect(result.current.isPaused).toBe(false);
    expect(take.phase.getSnapshot()).toBe('recording');
    act(() => result.current.pauseRecording());
    expect(take.phase.getSnapshot()).toBe('paused');
    act(() => result.current.resumeRecording());
    expect(take.phase.getSnapshot()).toBe('recording');
    expect(commands()).toEqual(['start', 'pause', 'resume', 'pause', 'resume']);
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

  it('a pause holds it: it starts paused, unless a resume came first', async () => {
    for (const resumed of [false, true]) {
      resetRecordingEnv();
      const arrangement = arrangementWithTrack();
      const { result, unmount } = renderHook(() => useIntegratedRecording(arrangement, 't1'));
      await openMic(result);
      const release = parkWorkletLoad();
      let started: Promise<boolean> | undefined;
      act(() => {
        started = result.current.startRecording();
      });
      await act(async () => {});
      const [take] = arrangement.takes;
      act(() => {
        take.pause();
        if (resumed) take.resume();
      });
      expect(take.phase.getSnapshot()).toBe('starting');
      await act(async () => {
        release();
        expect(await started).toBe(true);
      });
      expect(take.phase.getSnapshot()).toBe(resumed ? 'recording' : 'paused');
      expect(result.current.isPaused).toBe(!resumed);
      unmount();
    }
  });
});
