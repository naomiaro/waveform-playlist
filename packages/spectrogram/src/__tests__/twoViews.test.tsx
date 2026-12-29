// #803: two views under one provider draw the same spectrogram clip. Each
// view's canvases register with the view's number (ids ending `@N`) and a
// getter for its scrolling element. The provider keeps a registry per view:
// each view is drawn at its own height, its on-screen chunks first, and a
// pass that is replaced leaves the views it did not finish to the next pass.
//
// The provider with a fake worker pool whose FFTs resolve when the test says
// so, and the browser hooks and the ratio, faked.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type { SpectrogramCanvasRegistration } from '@waveform-playlist/core';

const fake = vi.hoisted(() => ({
  arrangement: { updateTrack() {} },
  timeline: { tracks: [] as unknown[], isReady: true },
  integration: null as null | {
    registerSpectrogramCanvas: (reg: SpectrogramCanvasRegistration) => void;
    unregisterSpectrogramCanvas: (canvasId: string) => void;
  },
  pending: [] as Array<() => void>,
  renders: [] as Array<{
    canvasIds: string[];
    canvasHeight: number;
    devicePixelRatio: number;
    cacheKey: string;
  }>,
  ffts: [] as Array<{ cacheKey: string; offsetSamples: number; durationSamples: number }>,
  holdRenders: false,
  heldRenders: [] as Array<() => void>,
  registeredCanvasIds: [] as string[],
  ratio: 1,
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
      let n = 0;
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
          fake.registeredCanvasIds.push(canvasId);
        },
        unregisterCanvas() {},
        computeFFT(params: { offsetSamples: number; durationSamples: number }) {
          const cacheKey = `key-${++n}`;
          fake.ffts.push({ cacheKey, ...params });
          return new Promise((resolve) => fake.pending.push(() => resolve({ cacheKey })));
        },
        async renderChunks(params: {
          canvasIds: string[];
          canvasHeight: number;
          devicePixelRatio: number;
          cacheKey: string;
        }) {
          if (fake.holdRenders) {
            await new Promise<void>((resolve) => fake.heldRenders.push(resolve));
          }
          fake.renders.push({
            canvasIds: params.canvasIds,
            canvasHeight: params.canvasHeight,
            devicePixelRatio: params.devicePixelRatio,
            cacheKey: params.cacheKey,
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
  useArrangement: () => fake.arrangement,
}));
// SpectrogramProvider reads the WebAudioProvider-only hooks from the
// `/web-audio` entry (#892): the same fake.
vi.mock('@waveform-playlist/browser/web-audio', async () => import('@waveform-playlist/browser'));

vi.mock('@waveform-playlist/ui-components', async (importOriginal) => ({
  // The real SpectrogramChannel for the remount test.
  SpectrogramChannel: (await importOriginal<typeof import('@waveform-playlist/ui-components')>())
    .SpectrogramChannel,
  useDevicePixelRatio: () => fake.ratio,
  useBeatsAndBars: () => ({ musicalTime: { tempos: [{ beat: 0, bpm: 120 }], meters: [] } }),
}));

import { SpectrogramProvider } from '../SpectrogramProvider';
import { SpectrogramChannel } from '@waveform-playlist/ui-components';
import { evenTime } from './helpers/evenTime';

const SAMPLE_RATE = 48000;
// 20 s at 100 samples per pixel: 9600 px, ten chunks of up to 1000 px.
const SECONDS = 20;
const buffers = new Map<string, AudioBuffer>();

function buffer(clipId: string): AudioBuffer {
  const existing = buffers.get(clipId);
  if (existing) return existing;
  const made = {
    numberOfChannels: 1,
    sampleRate: SAMPLE_RATE,
    getChannelData: () => new Float32Array(SAMPLE_RATE * SECONDS),
  } as unknown as AudioBuffer;
  buffers.set(clipId, made);
  return made;
}

/** Spectrogram tracks t1 (clip c1) and t2 (clip c2). */
function tracks(fftSizes = { t1: 2048, t2: 2048 }) {
  return (['t1', 't2'] as const).map((id) => {
    const clipId = id === 't1' ? 'c1' : 'c2';
    return {
      id,
      name: id,
      kind: 'audio',
      renderMode: 'spectrogram',
      spectrogramConfig: { fftSize: fftSizes[id] },
      clips: [
        {
          id: clipId,
          start: 0,
          duration: SECONDS,
          offset: 0,
          sourceDuration: SECONDS,
          audioBuffer: buffer(clipId),
        },
      ],
      muted: false,
      soloed: false,
      volume: 1,
      pan: 0,
    };
  });
}

function registration(
  clipId: string,
  chunkIndex: number,
  view: {
    viewNumber?: number;
    heightPx?: number;
    getScrollContainer?: () => HTMLElement | null;
    offsetSamples?: number;
    durationSamples?: number;
  }
): SpectrogramCanvasRegistration {
  const suffix = view.viewNumber !== undefined ? `@${view.viewNumber}` : '';
  return {
    canvasId: `${clipId}-ch0-chunk${chunkIndex}${suffix}`,
    canvas: {} as OffscreenCanvas,
    clipId,
    channelIndex: 0,
    chunkIndex,
    widthPx: chunkIndex === 9 ? 600 : 1000,
    heightPx: view.heightPx ?? 80,
    ...(view.viewNumber !== undefined ? { viewNumber: view.viewNumber } : {}),
    ...(view.getScrollContainer ? { getScrollContainer: view.getScrollContainer } : {}),
    ...(view.offsetSamples !== undefined ? { offsetSamples: view.offsetSamples } : {}),
    ...(view.durationSamples !== undefined ? { durationSamples: view.durationSamples } : {}),
  };
}

const element = (scrollLeft: number) =>
  ({ scrollLeft, clientWidth: 500 }) as unknown as HTMLElement;

const ui = () => (
  <SpectrogramProvider>
    <div />
  </SpectrogramProvider>
);

/**
 * The provider yields on `setTimeout(0)` before each FFT (jsdom has no
 * `requestIdleCallback`). A round's own timer can fire before that yield's,
 * so one round with nothing pending can be in the middle of a pass. Timers of
 * one delay run in the order they were set, so the next round's timer comes
 * after any yield set during the quiet round: two quiet rounds in a row are
 * the end of the pass. That holds while the yield is the only timer between
 * one FFT and the next; each further timer on that path needs one more round.
 */
const QUIET_ROUNDS = 2;

/** Resolves every FFT request, including the ones the resolved ones lead to. */
async function settle() {
  let quiet = 0;
  for (let round = 0; round < 200; round++) {
    await act(async () => {
      fake.pending.splice(0).forEach((resolve) => resolve());
      await new Promise((r) => setTimeout(r, 0));
    });
    quiet = fake.pending.length === 0 ? quiet + 1 : 0;
    if (quiet === QUIET_ROUNDS) return;
  }
  throw new Error('the FFT requests did not settle');
}

async function mount() {
  fake.timeline = { tracks: tracks(), isReady: true };
  const view = render(ui());
  await act(async () => {});
  return view;
}

const last = <T,>(list: readonly T[]): T | undefined => list[list.length - 1];

const drawsOf = (suffix: string) =>
  fake.renders.filter((r) => r.canvasIds.every((id) => id.endsWith(suffix)));

afterEach(() => {
  cleanup();
  fake.holdRenders = false;
  fake.heldRenders = [];
  fake.pending = [];
  fake.renders = [];
  fake.ffts = [];
  fake.registeredCanvasIds = [];
  fake.ratio = 1;
  fake.scrollContainers = [];
});

describe('SpectrogramProvider with two views (#803)', () => {
  it('draws one clip in both views, each at the height its canvases registered with', async () => {
    await mount();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(
        registration('c1', 0, { viewNumber: 1, heightPx: 60 })
      );
      fake.integration!.registerSpectrogramCanvas(
        registration('c1', 0, { viewNumber: 2, heightPx: 120 })
      );
    });
    await settle();
    expect(drawsOf('@1').map((r) => [r.canvasIds, r.canvasHeight])).toEqual([
      [['c1-ch0-chunk0@1'], 60],
    ]);
    expect(drawsOf('@2').map((r) => [r.canvasIds, r.canvasHeight])).toEqual([
      [['c1-ch0-chunk0@2'], 120],
    ]);
  });

  it('computes each view for the range of the audio its own canvases registered with', async () => {
    await mount();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, { viewNumber: 1 }));
      // View 2 draws a trim being dragged: from 1 s, 2 s long.
      fake.integration!.registerSpectrogramCanvas(
        registration('c1', 0, {
          viewNumber: 2,
          offsetSamples: SAMPLE_RATE,
          durationSamples: 2 * SAMPLE_RATE,
        })
      );
    });
    await settle();
    const rangeOf = (suffix: string) => {
      const fft = fake.ffts.find((f) => f.cacheKey === drawsOf(suffix)[0]?.cacheKey);
      return fft && [fft.offsetSamples, fft.durationSamples];
    };
    expect(rangeOf('@1')).toEqual([0, SECONDS * SAMPLE_RATE]);
    expect(rangeOf('@2')).toEqual([SAMPLE_RATE, 2 * SAMPLE_RATE]);
  });

  it('warns once in development when two views register the same canvas ids', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount();
    await act(async () => {
      // Two views that pass no view number: the same id from two canvases.
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, {}));
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, {}));
      fake.integration!.registerSpectrogramCanvas(registration('c1', 1, {}));
      fake.integration!.registerSpectrogramCanvas(registration('c1', 1, {}));
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(
      '"c1-ch0-chunk0" was registered by a second canvas'
    );
    warn.mockRestore();
  });

  it("does not warn when one view's canvases remount for a new height or range", async () => {
    // The real channel: it releases an id before a new canvas registers under it.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const proto = HTMLCanvasElement.prototype as unknown as {
      transferControlToOffscreen?: () => unknown;
    };
    proto.transferControlToOffscreen = () => ({});
    try {
      await mount();
      const integration = fake.integration!;
      const channel = (waveHeight: number, offsetSamples: number) => (
        <SpectrogramChannel
          index={0}
          clipId="c1"
          length={1500}
          waveHeight={waveHeight}
          offsetSamples={offsetSamples}
          onCanvasRegister={integration.registerSpectrogramCanvas}
          onCanvasUnregister={integration.unregisterSpectrogramCanvas}
          getViewNumber={() => 1}
        />
      );
      const view = render(channel(80, 0));
      await act(async () => view.rerender(channel(60, 0)));
      await act(async () => view.rerender(channel(60, 100)));
      expect(fake.registeredCanvasIds.length).toBeGreaterThanOrEqual(6);
      const duplicates = warn.mock.calls.filter(([message]) =>
        String(message).includes('registered by a second canvas')
      );
      expect(duplicates).toEqual([]);
      view.unmount();
    } finally {
      delete proto.transferControlToOffscreen;
      warn.mockRestore();
    }
  });

  it('unregistering an id it never had draws nothing again', async () => {
    await mount();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, { viewNumber: 1 }));
    });
    await settle();
    expect(fake.renders.length).toBeGreaterThan(0);
    fake.renders = [];
    await act(async () => fake.integration!.unregisterSpectrogramCanvas('c1-ch0-chunk0@7'));
    await settle();
    expect(fake.renders).toEqual([]);
  });

  it("unregistering one view's canvases leaves the other view's", async () => {
    const view = await mount();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, { viewNumber: 1 }));
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, { viewNumber: 2 }));
    });
    await settle();
    await act(async () => fake.integration!.unregisterSpectrogramCanvas('c1-ch0-chunk0@1'));
    await settle();
    fake.renders = [];

    fake.ratio = 2; // every registered canvas is drawn again
    view.rerender(ui());
    await settle();
    expect(fake.renders.flatMap((r) => r.canvasIds)).toEqual(['c1-ch0-chunk0@2']);
  });

  it("draws each view's on-screen chunks first, from that view's element", async () => {
    const view = await mount();
    const first = element(0);
    const later = { current: null as HTMLElement | null };
    fake.scrollContainers = [first];
    await act(async () => {
      for (let chunk = 0; chunk < 10; chunk++) {
        fake.integration!.registerSpectrogramCanvas(
          registration('c1', chunk, { viewNumber: 1, getScrollContainer: () => first })
        );
        // Its getter returns null at registration (the element comes later).
        fake.integration!.registerSpectrogramCanvas(
          registration('c1', chunk, { viewNumber: 2, getScrollContainer: () => later.current })
        );
      }
    });
    await settle();
    // While its getter gives null, view 2 is ordered by the provider's first view.
    expect(drawsOf('@2')[0].canvasIds).toEqual(['c1-ch0-chunk0@2']);

    later.current = element(5000);
    fake.renders = [];
    fake.ratio = 2;
    view.rerender(ui());
    await settle();
    expect(drawsOf('@1')[0].canvasIds).toEqual(['c1-ch0-chunk0@1']);
    expect(drawsOf('@2')[0].canvasIds).toEqual(['c1-ch0-chunk5@2']);
  });

  it('a replaced pass leaves a view it did not finish to the next pass', async () => {
    const view = await mount();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, { viewNumber: 1 }));
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0, { viewNumber: 2 }));
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0, { viewNumber: 1 }));
    });
    await settle();

    // A ratio pass: c1 in view 1 is drawn, c1 in view 2 waits on its FFT.
    fake.holdRenders = true;
    fake.ratio = 2;
    view.rerender(ui());
    await act(async () => {});
    await act(async () => fake.pending.splice(0).forEach((resolve) => resolve()));
    expect(fake.heldRenders).toHaveLength(1);
    fake.holdRenders = false;
    await act(async () => fake.heldRenders.shift()!());
    expect(last(drawsOf('@1'))).toMatchObject({ devicePixelRatio: 2 });

    // t2's look changes: a new pass replaces the ratio pass before view 2 drew c1.
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui());
    await settle();

    const lastC1View2 = last(fake.renders.filter((r) => r.canvasIds.includes('c1-ch0-chunk0@2')));
    expect(lastC1View2?.devicePixelRatio).toBe(2);
  });
});
