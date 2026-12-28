import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import type { Mock } from 'vitest';

// #1118 (ruling on #1224): a playout adapter that throws on a take's mute or
// on its save. The take goes on, and is saved; the page hears of the error
// with one `daw-error` (`operation: 'adapter'`), not `daw-recording-error`.

vi.mock('@waveform-playlist/worklets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/worklets')>()),
  addRecordingWorkletModule: vi.fn(async (addModule: (url: string) => Promise<void>) => {
    await addModule('blob:mock-recording-processor');
  }),
}));

import type { Arrangement } from '@waveform-playlist/engine';
import type { DawEditorElement } from '../elements/daw-editor';
import { stubPeakPipeline } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-piano-roll');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  document.body.querySelectorAll('daw-editor').forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const RATE = 48000;

/** A worklet node that hands over one second of audio with its stop acknowledgement. */
interface MockWorkletNode {
  port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: Mock };
  disconnect: Mock;
}

function makeWorkletNode(): MockWorkletNode {
  const node: MockWorkletNode = {
    port: {
      onmessage: null,
      postMessage: vi.fn((msg: { command?: string }) => {
        if (msg?.command === 'stop' && node.port.onmessage) {
          node.port.onmessage({
            data: { channels: [new Float32Array(RATE)], channelCount: 1, done: true },
          });
        }
      }),
    },
    disconnect: vi.fn(),
  };
  return node;
}

function makeBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    length,
    numberOfChannels: channels,
    sampleRate,
    duration: length / sampleRate,
    getChannelData: (ch: number) => data[ch],
    copyToChannel: (source: Float32Array, ch: number) => data[ch].set(source),
  } as unknown as AudioBuffer;
}

function makeMockAdapter() {
  const ctx = {
    sampleRate: RATE,
    outputLatency: 0,
    baseLatency: 0,
    state: 'running' as AudioContextState,
    destination: {} as AudioDestinationNode,
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    createBuffer: vi.fn(makeBuffer),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    ppqn: 960,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setMusicalTime: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
    addWorkletModule: vi.fn().mockResolvedValue(undefined),
    createAudioWorkletNode: vi.fn(() => makeWorkletNode()),
    createMediaStreamSource: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
  };
}

function makeStream(): MediaStream {
  return {
    getAudioTracks: () => [
      {
        getSettings: () => ({ channelCount: 1 }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    ],
  } as unknown as MediaStream;
}

type Editor = HTMLElement & {
  adapter: unknown;
  _arrangement: Arrangement;
  isRecording: boolean;
  addTrack(config: { name: string }): Promise<string>;
  startRecording(stream: MediaStream, options: { trackId: string }): Promise<void>;
  stopRecording(): Promise<void>;
};

async function makeEditor() {
  const editor = document.createElement('daw-editor') as unknown as Editor;
  const adapter = makeMockAdapter();
  editor.adapter = adapter;
  stubPeakPipeline(editor as unknown as DawEditorElement);
  document.body.appendChild(editor);
  const trackId: string = await editor.addTrack({ name: 'A' });
  const events: Array<[string, unknown]> = [];
  for (const type of ['daw-error', 'daw-recording-error', 'daw-recording-clip-add']) {
    editor.addEventListener(type, (e: Event) => {
      const detail = (e as CustomEvent).detail;
      events.push([type, type === 'daw-error' ? detail : (detail?.error ?? detail?.trackId)]);
    });
  }
  return { editor, trackId, events, mute: adapter.setTrackMute };
}

const clipsOf = (editor: Editor, trackId: string) =>
  editor._arrangement.getTracks().find((t) => t.id === trackId)?.clips ?? [];

describe("<daw-editor>: a take's mute past a playout adapter that throws (#1118)", () => {
  it('(control) with no throw the take is saved and nothing is reported', async () => {
    const { editor, trackId, events } = await makeEditor();
    await editor.startRecording(makeStream(), { trackId });
    await editor.stopRecording();
    await vi.waitFor(() => expect(clipsOf(editor, trackId)).toHaveLength(1));
    expect(events).toEqual([['daw-recording-clip-add', trackId]]);
  });

  it('at the start: the take goes on, one daw-error, and it is saved at its stop', async () => {
    const { editor, trackId, events, mute } = await makeEditor();
    const down = new Error('mute down');
    mute.mockImplementationOnce(() => {
      throw down;
    });

    await editor.startRecording(makeStream(), { trackId });

    expect(editor.isRecording).toBe(true);
    expect([...editor._arrangement.recordingTrackIds]).toEqual([trackId]);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);

    await editor.stopRecording();
    await vi.waitFor(() => expect(clipsOf(editor, trackId)).toHaveLength(1));
    expect(events.map(([type]) => type)).toEqual(['daw-error', 'daw-recording-clip-add']);
  });

  it('at the stop, with audio captured: the take is saved, one daw-error, the mute is cleared', async () => {
    const { editor, trackId, events, mute } = await makeEditor();
    await editor.startRecording(makeStream(), { trackId });
    const down = new Error('mute down');
    mute.mockImplementationOnce(() => {
      throw down;
    });

    await editor.stopRecording();
    await vi.waitFor(() => expect(clipsOf(editor, trackId)).toHaveLength(1));

    expect(editor.isRecording).toBe(false);
    expect([...editor._arrangement.recordingTrackIds]).toEqual([]);
    expect(events).toEqual([
      ['daw-recording-clip-add', trackId],
      ['daw-error', { operation: 'adapter', error: down }],
    ]);
  });
});
