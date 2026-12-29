// #998: the provider draws at the device pixel ratio the view's canvases are
// sized for, the one `useDevicePixelRatio()` gives under the app provider's
// DevicePixelRatioProvider, and draws every registered canvas again when it
// changes (a browser zoom, a window moved to another screen): the view resizes
// its canvases, and the worker sizes the transferred bitmaps from this ratio.
//
// The provider with a fake worker pool, the browser hooks it reads and the
// ratio, faked (the same fakes as registeredRange.test.tsx).
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type { ClipTrack, AudioClip, SpectrogramCanvasRegistration } from '@waveform-playlist/core';

const fake = vi.hoisted(() => ({
  arrangement: { updateTrack() {} },
  timeline: { tracks: [] as unknown[], isReady: true },
  integration: null as null | {
    registerSpectrogramCanvas: (reg: SpectrogramCanvasRegistration) => void;
    unregisterSpectrogramCanvas: (canvasId: string) => void;
  },
  computeFFT: [] as Array<{ offsetSamples: number; durationSamples: number }>,
  renderChunks: [] as Array<{ canvasIds: string[]; devicePixelRatio: number }>,
  ratio: 1.25,
  registerCanvas: [] as string[],
  scrollContainers: [] as HTMLElement[],
  view: { mono: false, sampleRate: 48000 },
  zoom: { samplesPerPixel: 100 },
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
        async computeFFT(params: { offsetSamples: number; durationSamples: number }) {
          fake.computeFFT.push({
            offsetSamples: params.offsetSamples,
            durationSamples: params.durationSamples,
          });
          return { cacheKey: `key-${fake.computeFFT.length}` };
        },
        async renderChunks(params: { canvasIds: string[]; devicePixelRatio: number }) {
          fake.renderChunks.push({
            canvasIds: params.canvasIds,
            devicePixelRatio: params.devicePixelRatio,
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

async function mount(track: ClipTrack) {
  fake.timeline = { tracks: [track], isReady: true };
  const view = render(
    <SpectrogramProvider>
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

function rerender(view: ReturnType<typeof render>) {
  view.rerender(
    <SpectrogramProvider>
      <div />
    </SpectrogramProvider>
  );
}

afterEach(() => {
  cleanup();
  resetCalls();
  fake.ratio = 1.25;
  vi.unstubAllGlobals();
});

describe('SpectrogramProvider and the device pixel ratio (#998)', () => {
  it("draws at the provider's ratio, not at window.devicePixelRatio", async () => {
    vi.stubGlobal('devicePixelRatio', 3);
    await mount(makeTrack({}));
    resetCalls();

    await register(registration());

    expect(fake.renderChunks).toEqual([{ canvasIds: ['c1-ch0-chunk0'], devicePixelRatio: 1.25 }]);
  });

  it('draws every registered canvas again at a new ratio, without a new FFT', async () => {
    const view = await mount(makeTrack({}));
    await register(registration());
    resetCalls();

    fake.ratio = 2;
    rerender(view);
    await act(async () => {});

    expect(fake.renderChunks).toEqual([{ canvasIds: ['c1-ch0-chunk0'], devicePixelRatio: 2 }]);
    // The audio and the config did not change: the worker's FFT is a cache hit,
    // so what is computed again is at most the request for it.
    expect(fake.registerCanvas).toEqual([]);
  });

  it('a render after a ratio change has been drawn draws nothing again', async () => {
    const view = await mount(makeTrack({}));
    await register(registration());
    fake.ratio = 2;
    rerender(view);
    await act(async () => {});
    resetCalls();

    rerender(view);
    await act(async () => {});

    expect(fake.renderChunks).toEqual([]);
  });

  it('a render with the same ratio draws nothing again', async () => {
    const view = await mount(makeTrack({}));
    await register(registration());
    resetCalls();

    rerender(view);
    await act(async () => {});

    expect(fake.renderChunks).toEqual([]);
  });
});
