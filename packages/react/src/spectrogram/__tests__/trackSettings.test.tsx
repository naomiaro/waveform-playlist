// A track's own spectrogramConfig counts for the fields it gives, and the
// provider's for the rest, as in <daw-editor> (core's trackSpectrogramConfig).
// The same fakes as sampleRateChange.test.tsx.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type {
  ClipTrack,
  AudioClip,
  ColorMapValue,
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
  scrollContainers: [] as HTMLElement[],
  view: { mono: false, sampleRate: 48000 },
  zoom: { samplesPerPixel: 100 },
  ratio: 1.25,
}));

vi.mock('../../index', () => ({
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
vi.mock('../../web-audio', async () => import('../../index'));

vi.mock('../../ui/index', () => ({
  // The ratio of the DevicePixelRatioProvider above (each app provider mounts one).
  useDevicePixelRatio: () => fake.ratio,
  useBeatsAndBars: () => ({ musicalTime: { tempos: [{ beat: 0, bpm: 120 }], meters: [] } }),
}));

import { getColorMap, SpectrogramOrchestrator } from '@dawcore/spectrogram';
import { SpectrogramProvider } from '../SpectrogramProvider';
import { evenTime } from './helpers/evenTime';
import { installFakeWorkers } from './helpers/fakeWorkers';

const workers = installFakeWorkers();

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

afterEach(() => {
  cleanup();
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
    workers.clear();
    await register(registration());
    expect(workers.ffts.map((call) => call.config)).toEqual([drawn]);
  });

  it("draws a track with a config of its own again when the provider's changes", async () => {
    const track = { ...makeTrack({}), spectrogramConfig: { minFrequency: 80 } };
    const view = await mount(track, shared);
    await register(registration());
    workers.clear();
    view.rerender(
      <SpectrogramProvider config={{ gainDb: 1 }}>
        <div />
      </SpectrogramProvider>
    );
    await act(async () => {});
    expect(workers.ffts.map((call) => call.config)).toEqual([{ gainDb: 1, minFrequency: 80 }]);
  });

  it("draws in the provider's colour map, and again when that changes", async () => {
    const luts = () =>
      workers.all.flatMap(({ messages }) =>
        messages
          .filter(({ type }) => type === 'render-chunks')
          .map((message) => (message as unknown as { colorLUT: Uint8Array }).colorLUT)
      );
    fake.timeline = { tracks: [makeTrack({})], isReady: true };
    const ui = (colorMap?: ColorMapValue) => (
      <SpectrogramProvider colorMap={colorMap}>
        <div />
      </SpectrogramProvider>
    );
    const view = render(ui('magma'));
    await act(async () => {});
    await register(registration());
    view.rerender(ui('grayscale'));
    await act(async () => {});
    view.rerender(ui());
    await act(async () => {});
    expect(luts()).toEqual(
      (['magma', 'grayscale', 'viridis'] as const).map((map) => getColorMap(map))
    );
  });

  it('lets go of the settings of a track that is gone', async () => {
    const settings = vi.spyOn(SpectrogramOrchestrator.prototype, 'setTrackSettings');
    const view = await mount({ ...makeTrack({}), spectrogramConfig: { fftSize: 512 } });
    fake.timeline = { tracks: [{ ...makeTrack({}), id: 't2' }], isReady: true };
    view.rerender(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await act(async () => {});
    expect(settings).toHaveBeenCalledWith('t1', null);
    expect(settings).not.toHaveBeenCalledWith('t2', null);
    settings.mockRestore();
  });
});
