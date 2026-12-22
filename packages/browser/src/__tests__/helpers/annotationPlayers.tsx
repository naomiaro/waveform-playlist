// The two providers with fake players that play annotations at a time the test sets:
// shared by the tests of a play of an annotation. The test file needs the jsdom
// environment.
import '../jsdom-polyfills'; // must be first — sets globals the import graph needs
import { expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore, ClipTrack } from '@waveform-playlist/core';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { recordingAdapter, TestProvider } from './arrangementProvider';
import type { RecordingAdapter } from './arrangementProvider';
import { MediaElementProvider } from '../../MediaElementProvider';
import {
  useActiveAnnotation,
  useEditorControls,
  useIsPlaying,
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
} from '../../contexts/providerContexts';

export const SECONDS = 20;
export const LIST: AnnotationData[] = [
  { id: 'a', start: 2, end: 6, lines: ['a'] },
  { id: 'b', start: 10, end: 12, lines: ['b'] },
];

export let probe: {
  canPlay: boolean;
  phase: ReturnType<typeof usePlaybackPhaseContext>['phase'];
  playingAnnotationId: string | null;
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
};
const Probe: React.FC = () => {
  probe = {
    canPlay: useIsPlaying().canPlay,
    phase: usePlaybackPhaseContext().phase,
    playingAnnotationId: useActiveAnnotation().playingAnnotationId,
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
  };
  return null;
};
export let loop: ReturnType<typeof useEditorControls>;
const LoopProbe: React.FC = () => {
  loop = useEditorControls();
  return null;
};

export interface Player {
  store: AnnotationStore;
  setTime(seconds: number): void;
}
export interface WebAudioPlayer extends Player {
  adapter: RecordingAdapter;
  onPlayRefused: ReturnType<typeof vi.fn>;
}

export const plays = (adapter: RecordingAdapter) =>
  adapter.calls.filter((call) => call.method === 'play').map((call) => call.args);

export function mountWebAudio(
  prepare: (adapter: RecordingAdapter) => void = () => {}
): WebAudioPlayer {
  const adapter = recordingAdapter();
  prepare(adapter);
  const store = createAnnotationStore(LIST);
  const onPlayRefused = vi.fn();
  const track = {
    kind: 'audio',
    id: 't',
    name: 't',
    clips: [{ id: 'c', start: 0, duration: SECONDS, offset: 0 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as unknown as ClipTrack;
  render(
    <TestProvider
      tracks={[track]}
      sampleRate={48000}
      createAdapter={() => adapter}
      annotationStore={store}
      onPlayRefused={onPlayRefused}
    >
      <Probe />
      <LoopProbe />
    </TestProvider>
  );
  return { adapter, store, onPlayRefused, setTime: adapter.setTime };
}

const PEAKS_PER_SECOND = 10;
const WAVEFORM_DATA = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: 48000,
  samples_per_pixel: 48000 / PEAKS_PER_SECOND,
  bits: 8,
  length: SECONDS * PEAKS_PER_SECOND,
  data: new Array(SECONDS * PEAKS_PER_SECOND * 2).fill(0),
});

export function mountMediaElement(): Player {
  let time = 0;
  const store = createAnnotationStore(LIST);
  const playout = {
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on(event: string, listener: () => void) {
      if (event === 'loadedmetadata') queueMicrotask(listener);
    },
    off() {},
    play(_when?: number, offset?: number) {
      time = offset ?? 0;
    },
    pause() {},
    stop() {},
    seekTo(seconds: number) {
      time = seconds;
    },
    setPlaybackRate() {},
    getCurrentTime: () => time,
    dispose() {},
  };
  render(
    <MediaElementProvider
      track={{ source: 'test.mp3', waveformData: WAVEFORM_DATA, name: 'Test' }}
      createPlayout={() => playout as unknown as MediaElementPlayout}
      annotationStore={store}
    >
      <Probe />
    </MediaElementProvider>
  );
  return {
    store,
    setTime: (seconds) => {
      time = seconds;
    },
  };
}

export let frames: Map<number, FrameRequestCallback>;

/** Manual animation frames for the tests of the file: only `runFrame` moves time on. */
export function installManualFrames(): void {
  beforeEach(() => {
    frames = new Map();
    let nextId = 1;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(nextId, callback);
      return nextId++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

export async function runFrame() {
  const pending = [...frames.values()];
  frames.clear();
  await act(async () => pending.forEach((callback) => callback(0)));
}

export const ready = async () => {
  await waitFor(() => expect(probe.canPlay).toBe(true));
  await act(async () => {});
};

export async function playA(player: Player, at = 4) {
  await act(async () => probe.controls.playAnnotation(player.store.getAnnotations()[0]));
  player.setTime(at);
  await runFrame();
  expect(probe.phase).toBe('playing');
}
