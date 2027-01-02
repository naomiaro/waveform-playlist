// A take the browser refuses: with no click it lets no audio context start, and
// leaves `resume()` pending. The start of the take says so, and nothing else does.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announceArrangement } from '@waveform-playlist/engine';
import type { ArrangementTrack } from '@waveform-playlist/core';
import { attachedArrangement } from './helpers/attachedArrangement';
import {
  AUDIO_REFUSAL,
  createMockStream,
  env,
  playoutModule,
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

const { createAnnouncer } = await import('@waveform-playlist/core');
const { useIntegratedRecording } = await import('../hooks/useIntegratedRecording');

/** Lets every pending `resume()` of the context settle, as the browser does once it runs. */
let run: () => void;

beforeEach(() => {
  resetRecordingEnv();
  env.isAudioAllowed = false;
  env.context.state = 'suspended';
  const running = new Promise<void>((resolve) => {
    run = () => {
      env.context.state = 'running';
      resolve();
    };
  });
  env.context.resume.mockImplementation(() => {
    if (env.isAudioAllowed) run();
    return running;
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

/** The hook on a track, and what a screen reader is told of each failure. */
async function mount() {
  const heard: string[][] = [];
  const arrangement = attachedArrangement({
    tracks: [{ id: 't', name: 't', kind: 'audio', clips: [] } as unknown as ArrangementTrack],
  });
  announceArrangement(arrangement, {
    ...createAnnouncer(),
    say: (name, facts) => {
      if (name.endsWith('Failed')) heard.push([name, (facts() as { error: Error }).error.message]);
    },
  });
  const { result } = renderHook(() => useIntegratedRecording(arrangement, 't'));
  await vi.waitFor(() => expect(arrangement.canPlay).toBe(true));
  const start = async () => {
    let started: boolean | undefined;
    await act(async () => {
      started = await result.current.startRecording();
    });
    return started;
  };
  return { arrangement, heard, result, start };
}

const meters = () =>
  env.context.createAudioWorkletNode.mock.calls.filter(([name]) => name === 'meter-processor');

const OPENINGS = {
  requestMicAccess: (hook: ReturnType<typeof useIntegratedRecording>) => hook.requestMicAccess(),
  changeDevice: (hook: ReturnType<typeof useIntegratedRecording>) => hook.changeDevice('dev-b'),
};

describe.each(Object.entries(OPENINGS))('%s where audio may not start yet', (_, open) => {
  it('returns with the microphone open and no error', async () => {
    const { result, heard } = await mount();
    await act(async () => open(result.current));
    expect(result.current.stream).not.toBeNull();
    expect(result.current.error).toBeNull();
    expect(heard).toEqual([]);
  });

  // An open microphone lets audio start without a click in Chromium and WebKit,
  // and a resume asked before it was open stays pending there.
  it('asks for the audio only once the microphone is open', async () => {
    const { result } = await mount();
    let openMicrophone = (_stream: MediaStream) => {};
    env.getUserMedia.mockImplementationOnce(
      () => new Promise<MediaStream>((resolve) => (openMicrophone = resolve))
    );
    await act(async () => void open(result.current));
    expect(env.getUserMedia).toHaveBeenCalledTimes(1);
    expect(playoutModule.resumeGlobalAudioContext).not.toHaveBeenCalled();
    await act(async () => openMicrophone(createMockStream('mic')));
    expect(playoutModule.resumeGlobalAudioContext).toHaveBeenCalledTimes(1);
  });

  it('reports a microphone that was denied, whose error has the same name', async () => {
    const { result, heard } = await mount();
    const denied = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    env.getUserMedia.mockRejectedValueOnce(denied);
    await act(async () => open(result.current));
    expect(result.current.stream).toBeNull();
    expect(result.current.error).toBe(denied);
    expect(heard).toEqual([['microphoneFailed', 'Permission denied']]);
  });

  it('reports any other failure of the audio context', async () => {
    const { result, heard } = await mount();
    playoutModule.resumeGlobalAudioContext.mockRejectedValueOnce(new Error('no audio device'));
    await act(async () => open(result.current));
    expect(result.current.error?.message).toBe('no audio device');
    expect(heard).toEqual([['microphoneFailed', 'no audio device']]);
  });
});

describe('a take the browser refuses', () => {
  it('is over at once: its track is free, the microphone stays open, and it is told once', async () => {
    const { arrangement, heard, result, start } = await mount();
    await act(async () => result.current.requestMicAccess());
    expect(await start()).toBe(false);
    expect(result.current.error?.name).toBe('NotAllowedError');
    expect(result.current.isRecording).toBe(false);
    expect(result.current.stream?.getAudioTracks()[0].readyState).toBe('live');
    expect([...arrangement.takeTrackIds]).toEqual([]);
    expect(heard).toEqual([['recordingFailed', AUDIO_REFUSAL]]);
  });

  it('is the error also where the meter has failed before', async () => {
    const { result, start } = await mount();
    env.context.state = 'running';
    workletsModule.addMeterWorkletModule.mockRejectedValueOnce(new Error('no meter'));
    await act(async () => result.current.requestMicAccess());
    expect(result.current.error?.message).toBe('no meter');
    env.context.state = 'suspended';
    expect(await start()).toBe(false);
    expect(result.current.error?.name).toBe('NotAllowedError');
  });

  it('is followed by a take with the next start, without a stop', async () => {
    const { result, start } = await mount();
    await act(async () => result.current.requestMicAccess());
    await start();
    env.isAudioAllowed = true;
    expect(await start()).toBe(true);
    expect(result.current.isRecording).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('does not start when something else lets the audio run; the meter does', async () => {
    const { result, start } = await mount();
    await act(async () => result.current.requestMicAccess());
    await start();
    expect(meters()).toHaveLength(0);
    await act(async () => run());
    expect(meters()).toHaveLength(1);
    expect(result.current.isRecording).toBe(false);
    expect(env.context.createAudioWorkletNode).toHaveBeenCalledTimes(1);
  });
});
