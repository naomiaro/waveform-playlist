// #821: what the provider keeps in the workers. The orchestrator is the one owner
// of which audio they hold, and the provider tells it the clips there are, so
// one made again after a cleanup that keeps the component (an <Activity>
// hide and reveal, StrictMode) is given the audio again. Audio is registered
// once per AudioBuffer, only while a track that uses it draws a spectrogram,
// and released when no such clip is left.
//
// The provider on fake workers, and the four provider hooks it reads, faked.
import React, { Activity, StrictMode, useEffect } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type {
  ClipTrack,
  AudioClip,
  RenderMode,
  SpectrogramCanvasRegistration,
  SpectrogramConfig,
  ColorMapValue,
} from '@waveform-playlist/core';

const fake = vi.hoisted(() => ({
  arrangement: { updateTrack() {} },
  timeline: { tracks: [] as unknown[], isReady: true },
  values: [] as Array<{
    setTrackRenderMode: (trackId: string, mode: RenderMode) => void;
    setTrackSpectrogramConfig: (
      trackId: string,
      config: SpectrogramConfig,
      colorMap?: ColorMapValue
    ) => void;
    registerSpectrogramCanvas: (reg: SpectrogramCanvasRegistration) => void;
    unregisterSpectrogramCanvas: (canvasId: string) => void;
  }>,
  playback: { getScrollContainers: () => [] },
  view: { mono: false, sampleRate: 48000 },
  zoom: { samplesPerPixel: 100 },
}));

vi.mock('../../index', () => ({
  SpectrogramIntegrationContext: ({
    value,
    children,
  }: {
    value: (typeof fake.values)[number];
    children: React.ReactNode;
  }) => {
    fake.values.push(value);
    return children;
  },
  // One function, as the real hook returns.
  usePlaybackControls: () => fake.playback,
  useAudioSettings: () => fake.view,
  useTimelineAxis: () => evenTime(fake.zoom.samplesPerPixel, fake.view.sampleRate),
  useTimeline: () => fake.timeline,
  // The setters' writes are covered with a real arrangement in
  // choicesOnTheTrack.test.tsx; here the tracks are set by the test.
  // One object, as the real hook returns.
  useArrangement: () => fake.arrangement,
}));
// SpectrogramProvider reads the WebAudioProvider-only hooks from the
// `/web-audio` entry (#892): the same fake.
vi.mock('../../web-audio', async () => import('../../index'));

import { SpectrogramProvider } from '../SpectrogramProvider';
import { evenTime } from './helpers/evenTime';
import { installFakeWorkers } from './helpers/fakeWorkers';

const workers = installFakeWorkers();

const SAMPLE_RATE = 48000;

function makeBuffer(): AudioBuffer {
  const channel = new Float32Array(SAMPLE_RATE);
  return {
    numberOfChannels: 1,
    sampleRate: SAMPLE_RATE,
    getChannelData: () => channel,
  } as unknown as AudioBuffer;
}

function makeClip(id: string, audioBuffer: AudioBuffer): AudioClip {
  return {
    id,
    start: 0,
    offset: 0,
    duration: 1,
    audioBuffer,
  } as AudioClip;
}

function makeTrack(id: string, renderMode: RenderMode, clips: AudioClip[]): ClipTrack {
  return {
    id,
    name: id,
    kind: 'audio',
    renderMode,
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as unknown as ClipTrack;
}

function canvas(clipId: string): SpectrogramCanvasRegistration {
  return {
    canvasId: `${clipId}-ch0-chunk0`,
    canvas: {} as OffscreenCanvas,
    clipId,
    channelIndex: 0,
    chunkIndex: 0,
    widthPx: 480,
    heightPx: 80,
  };
}

function setTracks(tracks: ClipTrack[]) {
  fake.timeline = { tracks, isReady: true };
}

const latestValue = () => fake.values[fake.values.length - 1];

const settle = () => act(async () => {});

afterEach(() => {
  cleanup();
  fake.values = [];
});

describe('SpectrogramProvider keeps the pool it has with the audio it needs (#821)', () => {
  it('under StrictMode the pool in use holds the audio after the simulated remount', async () => {
    setTracks([makeTrack('t1', 'spectrogram', [makeClip('c1', makeBuffer())])]);
    render(
      <StrictMode>
        <SpectrogramProvider>
          <div />
        </SpectrogramProvider>
      </StrictMode>
    );
    await settle();

    expect(workers.all.length).toBeGreaterThan(workers.live().length);
    expect(workers.live()).toHaveLength(2);
    expect(workers.audio().length).toBe(1);
  });

  it('after an <Activity> hide and reveal the pool in use holds the audio', async () => {
    setTracks([makeTrack('t1', 'spectrogram', [makeClip('c1', makeBuffer())])]);
    const tree = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <SpectrogramProvider>
          <div />
        </SpectrogramProvider>
      </Activity>
    );
    const view = render(tree('visible'));
    await settle();
    view.rerender(tree('hidden'));
    await settle();
    expect(workers.live()).toEqual([]);

    view.rerender(tree('visible'));
    await settle();

    expect(workers.audio().length).toBe(1);
  });

  // As `SpectrogramChannel` does: its canvases belong to the worker once given, so an
  // effect that runs again brings new ones.
  function TwoViews({ shown }: { shown: () => void }) {
    useEffect(() => {
      const { registerSpectrogramCanvas, unregisterSpectrogramCanvas } = latestValue();
      const ids = ['c1-ch0-chunk0', 'c1~2-ch0-chunk0'];
      for (const canvasId of ids) {
        registerSpectrogramCanvas({
          ...canvas('c1'),
          canvasId,
          getScrollContainer: () => null,
          onDrawn: shown,
        });
      }
      return () => ids.forEach(unregisterSpectrogramCanvas);
    }, [shown]);
    return null;
  }

  it.each([
    ['an FFT', 'holdsFfts'],
    ['a draw', 'holdsDraws'],
  ] as const)(
    'hidden and shown again during %s, under StrictMode, each view is drawn once more',
    async (_what, holds) => {
      setTracks([makeTrack('t1', 'spectrogram', [makeClip('c1', makeBuffer())])]);
      const shown = vi.fn();
      const tree = (mode: 'visible' | 'hidden') => (
        <StrictMode>
          <Activity mode={mode}>
            <SpectrogramProvider>
              <TwoViews shown={shown} />
            </SpectrogramProvider>
          </Activity>
        </StrictMode>
      );
      workers[holds] = true;
      const view = render(tree('visible'));
      await settle();
      const asked = holds === 'holdsFfts' ? workers.heldFfts : workers.heldDraws;
      expect(asked.length).toBeGreaterThan(0);

      view.rerender(tree('hidden'));
      await settle();
      expect(workers.live()).toEqual([]);
      for (const request of [...asked]) request.answer();
      await settle();
      expect(shown).not.toHaveBeenCalled();

      workers.clear();
      workers[holds] = false;
      view.rerender(tree('visible'));
      await settle();
      expect(workers.live()).toHaveLength(2);
      expect(workers.draws.flatMap(({ canvasIds }) => canvasIds).sort()).toEqual([
        'c1-ch0-chunk0',
        'c1~2-ch0-chunk0',
      ]);
      expect(shown).toHaveBeenCalledTimes(2);
    }
  );

  it('removing the last track releases its audio', async () => {
    setTracks([makeTrack('t1', 'spectrogram', [makeClip('c1', makeBuffer())])]);
    const view = render(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    expect(workers.audio().length).toBe(1);

    setTracks([]);
    view.rerender(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();

    expect(workers.audio().length).toBe(0);
  });
});

describe('SpectrogramProvider sends audio only while a track draws a spectrogram (#821)', () => {
  it('a waveform track sends nothing and makes no pool', async () => {
    setTracks([makeTrack('t1', 'waveform', [makeClip('c1', makeBuffer())])]);
    render(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();

    expect(workers.all).toEqual([]);
  });

  it.each([
    ['before', 'after'],
    ['after', 'before'],
  ])(
    "a waveform track's clip on a buffer a spectrogram track also uses keeps that audio (spectrogram track %s)",
    async (spectrogramPosition) => {
      const buffer = makeBuffer();
      const spectrogramTrack = makeTrack('t2', 'spectrogram', [makeClip('c2', buffer)]);
      const waveformTrack = makeTrack('t1', 'waveform', [makeClip('c1', buffer)]);
      setTracks(
        spectrogramPosition === 'before'
          ? [spectrogramTrack, waveformTrack]
          : [waveformTrack, spectrogramTrack]
      );
      render(
        <SpectrogramProvider>
          <div />
        </SpectrogramProvider>
      );
      await settle();

      expect(workers.audio().length).toBe(1);
    }
  );
});

describe('SpectrogramProvider registers each AudioBuffer once (#821)', () => {
  it('two clips on one buffer (a split) share one registration and one audio key', async () => {
    const buffer = makeBuffer();
    setTracks([makeTrack('t1', 'spectrogram', [makeClip('c1', buffer), makeClip('c2', buffer)])]);
    render(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    expect(workers.audio().length).toBe(1);

    await act(async () => {
      latestValue().registerSpectrogramCanvas(canvas('c1'));
      latestValue().registerSpectrogramCanvas(canvas('c2'));
    });
    await settle();

    expect(workers.ffts).toHaveLength(2);
    expect(new Set(workers.ffts.map((fft) => fft.clipId))).toEqual(new Set(workers.audio()));
  });

  it('clips on different buffers get different registrations', async () => {
    setTracks([
      makeTrack('t1', 'spectrogram', [makeClip('c1', makeBuffer()), makeClip('c2', makeBuffer())]),
    ]);
    render(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();

    expect(workers.audio().length).toBe(2);
  });

  it('the audio stays while one clip on the buffer is left, and goes with the last', async () => {
    const buffer = makeBuffer();
    const c1 = makeClip('c1', buffer);
    const c2 = makeClip('c2', buffer);
    setTracks([makeTrack('t1', 'spectrogram', [c1, c2])]);
    const view = render(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();

    setTracks([makeTrack('t1', 'spectrogram', [c2])]);
    view.rerender(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    expect(workers.audio().length).toBe(1);

    setTracks([makeTrack('t1', 'spectrogram', [])]);
    view.rerender(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    expect(workers.audio().length).toBe(0);
  });

  it('the audio is not sent again when its only clip has another id, or is a new one', async () => {
    const buffer = makeBuffer();
    setTracks([makeTrack('t1', 'spectrogram', [makeClip('c1', buffer)])]);
    const view = render(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    const asked = () =>
      workers.all.flatMap(({ messages }) =>
        messages.map(({ type }) => type).filter((type) => type.endsWith('register-audio-data'))
      );
    const before = asked();
    expect(before).toContain('register-audio-data');

    setTracks([makeTrack('t2', 'spectrogram', [makeClip('c2', buffer)])]);
    view.rerender(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    expect(asked()).toEqual(before);
    expect(workers.audio().length).toBe(1);
  });

  it('a clip that loses its audio lets it go', async () => {
    const clip = makeClip('c1', makeBuffer());
    const other = makeClip('c2', makeBuffer());
    setTracks([makeTrack('t1', 'spectrogram', [clip, other])]);
    const view = render(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    expect(workers.audio().length).toBe(2);

    setTracks([makeTrack('t1', 'spectrogram', [{ ...clip, audioBuffer: undefined }, other])]);
    view.rerender(
      <SpectrogramProvider>
        <div />
      </SpectrogramProvider>
    );
    await settle();
    expect(workers.audio().length).toBe(1);
  });
});

describe('SpectrogramProvider compares config and colorMap by content (#821)', () => {
  function mountWith(config: SpectrogramConfig, colorMap: ColorMapValue) {
    setTracks([makeTrack('t1', 'spectrogram', [makeClip('c1', makeBuffer())])]);
    return render(
      <SpectrogramProvider config={config} colorMap={colorMap}>
        <div />
      </SpectrogramProvider>
    );
  }

  it('an inline config and colour map equal to the last ones keep the integration value', async () => {
    const view = mountWith({ fftSize: 2048 }, [
      [0, 0, 0],
      [255, 255, 255],
    ]);
    await settle();
    const before = latestValue();

    view.rerender(
      <SpectrogramProvider
        config={{ fftSize: 2048 }}
        colorMap={[
          [0, 0, 0],
          [255, 255, 255],
        ]}
      >
        <div />
      </SpectrogramProvider>
    );
    await settle();

    expect(latestValue()).toBe(before);
  });

  it('a config with other content gives a new integration value', async () => {
    const view = mountWith({ fftSize: 2048 }, 'viridis');
    await settle();
    const before = latestValue();

    view.rerender(
      <SpectrogramProvider config={{ fftSize: 4096 }} colorMap="viridis">
        <div />
      </SpectrogramProvider>
    );
    await settle();

    expect(latestValue()).not.toBe(before);
  });

  it('a colour map with other content gives a new integration value', async () => {
    const view = mountWith({ fftSize: 2048 }, 'viridis');
    await settle();
    const before = latestValue();

    view.rerender(
      <SpectrogramProvider config={{ fftSize: 2048 }} colorMap="magma">
        <div />
      </SpectrogramProvider>
    );
    await settle();

    expect(latestValue()).not.toBe(before);
  });
});
