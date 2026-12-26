import { renderHook, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { attachedArrangement } from './helpers/attachedArrangement';
import {
  attachPlayback,
  takeSkip,
  type Arrangement,
  type TakePhase,
} from '@waveform-playlist/engine';
import { createValueSource, type ArrangementTrack, type AudioClip } from '@waveform-playlist/core';
import { createMockNode, env, pushSamples, resetRecordingEnv } from './helpers/recordingEnv';

/**
 * Latency compensation of a finalized take, run through useIntegratedRecording
 * on an arrangement (#812).
 *
 * The playback that runs with a take is heard late, by the adapter's
 * `lookAhead` (Tone.js: 100 ms) and the device's latency. The clip's
 * offset skips both (engine's `takeSkip`), and its duration is shorter by
 * the same amount. A take shorter than that is discarded. The context that
 * records is another one here, with latencies of its own that count for nothing.
 */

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

interface TakeInput {
  bufferLength: number;
  sampleRate: number;
  /** Of the adapter that plays. */
  outputLatency: number;
  lookAhead: number;
  /** The take runs with no playback. */
  isSolo?: boolean;
  recordingStartTime: number;
  /** Clips already on the track. */
  clips?: AudioClip[];
}

interface TakeResult {
  startSample: number;
  offsetSamples: number;
  durationSamples: number;
  discarded: boolean;
  error: Error | null;
}

const TRACK_ID = 'track-1';

/** Record one take of `bufferLength` samples and read it back from the arrangement. */
async function recordTake(input: TakeInput): Promise<TakeResult> {
  resetRecordingEnv(input.sampleRate);
  env.rawAudioContext.outputLatency = 0.3;
  env.context.lookAhead = 0.4;
  const existing = input.clips ?? [];
  const track = {
    kind: 'audio',
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    id: TRACK_ID,
    name: TRACK_ID,
    clips: existing,
  } satisfies ArrangementTrack;
  let isPlaying = false;
  const arrangement: Arrangement = attachedArrangement(
    { tracks: [track] },
    {
      isPlaying: () => isPlaying,
      position: () => 0,
      latency: () =>
        isPlaying
          ? {
              lookAhead: input.lookAhead,
              given: undefined,
              reported: () => input.outputLatency,
              playedFrom: 0,
              position: () => 1,
            }
          : null,
    }
  );
  attachPlayback(arrangement, {
    isPlaying: () => false,
    position: () => input.recordingStartTime,
  });
  const { result } = renderHook(() => useIntegratedRecording(arrangement, TRACK_ID));
  await act(async () => {
    await result.current.requestMicAccess();
  });
  await act(async () => {
    await result.current.startRecording();
  });
  isPlaying = !input.isSolo;
  act(() => pushSamples(input.bufferLength));
  // Playback stops before the take is saved.
  isPlaying = false;
  await act(async () => {
    await result.current.stopRecording();
  });

  // The take is the one clip with an AudioBuffer: a carve of an existing clip
  // can leave a piece of it with a new id.
  const clips = arrangement.getTracks()[0].clips as AudioClip[];
  const take = clips.find((c) => c.audioBuffer !== undefined);
  return {
    // The take's times are seconds; read back as samples of its buffer.
    startSample: take ? Math.round(take.start * input.sampleRate) : -1,
    offsetSamples: take ? Math.round(take.offset * input.sampleRate) : -1,
    durationSamples: take ? Math.round(take.duration * input.sampleRate) : 0,
    discarded: take === undefined,
    error: result.current.error,
  };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

/** One track, played by an adapter 0.12 s ahead of what is heard while `player.isPlaying`. */
function playedLate() {
  resetRecordingEnv();
  const player = { isPlaying: false, played: () => 1 };
  const track = {
    ...{ kind: 'audio', id: TRACK_ID, name: TRACK_ID, clips: [] },
    ...{ muted: false, soloed: false, volume: 1, pan: 0 },
  } as ArrangementTrack;
  const arrangement = attachedArrangement(
    { tracks: [track] },
    {
      isPlaying: () => player.isPlaying,
      position: () => 0,
      latency: () =>
        player.isPlaying
          ? { lookAhead: 0, given: 0.12, reported: () => 0, playedFrom: 0, position: player.played }
          : null,
    }
  );
  const offsets = () => (arrangement.getTracks()[0].clips as AudioClip[]).map((c) => c.offset);
  return { arrangement, player, offsets };
}

async function mountRecorder(arrangement: Arrangement) {
  const hook = renderHook(() => useIntegratedRecording(arrangement, TRACK_ID));
  await act(async () => hook.result.current.requestMicAccess());
  await act(async () => void (await hook.result.current.startRecording()));
  return hook;
}

describe('the latency is the take’s own', () => {
  it('a play that begins while a take without playback is being saved takes nothing from it', async () => {
    const { arrangement, player, offsets } = playedLate();
    const { result } = await mountRecorder(arrangement);
    act(() => pushSamples(48000));
    await act(async () => {
      const saved = result.current.stopRecording();
      player.isPlaying = true;
      await saved;
    });
    expect(offsets()).toEqual([0]);
  });

  it('of two takes on one track, the one being saved keeps its own', async () => {
    const { arrangement, player, offsets } = playedLate();
    const first = await mountRecorder(arrangement);
    const node = env.recNode;
    node.port.postMessage = vi.fn(); // the end of the first take waits
    player.isPlaying = true;
    act(() => pushSamples(48000));
    let saved = Promise.resolve();
    act(() => {
      saved = first.result.current.stopRecording();
    });
    player.isPlaying = false;

    env.recNode = createMockNode();
    const second = await mountRecorder(arrangement);
    expect(arrangement.takes).toHaveLength(1);
    await act(async () => {
      node.port.onmessage!({ data: { channels: [], done: true } } as MessageEvent);
      await saved;
    });
    expect(offsets()).toEqual([0.12]);
    act(() => pushSamples(48000 * 2));
    await act(async () => second.result.current.stopRecording());
    // It is longer than the first, which it replaces.
    expect(offsets()).toEqual([0]);
  });

  it('a take without playback that starts while an overdub is being saved is kept whole', async () => {
    const { arrangement, player, offsets } = playedLate();
    // The overdub of another capture, held until it is on its track.
    const phase = createValueSource<TakePhase>('recording');
    arrangement.addTake({
      trackId: TRACK_ID,
      phase: phase.source,
      captureStart: () => null,
      stop: async () => {},
    });
    player.isPlaying = true;
    phase.publish('stopping');
    player.isPlaying = false;
    const { result } = await mountRecorder(arrangement);
    act(() => pushSamples(48000));
    await act(async () => result.current.stopRecording());
    expect(offsets()).toEqual([0]);
  });
});

describe('what was captured before the playback began', () => {
  const RATE = 48000;

  /** A take of `seconds`, with playback that has played `played` of them. */
  async function countedIn(seconds: number, played: number) {
    const setup = playedLate();
    const hook = await mountRecorder(setup.arrangement);
    env.context.rawContext.currentTime = 20; // its first sample is at 20 s
    setup.player.isPlaying = true;
    setup.player.played = () => 0;
    const shown: number[] = [];
    const seen = () => shown.push(takeSkip(setup.arrangement, TRACK_ID));
    env.context.rawContext.currentTime = 20.5;
    act(() => pushSamples(RATE / 2, 20));
    seen();
    env.context.rawContext.currentTime = 20 + seconds;
    setup.player.played = () => played;
    act(() => pushSamples((seconds - 0.5) * RATE, 20));
    seen();
    setup.player.isPlaying = false;
    await act(async () => hook.result.current.stopRecording());
    const clips = setup.arrangement.getTracks()[0].clips as AudioClip[];
    return { ...setup, hook, clips, shown };
  }

  it('a count-in is kept in the audio, before the offset of the clip', async () => {
    const { clips, shown } = await countedIn(4, 2);
    expect(clips).toHaveLength(1);
    const [clip] = clips;
    expect(clip.audioBuffer!.length).toBe(4 * RATE);
    expect([clip.start, clip.sourceDuration]).toEqual([0, 4]);
    expect(clip.offset * RATE).toBeCloseTo(2.12 * RATE, 6);
    expect((clip.offset + clip.duration) * RATE).toBeCloseTo(4 * RATE, 6);
    // The preview: nothing in the count-in, then what the clip has.
    expect(shown[0]).toBeGreaterThan(0.5);
    expect(shown[1]).toBeCloseTo(2.12, 9);
  });

  it('its left edge brings the count-in back; Undo and Redo of the take', async () => {
    const { arrangement, clips } = await countedIn(4, 2);
    const { id, offset } = clips[0];
    const clip = () => (arrangement.getTracks()[0].clips as AudioClip[])[0];
    arrangement.undo();
    expect(clip()).toBeUndefined();
    arrangement.redo();
    expect(clip()).toMatchObject({ id, offset });
    arrangement.moveClip(id, 3);
    arrangement.trimClip(id, 'left', -2);
    expect(clip().offset).toBeCloseTo(0.12, 6);
    expect(clip().start).toBeCloseTo(1, 6);
  });

  it('a stop before the bar saves nothing, and says so', async () => {
    const { clips, hook } = await countedIn(1, 0);
    expect(clips).toHaveLength(0);
    expect(hook.result.current.error?.message).toBe(
      'Recording was too short to save. Try recording for longer.'
    );
  });
});

describe('latency compensation', () => {
  const defaultInput: TakeInput = {
    bufferLength: 44100, // 1 second
    sampleRate: 44100,
    outputLatency: 0.01, // 10ms
    lookAhead: 0.1, // 100ms (Tone.js default)
    recordingStartTime: 0,
  };

  it('computes correct offset for typical latency values', async () => {
    const result = await recordTake(defaultInput);

    // totalLatency = 0.01 + 0.1 = 0.11s → floor(0.11 * 44100) = 4851 samples
    expect(result.offsetSamples).toBe(4851);
    expect(result.durationSamples).toBe(44100 - 4851);
    expect(result.discarded).toBe(false);
  });

  it('a take without playback is kept whole: nothing was heard late', async () => {
    const result = await recordTake({ ...defaultInput, isSolo: true });
    expect(result.offsetSamples).toBe(0);
    expect(result.durationSamples).toBe(44100);
  });

  it('discards recording shorter than latency compensation', async () => {
    const result = await recordTake({
      ...defaultInput,
      bufferLength: 100, // very short: 100 samples < 4851 offset
    });

    expect(result.discarded).toBe(true);
    expect(result.error?.message).toBe(
      'Recording was too short to save. Try recording for longer.'
    );
  });

  it('handles zero latency', async () => {
    const result = await recordTake({
      ...defaultInput,
      outputLatency: 0,
      lookAhead: 0,
    });

    expect(result.offsetSamples).toBe(0);
    expect(result.durationSamples).toBe(44100);
    expect(result.discarded).toBe(false);
  });

  it('handles only outputLatency (no lookAhead)', async () => {
    const result = await recordTake({
      ...defaultInput,
      outputLatency: 0.02, // 20ms
      lookAhead: 0,
    });

    // floor(0.02 * 44100) = 882
    expect(result.offsetSamples).toBe(882);
    expect(result.durationSamples).toBe(44100 - 882);
  });

  it('handles only lookAhead (no outputLatency)', async () => {
    const result = await recordTake({
      ...defaultInput,
      outputLatency: 0,
      lookAhead: 0.1,
    });

    // floor(0.1 * 44100) = 4410
    expect(result.offsetSamples).toBe(4410);
    expect(result.durationSamples).toBe(44100 - 4410);
  });

  it('uses recordingStartTime for clip placement', async () => {
    const result = await recordTake({
      ...defaultInput,
      recordingStartTime: 2.5, // Start recording at 2.5s
    });

    // floor(2.5 * 44100) = 110250
    expect(result.startSample).toBe(110250);
  });

  // Punch-in (#579): the take lands where it was started, also over a clip
  // that ends later; the take does not move after the clip.
  it('a take started inside an existing clip lands where it was started', async () => {
    const existing: AudioClip = {
      id: 'existing',
      start: 0,
      duration: 2, // ends later than the start of the take
      offset: 0,
      sourceDuration: 2,
      gain: 1,
    };
    const result = await recordTake({
      ...defaultInput,
      recordingStartTime: 1.0,
      clips: [existing],
    });

    expect(result.startSample).toBe(44100);
  });

  it('handles 48kHz sample rate', async () => {
    const result = await recordTake({
      ...defaultInput,
      sampleRate: 48000,
      bufferLength: 48000,
    });

    // floor(0.11 * 48000) = 5280
    expect(result.offsetSamples).toBe(5280);
    expect(result.durationSamples).toBe(48000 - 5280);
  });

  it('buffer exactly equal to latency offset is discarded', async () => {
    const result = await recordTake({
      ...defaultInput,
      bufferLength: 4851, // exactly the latency offset
    });

    expect(result.discarded).toBe(true);
  });

  it('buffer one sample longer than latency offset is kept', async () => {
    const result = await recordTake({
      ...defaultInput,
      bufferLength: 4852, // one sample more than latency offset
    });

    expect(result.durationSamples).toBe(1);
    expect(result.discarded).toBe(false);
  });

  it('large outputLatency does not produce negative duration', async () => {
    const result = await recordTake({
      ...defaultInput,
      outputLatency: 1.0, // unrealistically large: 1s
      lookAhead: 0.1,
      bufferLength: 44100, // 1 second buffer
    });

    // totalLatency = 1.1s, offset = floor(1.1 * 44100) = 48510 > 44100
    expect(result.discarded).toBe(true);
  });
});
