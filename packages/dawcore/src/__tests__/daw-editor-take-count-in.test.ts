// A take whose playback begins after its capture: the count-in is heard and
// recorded, stays in the clip's audio before the offset, and is not drawn.
// The React editor does the same (latencyCompensation.test.ts in recording,
// recordingPreviewLatency.test.tsx in browser).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@waveform-playlist/worklets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/worklets')>()),
  addRecordingWorkletModule: vi.fn(async (addModule: (url: string) => Promise<void>) => {
    await addModule('blob:mock-recording-processor');
  }),
}));

import type { AudioClip } from '@waveform-playlist/core';
import { makeFakeAdapter, mountEditor, stubPeakPipeline } from './helpers/editor-harness';
import type { DawRecordingErrorDetail } from '../events';

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const RATE = 48000;
const STREAM = {
  getAudioTracks: () => [
    {
      getSettings: () => ({ channelCount: 1 }),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  ],
} as unknown as MediaStream;

/** The editor, an adapter with an output latency of 0.02 s, and a capture on its context. */
async function setup() {
  const { adapter } = makeFakeAdapter();
  const context = Object.assign(adapter.audioContext, {
    currentTime: 0,
    outputLatency: 0.02,
    createBuffer: (numberOfChannels: number, length: number, sampleRate: number) => ({
      ...{ numberOfChannels, length, sampleRate, duration: length / sampleRate },
      copyToChannel: () => {},
      getChannelData: () => new Float32Array(length),
    }),
  }) as { currentTime: number };
  let send: (data: unknown) => void = () => {};
  Object.assign(adapter, {
    setRecording: vi.fn(),
    addWorkletModule: vi.fn(async () => {}),
    createMediaStreamSource: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createAudioWorkletNode: vi.fn(() => {
      const port = {
        onmessage: null as ((e: { data: unknown }) => void) | null,
        postMessage: ({ command }: { command: string }) => {
          if (command === 'stop') port.onmessage?.({ data: { channels: [], done: true } });
        },
      };
      send = (data) => port.onmessage?.({ data });
      return { port, disconnect: vi.fn() };
    }),
  });
  const editor = await mountEditor({ adapter });
  stubPeakPipeline(editor);
  const trackId = await editor.addTrack({ name: 'Take' });
  await editor.ready();
  let captured = 0;
  return {
    editor,
    adapter: adapter as unknown as Record<'play' | 'setRecording', ReturnType<typeof vi.fn>>,
    record: () => editor.startRecording(STREAM, { trackId, overdub: true }),
    /** The microphone has given `until` seconds since 10 s on the context's clock;
     *  the playback is at `position`. */
    capture: async (until: number, position: number) => {
      context.currentTime = 10 + until;
      (adapter.seek as (time: number) => void)(position);
      const samples = Math.round((until - captured) * RATE);
      captured = until;
      send({ channels: [new Float32Array(samples).fill(0.5)], startTime: 10 });
      await editor.updateComplete;
    },
    preview: () => editor.shadowRoot!.querySelector<HTMLElement>('.recording-preview'),
    clips: () => editor.arrangement.getTracks().find((t) => t.id === trackId)!.clips as AudioClip[],
  };
}

/** Counted in for 2 s at 3 s on the timeline, then played for `played` s. */
async function countedIn(played: number) {
  const s = await setup();
  s.editor.seekTo(3);
  await s.record();
  await s.capture(1, 3);
  await s.capture(1.9, 3);
  expect(s.preview()).toBeNull();
  await s.capture(2 + played, 3 + played);
  return s;
}

describe('a take with a count-in', () => {
  it('tells the adapter that a take runs, before its play, and when it has ended', async () => {
    const s = await countedIn(1);
    const { setRecording, play } = s.adapter;
    expect(setRecording.mock.calls).toEqual([[true]]);
    expect(setRecording.mock.invocationCallOrder[0]).toBeLessThan(play.mock.invocationCallOrder[0]);
    await s.editor.stopRecording();
    expect(setRecording.mock.calls).toEqual([[true], [false]]);
  });

  it('draws nothing until the bar, then what the clip has', async () => {
    const s = await countedIn(1);
    const pixels = Math.floor((0.98 * RATE) / s.editor.samplesPerPixel);
    expect(parseFloat(s.preview()!.style.width)).toBe(pixels);
    const left = s.preview()!.style.left;
    await s.editor.stopRecording();
    await s.editor.updateComplete;
    const clip = s.editor.shadowRoot!.querySelector<HTMLElement>('.clip-container')!;
    expect(clip.style.left).toBe(left);
    expect(Math.abs(parseFloat(clip.style.width) - pixels)).toBeLessThanOrEqual(1);
  });

  it('keeps the count-in in the audio, before the offset of the clip', async () => {
    const s = await countedIn(1);
    await s.editor.stopRecording();
    expect(s.clips()).toHaveLength(1);
    const [clip] = s.clips();
    expect(clip).toMatchObject({ start: 3, sourceDuration: 3 });
    expect(clip.audioBuffer!.length).toBe(3 * RATE);
    expect(clip.offset).toBeCloseTo(2.02, 9);
    expect(clip.duration).toBeCloseTo(0.98, 9);
  });

  it('its left edge brings the count-in back; Undo and Redo of the take', async () => {
    const s = await countedIn(1);
    await s.editor.stopRecording();
    const [{ id, offset }] = s.clips();
    s.editor.undo();
    expect(s.clips()).toEqual([]);
    s.editor.redo();
    expect(s.clips()[0]).toMatchObject({ id, offset, start: 3 });
    s.editor.arrangement.trimClip(id, 'left', -2);
    expect(s.clips()[0].start).toBeCloseTo(1, 6);
    expect(s.clips()[0].offset).toBeCloseTo(0.02, 6);
  });

  it('a stop before the bar saves nothing, and says so', async () => {
    const s = await setup();
    const errors: string[] = [];
    s.editor.addEventListener('daw-recording-error', (e) =>
      errors.push(String((e as CustomEvent<DawRecordingErrorDetail>).detail.error))
    );
    await s.record();
    await s.capture(1, 0);
    s.editor.stop();
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.clips()).toEqual([]);
    expect(errors).toEqual(['Error: Recording was too short to save. Try recording for longer.']);
  });
});
