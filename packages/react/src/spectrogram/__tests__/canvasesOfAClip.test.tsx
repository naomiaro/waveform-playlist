// What becomes of the canvases of a clip: of one whose draw failed, one on a track that
// is drawn as a waveform, and of those that mount for a new zoom. The provider on fake
// workers, and the provider hooks, faked.
import React, { useEffect } from 'react';
import { expect, it, vi, afterEach, beforeEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type { ClipTrack, SpectrogramCanvasRegistration } from '@waveform-playlist/core';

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

import { SpectrogramProvider } from '../SpectrogramProvider';
import { evenTime } from './helpers/evenTime';
import { installFakeWorkers } from './helpers/fakeWorkers';

const workers = installFakeWorkers();
beforeEach(() => void (workers.holdsFfts = true));

const RATE = 48000;
const makeBuffer = () =>
  ({
    numberOfChannels: 1,
    sampleRate: RATE,
    getChannelData: () => new Float32Array(RATE * 4),
  }) as unknown as AudioBuffer;

/** The track `t-<id>` with the clip `<id>`, whose FFTs go to the workers one by one. */
const makeTrack = (id: string, audioBuffer = makeBuffer(), changes: Partial<ClipTrack> = {}) =>
  ({
    id: `t-${id}`,
    name: id,
    kind: 'audio',
    renderMode: 'spectrogram',
    spectrogramConfig: { hopSize: 8 },
    clips: [{ id, start: 0, duration: 3, offset: 0, sourceDuration: 4, audioBuffer }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    ...changes,
  }) as unknown as ClipTrack;

const canvas = (clipId: string, chunkIndex = 0): SpectrogramCanvasRegistration => ({
  canvasId: `${clipId}-ch0-chunk${chunkIndex}`,
  canvas: {} as OffscreenCanvas,
  clipId,
  channelIndex: 0,
  chunkIndex,
  widthPx: 1000,
  heightPx: 80,
});

/** Canvases that mount, and others that go, in the commit that renders it. */
const Canvases: React.FC<{ mount: SpectrogramCanvasRegistration[]; drop?: string[] }> = ({
  mount,
  drop = [],
}) => {
  useEffect(() => {
    for (const id of drop) fake.integration!.unregisterSpectrogramCanvas(id);
    for (const reg of mount) fake.integration!.registerSpectrogramCanvas(reg);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as a mounting view
  return null;
};

const ui = (children: React.ReactNode = null) => (
  <SpectrogramProvider>{children}</SpectrogramProvider>
);

/** Answers every FFT until two rounds in a row have none: one can be a wait for an idle page. */
async function settle() {
  for (let quiet = 0; quiet < 2; ) {
    quiet = workers.heldFfts.length === 0 ? quiet + 1 : 0;
    await act(async () => {
      [...workers.heldFfts].forEach((fft) => fft.answer());
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
const drawn = () => workers.draws.flatMap(({ canvasIds }) => canvasIds);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  fake.zoom = { samplesPerPixel: 100 };
});

it('a clip whose draw failed is drawn from the new audio it gets, and not before', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const [a, b] = [makeTrack('a'), makeTrack('b')];
  fake.timeline = { tracks: [a, b], isReady: true };
  const view = render(ui(<Canvases mount={[canvas('a'), canvas('b')]} />));
  await act(async () => {});
  await act(async () => workers.heldFfts[0].fail('boom'));
  await settle();
  expect(drawn()).toEqual(['b-ch0-chunk0']);

  // The same audio on a track that is another object, as each mixer move gives.
  fake.timeline = { tracks: [{ ...a, volume: 0.5 }, b], isReady: true };
  view.rerender(ui());
  await settle();
  expect(workers.ffts).toHaveLength(2);

  fake.timeline = { tracks: [makeTrack('a'), b], isReady: true };
  view.rerender(ui());
  await settle();
  expect(drawn()).toEqual(['b-ch0-chunk0', 'a-ch0-chunk0']);
  expect(warn).toHaveBeenCalledTimes(1);
});

it('a canvas on a track drawn as a waveform is not drawn, as when its mode has just changed', async () => {
  fake.timeline = {
    tracks: [makeTrack('a', makeBuffer(), { renderMode: 'waveform' }), makeTrack('b')],
    isReady: true,
  };
  render(ui(<Canvases mount={[canvas('a'), canvas('b')]} />));
  await settle();
  expect(drawn()).toEqual(['b-ch0-chunk0']);
});

it('canvases that mount for a new zoom are drawn at that alone, also while others are drawn', async () => {
  fake.timeline = { tracks: [makeTrack('a'), makeTrack('b')], isReady: true };
  const view = render(ui(<Canvases key="1" mount={[canvas('a'), canvas('b', 1)]} />));
  await act(async () => {});
  await act(async () => workers.heldFfts[0].answer()); // a; then the FFT of b is under way
  workers.clear();
  fake.zoom = { samplesPerPixel: 200 };
  view.rerender(
    ui(<Canvases key="2" drop={['a-ch0-chunk0', 'b-ch0-chunk1']} mount={[canvas('a')]} />)
  );
  await settle();
  expect(workers.draws.map((d) => [d.canvasIds, d.samplesPerPixel])).toEqual([
    [['a-ch0-chunk0'], 200],
  ]);
});
