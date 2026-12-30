// #1263: the provider draws at the viewSampleRate from useAudioSettings() and
// draws every registered canvas again when it changes (a late-arriving real
// AudioContext rate from useEngineLifetime): the pixel-to-sample mapping
// rescales, so registered canvases are drawn again.
// The provider with a fake worker pool, the browser hooks it reads and the
// sample rate, faked (the same fakes as registeredRange.test.tsx / devicePixelRatio.test.tsx).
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
  computeFFT: [] as Array<{
    offsetSamples: number;
    durationSamples: number;
    sampleRange?: { start: number; end: number };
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
          sampleRange?: { start: number; end: number };
        }) {
          fake.computeFFT.push({
            offsetSamples: params.offsetSamples,
            durationSamples: params.durationSamples,
            sampleRange: params.sampleRange,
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
  fake.zoom = { samplesPerPixel: 100 };
  fake.view = { mono: false, sampleRate: 48000 };
  vi.unstubAllGlobals();
});

describe('SpectrogramProvider and the view sample rate (#1263)', () => {
  it("draws at the provider's viewSampleRate, passes it to the worker as contextSampleRate", async () => {
    fake.view = { mono: false, sampleRate: 44100 };
    await mount(makeTrack({}));
    resetCalls();

    await register(registration());

    expect(fake.renderChunks).toEqual([
      { canvasIds: ['c1-ch0-chunk0'], devicePixelRatio: 1.25, contextSampleRate: 44100 },
    ]);
  });

  it("computes the part of the buffer the canvas shows, in the buffer's samples", async () => {
    // 1000 px at 480 samples of a 48 kHz view are 441000 samples at 44.1 kHz.
    fake.zoom = { samplesPerPixel: 480 };
    const rate = 44100;
    const audioBuffer = {
      numberOfChannels: 1,
      sampleRate: rate,
      getChannelData: () => new Float32Array(1),
    } as unknown as AudioBuffer;
    await mount(makeTrack({ audioBuffer, offset: 0, duration: 60, sourceDuration: 60 }));
    resetCalls();

    await register(registration({ canvasId: 'c1-ch0-chunk1', chunkIndex: 1, widthPx: 1000 }));

    expect(fake.computeFFT.map((call) => call.sampleRange)).toEqual([
      { start: 441000 - 2048, end: 882000 + 2048 },
    ]);
  });

  it('draws every registered canvas again at a new sample rate, without re-registering a canvas', async () => {
    const view = await mount(makeTrack({}));
    await register(registration());
    resetCalls();

    fake.view = { mono: false, sampleRate: 44100 };
    rerender(view);
    await act(async () => {});

    expect(fake.renderChunks).toEqual([
      { canvasIds: ['c1-ch0-chunk0'], devicePixelRatio: 1.25, contextSampleRate: 44100 },
    ]);
    // The audio and the config did not change, and the canvas stays
    // registered: only the render is requested again, at the new rate.
    expect(fake.registerCanvas).toEqual([]);
  });

  it('a render after a sample rate change has been drawn draws nothing again', async () => {
    const view = await mount(makeTrack({}));
    await register(registration());
    fake.view = { mono: false, sampleRate: 44100 };
    rerender(view);
    await act(async () => {});
    resetCalls();

    rerender(view);
    await act(async () => {});

    expect(fake.renderChunks).toEqual([]);
  });

  it('a render with the same sample rate draws nothing again', async () => {
    const view = await mount(makeTrack({}));
    await register(registration());
    resetCalls();

    rerender(view);
    await act(async () => {});

    expect(fake.renderChunks).toEqual([]);
  });

  it('a sample rate change and a ratio change together draw once at both new values', async () => {
    const view = await mount(makeTrack({}));
    await register(registration());
    resetCalls();

    fake.view = { mono: false, sampleRate: 44100 };
    fake.ratio = 2;
    rerender(view);
    await act(async () => {});

    expect(fake.renderChunks).toEqual([
      { canvasIds: ['c1-ch0-chunk0'], devicePixelRatio: 2, contextSampleRate: 44100 },
    ]);
  });
});
