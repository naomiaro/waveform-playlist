// #945: the microphone the picker names is the one that is open, read from
// the stream, and `hasLabels` says whether the device list can be offered
// before any microphone is open.
import { renderHook, act, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { announceArrangement } from '@waveform-playlist/engine';
import { attachedArrangement } from './helpers/attachedArrangement';
import { endedListener } from './helpers/endedListener';
import type { ArrangementTrack } from '@waveform-playlist/core';
import {
  env,
  playoutModule,
  pushSamples,
  resetRecordingEnv,
  workletsModule,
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

const core = await import('@waveform-playlist/core');
const { useIntegratedRecording } = await import('../hooks/useIntegratedRecording');
const { useMicrophoneAccess } = await import('../hooks/useMicrophoneAccess');

const arrangement = () =>
  attachedArrangement({
    tracks: [{ id: 't', name: 't', kind: 'audio', clips: [] } as unknown as ArrangementTrack],
  });

interface ListedDevice {
  deviceId: string;
  label: string;
}

/** What `enumerateDevices()` answers from now on. */
function listDevices(devices: ListedDevice[]): void {
  const mediaDevices = navigator.mediaDevices as unknown as {
    enumerateDevices: ReturnType<typeof vi.fn>;
  };
  mediaDevices.enumerateDevices.mockImplementation(async () =>
    devices.map((d) => ({ kind: 'audioinput', groupId: 'g', ...d }))
  );
}

// Before a grant, Firefox and WebKit list one entry with no id and no label
// (measured on #945; Chromium does the same without a remembered permission).
const REDACTED: ListedDevice[] = [{ deviceId: '', label: '' }];
const LISTED: ListedDevice[] = [
  { deviceId: 'dev-a', label: 'Mic A' },
  { deviceId: 'dev-b', label: 'Mic B' },
];

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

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

describe('useIntegratedRecording: selectedDevice is the open microphone', () => {
  it('names the default device when it is not the first of the list', async () => {
    listDevices(LISTED);
    env.defaultDeviceId = 'dev-b';
    const { result } = renderHook(() => useIntegratedRecording(arrangement(), 't'));

    await act(async () => {
      await result.current.requestMicAccess();
    });

    // The stream is dev-b's; the first of the list is dev-a.
    expect(result.current.selectedDevice).toBe('dev-b');
  });

  it("names Chromium's default entry when the default device is open", async () => {
    // Chromium lists a "default" entry, and the stream opened without an id
    // reports that id (measured on #945).
    listDevices([{ deviceId: 'default', label: 'Default - Mic A' }, ...LISTED]);
    env.defaultDeviceId = 'default';
    const { result } = renderHook(() => useIntegratedRecording(arrangement(), 't'));

    await act(async () => {
      await result.current.requestMicAccess();
    });

    expect(result.current.selectedDevice).toBe('default');
  });

  it('names nothing while no microphone is open, also with a full list', async () => {
    listDevices(LISTED);
    const { result } = renderHook(() => useIntegratedRecording(arrangement(), 't'));
    await act(settle);

    expect(result.current.devices.map((d) => d.deviceId)).toEqual(['dev-a', 'dev-b']);
    expect(result.current.selectedDevice).toBeNull();
    expect(env.getUserMedia).not.toHaveBeenCalled();
  });

  it('names nothing when the stream has no device id to report', async () => {
    listDevices(LISTED);
    env.defaultDeviceId = '';
    const { result } = renderHook(() => useIntegratedRecording(arrangement(), 't'));

    await act(async () => {
      await result.current.requestMicAccess();
    });

    expect(result.current.stream).not.toBeNull();
    expect(result.current.selectedDevice).toBeNull();
  });
});

describe('hasLabels: the list can be offered before a microphone is open', () => {
  it('is false for the redacted list a browser gives before a grant, and true after it', async () => {
    listDevices(REDACTED);
    const { result } = renderHook(() => useIntegratedRecording(arrangement(), 't'));
    await act(settle);
    expect(result.current.hasLabels).toBe(false);

    listDevices(LISTED);
    await act(async () => {
      await result.current.requestMicAccess();
    });

    expect(result.current.hasLabels).toBe(true);
  });

  it('is true before any stream when the browser already holds the permission, and changeDevice opens only the one chosen', async () => {
    listDevices(LISTED);
    const { result } = renderHook(() => useIntegratedRecording(arrangement(), 't'));
    await act(settle);
    expect(result.current.hasLabels).toBe(true);
    expect(result.current.stream).toBeNull();

    await act(async () => {
      await result.current.changeDevice('dev-b');
    });

    expect(env.getUserMedia).toHaveBeenCalledTimes(1);
    expect(env.getUserMedia.mock.lastCall![0].audio.deviceId).toEqual({ exact: 'dev-b' });
    expect(result.current.selectedDevice).toBe('dev-b');
  });

  it('keeps its value when an enumeration fails', async () => {
    listDevices(LISTED);
    const { result } = renderHook(() => useMicrophoneAccess());
    await act(settle);
    expect(result.current.hasLabels).toBe(true);

    (
      navigator.mediaDevices as unknown as { enumerateDevices: ReturnType<typeof vi.fn> }
    ).enumerateDevices.mockRejectedValueOnce(new Error('NotAllowedError'));
    await act(async () => {
      await result.current.requestAccess();
    });

    expect(result.current.error?.message).toBe('NotAllowedError');
    expect(result.current.hasLabels).toBe(true);
  });
});

describe('what a screen reader is told of the microphone (#1114)', () => {
  const { createAnnouncer } = core;

  /** `[name, message]` of each failure, as the provider of the arrangement hears them. */
  function mountHeard() {
    const heard: string[][] = [];
    const played = arrangement();
    announceArrangement(played, {
      ...createAnnouncer(),
      say: (name, facts) => {
        if (name === 'recordingStopped') heard.push([name]);
        if (!name.endsWith('Failed')) return;
        const { error } = facts() as { error: Error };
        heard.push([name, error.message]);
      },
    });
    type Props = { id: string | null; on?: typeof played };
    const view = renderHook(({ id, on = played }: Props) => useIntegratedRecording(on, id), {
      initialProps: { id: 't' } as Props,
    });
    return { heard, view, played };
  }

  it('is that it is not available when nobody asked for a take, each time it is refused', async () => {
    const { heard, view } = mountHeard();
    env.getUserMedia.mockImplementation(async () => {
      throw new Error('denied');
    });
    await act(async () => view.result.current.requestMicAccess());
    view.rerender({ id: null });
    expect(heard).toEqual([['microphoneFailed', 'denied']]);
    await act(async () => view.result.current.changeDevice('dev-b'));
    expect(heard).toEqual([
      ['microphoneFailed', 'denied'],
      ['microphoneFailed', 'denied'],
    ]);
  });

  it('is that the recording failed when a take was asked for', async () => {
    const { heard, view } = mountHeard();
    env.getUserMedia.mockRejectedValue(new Error('denied'));
    await act(async () => view.result.current.requestMicAccess());
    await act(async () => void (await view.result.current.startRecording()));
    view.rerender({ id: null });
    await act(async () => void (await view.result.current.startRecording()));
    expect(heard.map(([name]) => name)).toEqual([
      'microphoneFailed',
      'recordingFailed',
      'recordingFailed',
    ]);
    expect(heard[1][1]).toBe('No microphone stream available');
  });

  it('is each start that is refused, also of two in one task, and adds no take', async () => {
    const { heard, view, played } = mountHeard();
    const takes = vi.spyOn(played, 'addTake');
    await vi.waitFor(() => expect(played.canPlay).toBe(true));
    await act(async () => {
      void view.result.current.startRecording();
      void view.result.current.startRecording();
    });
    const none = ['recordingFailed', 'No microphone stream available'];
    expect(heard).toEqual([none, none]);
    expect(view.result.current.error?.message).toBe(none[1]);
    await act(async () => view.result.current.requestMicAccess());
    const [mic] = view.result.current.stream!.getAudioTracks();
    Object.assign(mic, { readyState: 'ended' });
    await act(async () => void (await view.result.current.startRecording()));
    expect(heard[2][1]).toMatch(/^The microphone stream has ended/);
    expect(heard).toHaveLength(3);
    expect(takes).not.toHaveBeenCalled();
  });

  it.each(['a stop', 'another arrangement'])(
    'is that there is no microphone also with %s in the same task',
    async (next) => {
      const { heard, view, played } = mountHeard();
      await vi.waitFor(() => expect(played.canPlay).toBe(true));
      await act(async () => {
        void view.result.current.startRecording();
        if (next === 'a stop') void view.result.current.stopRecording();
        else view.rerender({ id: 't', on: arrangement() });
      });
      view.rerender({ id: null });
      expect(heard).toEqual([['recordingFailed', 'No microphone stream available']]);
    }
  );

  it('is each error once, also while an older one of another kind stands', async () => {
    const { heard, view } = mountHeard();
    await act(async () => view.result.current.requestMicAccess());
    env.context.state = 'suspended';
    playoutModule.resumeGlobalAudioContext.mockRejectedValueOnce(new Error('no audio device'));
    await act(async () => void (await view.result.current.startRecording()));
    expect(heard).toEqual([['recordingFailed', 'no audio device']]);
    const end = endedListener(view.result.current.stream!);
    await act(async () => end());
    expect(heard.map(([name]) => name)).toEqual(['recordingFailed', 'microphoneFailed']);
    expect(heard[1][1]).toMatch(/^The microphone was disconnected/);
  });

  it('is nothing of a level meter that fails: the microphone may record', async () => {
    const { heard, view } = mountHeard();
    workletsModule.addMeterWorkletModule.mockRejectedValueOnce(new Error('no meter'));
    await act(async () => view.result.current.requestMicAccess());
    view.rerender({ id: null });
    expect(view.result.current.error?.message).toBe('no meter');
    expect(heard).toEqual([]);
  });

  it('is nothing of a refused change of the microphone while the take goes on', async () => {
    const { heard, view } = mountHeard();
    await act(async () => view.result.current.requestMicAccess());
    await act(async () => void (await view.result.current.startRecording()));
    await act(async () => view.result.current.changeDevice('dev-b'));
    await act(async () => view.result.current.requestMicAccess());
    expect(view.result.current.error?.message).toMatch(/^Cannot request microphone access/);
    expect(view.result.current.isRecording).toBe(true);
    expect(heard).toEqual([]);
  });

  it('is that the recording failed when the take captured nothing, and why it is lost', async () => {
    const { heard, view } = mountHeard();
    const record = async (end: () => unknown) => {
      heard.length = 0;
      await act(async () => view.result.current.requestMicAccess());
      await act(async () => void (await view.result.current.startRecording()));
      expect(view.result.current.isRecording).toBe(true);
      await act(async () => {
        await view.result.current.changeDevice('dev-b');
        await end();
      });
      await waitFor(() => expect(view.result.current.isRecording).toBe(false));
    };
    await record(() => view.result.current.stopRecording());
    const lost = ['recordingFailed', 'No audio data captured'];
    expect(heard).toEqual([lost]);
    // Not that the microphone could not be changed, which is over.
    expect(view.result.current.error?.message).toBe('No audio data captured');

    await record(() => endedListener(view.result.current.stream!)());
    expect(heard).toEqual([
      ['microphoneFailed', 'The microphone was disconnected or its permission was revoked.'],
      lost,
    ]);
    expect(view.result.current.error?.message).toMatch(/^The microphone was disconnected/);

    vi.mocked(core.createAudioBuffer).mockImplementationOnce(() => {
      throw new Error('out of memory');
    });
    await record(async () => {
      pushSamples(1024);
      await view.result.current.stopRecording();
    });
    expect(heard).toEqual([['recordingFailed', 'out of memory']]);
    // Each is said in place of "Recording stopped", which waits for the clip of the take.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 3100));
    });
    expect(heard).toHaveLength(1);
  });

  it('is once that it was lost during a take, which is saved', async () => {
    const { heard, view } = mountHeard();
    await act(async () => view.result.current.requestMicAccess());
    await act(async () => void (await view.result.current.startRecording()));
    const end = endedListener(view.result.current.stream!);
    await act(async () => end());
    expect(heard).toHaveLength(1);
    expect(heard[0][0]).toBe('microphoneFailed');
    expect(heard[0][1]).toMatch(/^The microphone was disconnected/);
    await act(async () => view.result.current.requestMicAccess());
    expect(heard).toHaveLength(1);
  });
});
