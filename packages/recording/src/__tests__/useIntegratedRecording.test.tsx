import { startTransition } from 'react';
import { renderHook, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { attachedArrangement } from './helpers/attachedArrangement';
import type { Arrangement } from '@waveform-playlist/engine';
import type { ArrangementTrack, AudioClip } from '@waveform-playlist/core';
import { env, pushSamples, resetRecordingEnv } from './helpers/recordingEnv';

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

function makeTrack(id: string, clips: ArrangementTrack['clips'] = []): ArrangementTrack {
  return { id, name: id, clips } as ArrangementTrack;
}

const arrangementOf = (tracks: ArrangementTrack[]): Arrangement => attachedArrangement({ tracks });
const clipsOf = (arrangement: Arrangement, id: string) =>
  arrangement.getTracks().find((t) => t.id === id)!.clips;

beforeEach(() => {
  resetRecordingEnv();
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.clearAllMocks();
});

describe('useIntegratedRecording', () => {
  async function setupRecording(arrangement: Arrangement) {
    const rendered = renderHook(() => useIntegratedRecording(arrangement, 'track-1'));

    await act(async () => {
      await rendered.result.current.requestMicAccess();
    });
    await act(async () => {
      await rendered.result.current.startRecording();
    });
    expect(rendered.result.current.isRecording).toBe(true);
    return rendered;
  }

  it('exposes the meter and the recording progress as sources, not as state', async () => {
    const { result } = await setupRecording(arrangementOf([makeTrack('track-1')]));

    expect(typeof result.current.meter.subscribe).toBe('function');
    expect(result.current.meter.getSnapshot().levels.length).toBeGreaterThan(0);
    expect(typeof result.current.progress.subscribe).toBe('function');
    expect(result.current.progress.getSnapshot().peaks.length).toBeGreaterThan(0);
    for (const removed of [
      'duration',
      'level',
      'peakLevel',
      'levels',
      'peakLevels',
      'rmsLevels',
      'recordingPeaks',
    ]) {
      expect(result.current).not.toHaveProperty(removed);
    }
  });

  it('refuses to record onto a MIDI track (#756)', async () => {
    const midiTrack: ArrangementTrack = { ...makeTrack('track-1'), kind: 'midi', name: 'Keys' };
    const arrangement = arrangementOf([midiTrack]);
    const tracksBefore = arrangement.getTracks();
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 'track-1'));
    await act(async () => {
      await result.current.requestMicAccess();
    });

    let started: boolean | undefined;
    await act(async () => {
      started = await result.current.startRecording();
    });

    expect(started).toBe(false);
    expect(result.current.recordingTrackId).toBeNull();
    expect(result.current.isRecording).toBe(false);
    expect(result.current.error?.message).toBe(
      'Cannot start recording: "Keys" is a MIDI track. Select or create an audio track first.'
    );
    expect(arrangement.getTracks()).toBe(tracksBefore);
  });

  it.each(['midi', 'audio'] as const)(
    'the take lands on the track it was started on when a %s track is selected mid-take (#756)',
    async (otherKind) => {
      const arrangement = arrangementOf([
        { ...makeTrack('track-1'), kind: 'audio' },
        { ...makeTrack('track-2'), kind: otherKind },
      ]);
      const { result, rerender } = renderHook(
        ({ selected }: { selected: string }) => useIntegratedRecording(arrangement, selected),
        { initialProps: { selected: 'track-1' } }
      );
      await act(async () => {
        await result.current.requestMicAccess();
      });
      await act(async () => {
        await result.current.startRecording();
      });
      expect(result.current.isRecording).toBe(true);
      expect(result.current.recordingTrackId).toBe('track-1');

      rerender({ selected: 'track-2' });
      expect(result.current.recordingTrackId).toBe('track-1');
      act(() => pushSamples(1024));
      await act(async () => {
        await result.current.stopRecording();
      });

      expect(result.current.recordingTrackId).toBeNull();
      expect(clipsOf(arrangement, 'track-1')).toHaveLength(1);
      expect(clipsOf(arrangement, 'track-2')).toHaveLength(0);
    }
  );

  it('a second startRecording() during a take changes nothing: the take stays on its track (#756)', async () => {
    const arrangement = arrangementOf([
      { ...makeTrack('track-1'), kind: 'audio' },
      { ...makeTrack('track-2'), kind: 'audio' },
    ]);
    const { result, rerender } = renderHook(
      ({ selected }: { selected: string }) => useIntegratedRecording(arrangement, selected),
      { initialProps: { selected: 'track-1' } }
    );
    await act(async () => {
      await result.current.requestMicAccess();
    });
    await act(async () => {
      await result.current.startRecording();
    });
    rerender({ selected: 'track-2' });

    let second: boolean | undefined;
    await act(async () => {
      second = await result.current.startRecording();
    });

    expect(second).toBe(false);
    expect(result.current.isRecording).toBe(true);
    expect(result.current.recordingTrackId).toBe('track-1');

    act(() => pushSamples(1024));
    await act(async () => {
      await result.current.stopRecording();
    });
    expect(clipsOf(arrangement, 'track-1')).toHaveLength(1);
    expect(clipsOf(arrangement, 'track-2')).toHaveLength(0);
  });

  it('a second startRecording() while the first is still starting changes nothing (#756)', async () => {
    const arrangement = arrangementOf([
      { ...makeTrack('track-1'), kind: 'audio' },
      { ...makeTrack('track-2'), kind: 'audio' },
    ]);
    const { result, rerender } = renderHook(
      ({ selected }: { selected: string }) => useIntegratedRecording(arrangement, selected),
      { initialProps: { selected: 'track-1' } }
    );
    await act(async () => {
      await result.current.requestMicAccess();
    });

    let first: boolean | undefined;
    let second: boolean | undefined;
    await act(async () => {
      // Not awaited: the first start is parked in its async startup.
      const firstStart = result.current.startRecording();
      rerender({ selected: 'track-2' });
      second = await result.current.startRecording();
      first = await firstStart;
    });

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(result.current.isRecording).toBe(true);
    expect(result.current.recordingTrackId).toBe('track-1');

    act(() => pushSamples(1024));
    await act(async () => {
      await result.current.stopRecording();
    });
    expect(clipsOf(arrangement, 'track-1')).toHaveLength(1);
    expect(clipsOf(arrangement, 'track-2')).toHaveLength(0);

    // The take is over: a new one can start, on the track selected now.
    let third: boolean | undefined;
    await act(async () => {
      third = await result.current.startRecording();
    });
    expect(third).toBe(true);
    expect(result.current.recordingTrackId).toBe('track-2');
  });

  it('recordingTrackId is null again when a take ends on its own (microphone unplugged)', async () => {
    const arrangement = arrangementOf([{ ...makeTrack('track-1'), kind: 'audio' }]);
    const { result } = renderHook(() => useIntegratedRecording(arrangement, 'track-1'));
    await act(async () => {
      await result.current.requestMicAccess();
    });
    await act(async () => {
      await result.current.startRecording();
    });
    expect(result.current.recordingTrackId).toBe('track-1');

    // The browser ends the microphone track: useRecording stops by itself.
    const stream = result.current.stream!;
    const audioTrack = stream.getAudioTracks()[0] as unknown as {
      addEventListener: ReturnType<typeof vi.fn>;
    };
    // Every `ended` listener runs: the stream's owner and the take.
    const onEnded = audioTrack.addEventListener.mock.calls
      .filter(([type]) => type === 'ended')
      .map(([, listener]) => listener as () => void);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => {
      onEnded.forEach((listener) => listener());
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(result.current.isRecording).toBe(false);
    expect(result.current.recordingTrackId).toBeNull();
  });

  it('rejects changeDevice while recording (stream untouched, error surfaced)', async () => {
    const { result } = await setupRecording(arrangementOf([makeTrack('track-1')]));

    const streamBefore = result.current.stream;
    env.getUserMedia.mockClear();

    await act(async () => {
      await result.current.changeDevice('dev-b');
    });

    // Switching devices mid-recording stops the old stream's tracks without
    // firing 'ended' — the rest of the take silently records silence. The
    // guard must refuse instead.
    expect(env.getUserMedia).not.toHaveBeenCalled();
    expect(result.current.stream).toBe(streamBefore);
    expect(result.current.isRecording).toBe(true);
    expect(result.current.error?.message).toMatch(/recording/i);
  });

  it('rejects requestMicAccess while recording (stream and selection untouched, error surfaced)', async () => {
    const { result } = await setupRecording(arrangementOf([makeTrack('track-1')]));
    const streamBefore = result.current.stream;
    expect(result.current.selectedDevice).toBe('dev-a');

    env.getUserMedia.mockClear();
    // The default device has changed since: a request that went through would open it.
    env.defaultDeviceId = 'dev-b';
    await act(async () => {
      await result.current.requestMicAccess();
    });

    expect(env.getUserMedia).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(true);
    expect(result.current.stream).toBe(streamBefore);
    expect(result.current.selectedDevice).toBe('dev-a');
    expect(result.current.error?.message).toBe(
      'Cannot request microphone access while recording. Stop first.'
    );
  });

  // #1030: each way to have no take running.
  describe('recordingTrackId and recordingClipName are null while no take runs', () => {
    type Hook = { current: ReturnType<typeof useIntegratedRecording> };
    const start = async (result: Hook, clipName: string) => {
      let started: boolean | undefined;
      await act(async () => {
        started = await result.current.startRecording({ clipName });
      });
      return started;
    };
    const stop = (result: Hook) => act(async () => result.current.stopRecording());

    const endings: Record<string, (result: Hook) => Promise<void>> = {
      'a take that was stopped': async (result) => {
        expect(await start(result, 'Take')).toBe(true);
        expect(result.current.recordingTrackId).toBe('track-1');
        expect(result.current.recordingClipName).toBe('Take');
        act(() => pushSamples(1024));
        await stop(result);
        expect(result.current.error).toBeNull();
      },
      'a take that captured nothing': async (result) => {
        expect(await start(result, 'Take')).toBe(true);
        await stop(result);
        expect(result.current.error?.message).toBe('No audio data captured');
      },
      'a start that failed after it named its take': async (result) => {
        env.context.createAudioWorkletNode.mockImplementationOnce(() => {
          throw new Error('no worklet node');
        });
        expect(await start(result, 'Take')).toBe(false);
        expect(result.current.error?.message).toBe('no worklet node');
      },
    };

    it.each(Object.keys(endings))('after %s', async (ending) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const arrangement = arrangementOf([makeTrack('track-1')]);
      const { result } = renderHook(() => useIntegratedRecording(arrangement, 'track-1'));
      await act(async () => {
        await result.current.requestMicAccess();
      });

      await endings[ending](result);

      expect(result.current.isRecording).toBe(false);
      expect(result.current.recordingTrackId).toBeNull();
      expect(result.current.recordingClipName).toBeNull();
      // The next take names itself, also with no name of its own.
      await act(async () => {
        expect(await result.current.startRecording()).toBe(true);
      });
      expect(result.current.recordingTrackId).toBe('track-1');
      expect(result.current.recordingClipName).toBeNull();
    });

    it('a stop while a take is still starting cancels it (#1294)', async () => {
      const { result } = renderHook(() =>
        useIntegratedRecording(arrangementOf([makeTrack('track-1')]), 'track-1')
      );
      await act(async () => {
        await result.current.requestMicAccess();
      });
      let resumed = () => {};
      env.context.state = 'suspended';
      env.context.resume.mockImplementationOnce(
        () => new Promise<void>((resolve) => (resumed = resolve))
      );
      let starting: Promise<boolean> | undefined;
      await act(async () => {
        starting = result.current.startRecording({ clipName: 'Take' });
      });
      expect(env.context.resume).toHaveBeenCalled();

      await stop(result);
      await act(async () => {
        resumed();
        expect(await starting).toBe(false);
      });

      expect(result.current.isRecording).toBe(false);
      expect(result.current.recordingTrackId).toBeNull();
      expect(result.current.recordingClipName).toBeNull();
    });

    // `isRecording` turns true after an await, outside the transition, so it
    // renders before the id and the name that the start wrote inside it.
    it.each(Object.keys(endings))(
      'and a start inside a transition does not show them again, after %s',
      async (ending) => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const arrangement = arrangementOf([makeTrack('track-1'), makeTrack('track-2')]);
        const shown: string[] = [];
        const { result, rerender } = renderHook(
          ({ selected }) => {
            const hook = useIntegratedRecording(arrangement, selected);
            if (hook.isRecording) shown.push(hook.recordingTrackId + '/' + hook.recordingClipName);
            return hook;
          },
          { initialProps: { selected: 'track-1' } }
        );
        await act(async () => {
          await result.current.requestMicAccess();
        });
        await endings[ending](result);
        rerender({ selected: 'track-2' });
        shown.length = 0;

        await act(async () => {
          startTransition(() => {
            void result.current.startRecording({ clipName: 'Second' });
          });
        });

        expect(shown[shown.length - 1]).toBe('track-2/Second');
        expect(shown.filter((take) => /^track-1|Take$/.test(take))).toEqual([]);
      }
    );
  });

  it('a take with latency skipped keeps its whole buffer as its source (#913)', async () => {
    const arrangement = attachedArrangement(
      { tracks: [makeTrack('track-1', [])] },
      {
        isPlaying: () => false,
        position: () => 0,
        latency: () => ({
          lookAhead: 0,
          given: 256 / 48000,
          reported: () => 0,
          playedFrom: 0,
          position: () => 1,
        }),
      }
    );
    const rendered = renderHook(() => useIntegratedRecording(arrangement, 'track-1'));
    await act(async () => {
      await rendered.result.current.requestMicAccess();
    });
    await act(async () => {
      await rendered.result.current.startRecording();
    });

    act(() => pushSamples(1024));
    await act(async () => {
      await rendered.result.current.stopRecording();
    });

    const [take] = clipsOf(arrangement, 'track-1') as AudioClip[];
    // Seconds of the take's own buffer: 256 samples skipped, 768 played, 1024 held.
    expect(take.offset).toBe(256 / 48000);
    expect(take.duration).toBe(768 / 48000);
    expect(take.sourceDuration).toBe(1024 / 48000);
  });

  it('punch-in: recorded clip lands at the playhead and replaces overlapped content (#579)', async () => {
    const existingClip: AudioClip = {
      id: 'existing',
      start: 0,
      duration: 2048 / 48000,
      offset: 0,
      sourceDuration: 2048 / 48000,
      gain: 1,
    };
    const arrangement = arrangementOf([makeTrack('track-1', [existingClip])]);
    const rendered = await setupRecording(arrangement);

    act(() => pushSamples(1024));
    await act(async () => {
      await rendered.result.current.stopRecording();
    });

    const clips = clipsOf(arrangement, 'track-1') as AudioClip[];
    expect(clips).toHaveLength(2);

    const recorded = clips.find((c) => c.id !== 'existing')!;
    const carved = clips.find((c) => c.id === 'existing')!;

    // The take lands AT the playhead (0), not clamped past the existing clip
    expect(recorded.start).toBe(0);
    expect(recorded.duration).toBe(1024 / 48000);
    // #913: the take's source is its whole buffer, in seconds.
    expect(recorded.sourceDuration).toBe(1024 / 48000);

    // The overlapped head of the existing clip is carved away
    expect(carved.start).toBe(1024 / 48000);
    expect(carved.offset).toBe(1024 / 48000);
    expect(carved.duration).toBe(1024 / 48000);
  });

  it('finalizes the clip against the latest tracks (concurrent edits survive the stop handshake)', async () => {
    const arrangement = arrangementOf([makeTrack('track-1')]);
    const rendered = await setupRecording(arrangement);

    // Push one chunk so the finalized buffer is non-empty
    act(() => pushSamples(1024));

    // Defer the stop ack so the handshake stays in flight while tracks change
    env.recNode.port.postMessage = vi.fn((msg: { command?: string }) => {
      if (msg?.command === 'stop') {
        setTimeout(() => {
          env.recNode.port.onmessage?.({
            data: { channels: [], channelCount: 1, done: true },
          } as MessageEvent);
        }, 20);
      }
    });

    let stopPromise!: Promise<void>;
    act(() => {
      stopPromise = rendered.result.current.stopRecording() as unknown as Promise<void>;
    });

    // A concurrent edit lands while the stop handshake is in flight
    act(() => arrangement.addTrack(makeTrack('track-2')));

    await act(async () => {
      await stopPromise;
    });

    // The concurrently-added track must survive...
    expect(arrangement.getTracks().some((t) => t.id === 'track-2')).toBe(true);
    // ...and the recorded clip lands on track-1
    expect(clipsOf(arrangement, 'track-1')).toHaveLength(1);
  });
});
