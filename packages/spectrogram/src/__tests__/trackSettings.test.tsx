// A track's own spectrogramConfig counts for the fields it gives, and the
// provider's for the rest, as in <daw-editor> (core's trackSpectrogramConfig).
// The same fakes as sampleRateChange.test.tsx.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type {
  ClipTrack,
  AudioClip,
  SpectrogramCanvasRegistration,
  SpectrogramConfig,
} from '@waveform-playlist/core';

const fake = vi.hoisted(() => ({
  arrangement: { updateTrack() {} },
  timeline: { tracks: [] as unknown[], isReady: true },
  integration: null as null | {
    registerSpectrogramCanvas: (reg: SpectrogramCanvasRegistration) => void;
    unregisterSpectrogramCanvas: (canvasId: string) => void;
  },
  computeFFT: [] as Array<{
    offsetSamples: number;
    durationSamples: number;
    mono: boolean;
    config: SpectrogramConfig;
  }>,
  renderChunks: [] as Array<{
    canvasIds: string[];
    devicePixelRatio: number;
    contextSampleRate: number;
  }>,
  registerCanvas: [] as string[],
  scrollContainers: [] as HTMLElement[],
  view: { mono: false, sampleRate: 48000 },
  zoom: { samplesPerPixel: 100 },
  ratio: 1.25,
}));

vi.mock('@dawcore/spectrogram', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dawcore/spectrogram')>();
  return {
    ...actual,
    createSpectrogramWorkerPool: () => {
      const audio = new Set<string>();
      return {
        registerAudioData(key: string) {
          audio.add(key);
        },
        unregisterAudioData(key: string) {
          audio.delete(key);
        },
        registeredAudioClipIds: () => [...audio],
        abortGeneration() {},
        registerCanvas(canvasId: string) {
          fake.registerCanvas.push(canvasId);
        },
        unregisterCanvas() {},
        async computeFFT(params: {
          offsetSamples: number;
          durationSamples: number;
          mono: boolean;
          config: SpectrogramConfig;
        }) {
          fake.computeFFT.push({
            offsetSamples: params.offsetSamples,
            durationSamples: params.durationSamples,
            mono: params.mono,
            config: params.config,
          });
          return { cacheKey: `key-${fake.computeFFT.length}` };
        },
        async renderChunks(params: {
          canvasIds: string[];
          devicePixelRatio: number;
          contextSampleRate: number;
        }) {
          fake.renderChunks.push({
            canvasIds: params.canvasIds,
            devicePixelRatio: params.devicePixelRatio,
            contextSampleRate: params.contextSampleRate,
          });
        },
        terminate() {},
      };
    },
  };
});

vi.mock('@waveform-playlist/browser', () => ({
  SpectrogramIntegrationContext: ({
    value,
    children,
  }: {
    value: typeof fake.integration;
    children: React.ReactNode;
  }) => {
    fake.integration = value;
    return children;
  },
  usePlaybackControls: () => ({ getScrollContainers: () => fake.scrollContainers }),
  useAudioSettings: () => fake.view,
  useTimelineAxis: () => evenTime(fake.zoom.samplesPerPixel, fake.view.sampleRate),
  useTimeline: () => fake.timeline,
  // One object, as the real hook returns.
  useArrangement: () => fake.arrangement,
}));
// SpectrogramProvider reads the WebAudioProvider-only hooks from the
// `/web-audio` entry (#892): the same fake.
vi.mock('@waveform-playlist/browser/web-audio', async () => import('@waveform-playlist/browser'));

vi.mock('@waveform-playlist/ui-components', () => ({
  // The ratio of the DevicePixelRatioProvider above (each app provider mounts one).
  useDevicePixelRatio: () => fake.ratio,
  useBeatsAndBars: () => ({ musicalTime: { tempos: [{ beat: 0, bpm: 120 }], meters: [] } }),
}));

import { SpectrogramProvider } from '../SpectrogramProvider';
import { evenTime } from './helpers/evenTime';

const SAMPLE_RATE = 48000;

function makeTrack(clip: Partial<AudioClip>): ClipTrack {
  const audioBuffer = {
    numberOfChannels: 1,
    sampleRate: SAMPLE_RATE,
    getChannelData: () => new Float32Array(SAMPLE_RATE * 4),
  } as unknown as AudioBuffer;
  return {
    id: 't1',
    name: 't1',
    kind: 'audio',
    renderMode: 'spectrogram',
    clips: [
      {
        id: 'c1',
        start: 0,
        duration: 1,
        offset: 1,
        sourceDuration: 4,
        audioBuffer,
        ...clip,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as ClipTrack;
}

function registration(extra: Partial<SpectrogramCanvasRegistration> = {}) {
  return {
    canvasId: 'c1-ch0-chunk0',
    canvas: {} as OffscreenCanvas,
    clipId: 'c1',
    channelIndex: 0,
    chunkIndex: 0,
    widthPx: 480,
    heightPx: 80,
    ...extra,
  };
}

async function mount(track: ClipTrack, config?: SpectrogramConfig) {
  fake.timeline = { tracks: [track], isReady: true };
  const view = render(
    <SpectrogramProvider config={config}>
      <div />
    </SpectrogramProvider>
  );
  await act(async () => {});
  return view;
}

/** Registers a canvas, lets the render effect run and the worker calls settle. */
async function register(reg: SpectrogramCanvasRegistration) {
  await act(async () => {
    fake.integration!.registerSpectrogramCanvas(reg);
  });
  await act(async () => {});
}

function resetCalls() {
  fake.computeFFT = [];
  fake.renderChunks = [];
  fake.registerCanvas = [];
}

afterEach(() => {
  cleanup();
  resetCalls();
  fake.ratio = 1.25;
  fake.zoom = { samplesPerPixel: 100 };
  fake.view = { mono: false, sampleRate: 48000 };
  vi.unstubAllGlobals();
});

describe("SpectrogramProvider and a track's own config", () => {
  const shared = { fftSize: 1024, hopSize: 256, gainDb: 7 } as const;

  it.each<[string, SpectrogramConfig | undefined, SpectrogramConfig]>([
    ['no config', undefined, shared],
    ['one field', { minFrequency: 80 }, { ...shared, minFrequency: 80 }],
    ['an FFT size without a hop size', { fftSize: 256 }, { fftSize: 256, gainDb: 7 }],
  ])('a track with %s', async (_name, spectrogramConfig, drawn) => {
    await mount({ ...makeTrack({}), spectrogramConfig }, shared);
    resetCalls();
    await register(registration());
    expect(fake.computeFFT.map((call) => call.config)).toEqual([drawn]);
  });

  it("draws a track with a config of its own again when the provider's changes", async () => {
    const track = { ...makeTrack({}), spectrogramConfig: { minFrequency: 80 } };
    const view = await mount(track, shared);
    await register(registration());
    resetCalls();
    view.rerender(
      <SpectrogramProvider config={{ gainDb: 1 }}>
        <div />
      </SpectrogramProvider>
    );
    await act(async () => {});
    expect(fake.computeFFT.map((call) => call.config)).toEqual([{ gainDb: 1, minFrequency: 80 }]);
  });
});
