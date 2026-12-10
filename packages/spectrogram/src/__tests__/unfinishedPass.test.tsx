// A render pass that a newer one replaces before it finishes leaves its clips
// to the newer pass. Each render of the provider starts a pass for the tracks
// that need drawing (a new look, a canvas registered, a new device pixel ratio)
// and abandons the pass before it. The abandoned pass's unfinished clips used to
// be dropped: a config change of one track while a ratio change was being drawn
// left the other track at the old ratio, and a canvas registered while a pass
// waited was never drawn at all if another track's look changed next (review of
// #998, a seeded random-sequence probe).
//
// The provider with a fake worker pool whose FFTs resolve when the test says so,
// and the browser hooks and the ratio, faked.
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
  /** FFT requests waiting for the test to resolve them, oldest first. */
  pending: [] as Array<() => void>,
  renders: [] as Array<{ canvasIds: string[]; devicePixelRatio: number }>,
  /** When set, a draw waits until the test settles or fails it. */
  holdRenders: false,
  heldRenders: [] as Array<{ resolve: () => void; reject: (err: Error) => void }>,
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
        registerCanvas() {},
        unregisterCanvas() {},
        computeFFT() {
          return new Promise((resolve) =>
            fake.pending.push(() => resolve({ cacheKey: `key-${++n}` }))
          );
        },
        async renderChunks(params: { canvasIds: string[]; devicePixelRatio: number }) {
          if (fake.holdRenders) {
            await new Promise<void>((resolve, reject) =>
              fake.heldRenders.push({ resolve, reject })
            );
          }
          fake.renders.push({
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
  useZoom: () => fake.zoom,
  useTimeline: () => fake.timeline,
  useArrangement: () => fake.arrangement,
}));
// SpectrogramProvider reads the WebAudioProvider-only hooks from the
// `/web-audio` entry (#892): the same fake.
vi.mock('@waveform-playlist/browser/web-audio', async () => import('@waveform-playlist/browser'));

vi.mock('@waveform-playlist/ui-components', () => ({
  useDevicePixelRatio: () => fake.ratio,
}));

import { SpectrogramProvider } from '../SpectrogramProvider';

const SAMPLE_RATE = 48000;
const buffers = new Map<string, AudioBuffer>();

function buffer(clipId: string): AudioBuffer {
  const existing = buffers.get(clipId);
  if (existing) return existing;
  const made = {
    numberOfChannels: 1,
    sampleRate: SAMPLE_RATE,
    getChannelData: () => new Float32Array(SAMPLE_RATE * 4),
  } as unknown as AudioBuffer;
  buffers.set(clipId, made);
  return made;
}

/** Two spectrogram tracks, t1 with clip c1 and t2 with clip c2. */
function tracks(fftSizes: { t1: number; t2: number }) {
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
          duration: 3,
          offset: 0,
          sourceDuration: 4,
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

function registration(clipId: string, chunkIndex: number): SpectrogramCanvasRegistration {
  return {
    canvasId: `${clipId}-ch0-chunk${chunkIndex}`,
    canvas: {} as OffscreenCanvas,
    clipId,
    channelIndex: 0,
    chunkIndex,
    widthPx: 480,
    heightPx: 80,
  };
}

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
  for (let round = 0; round < 50; round++) {
    await act(async () => {
      fake.pending.splice(0).forEach((resolve) => resolve());
      await new Promise((r) => setTimeout(r, 0));
    });
    quiet = fake.pending.length === 0 ? quiet + 1 : 0;
    if (quiet === QUIET_ROUNDS) return;
  }
  throw new Error('the FFT requests did not settle');
}

/** The ratio each canvas was last drawn at (undefined: never drawn). */
function lastRatios(canvasIds: Iterable<string>) {
  const last = new Map<string, number>();
  for (const r of fake.renders) for (const id of r.canvasIds) last.set(id, r.devicePixelRatio);
  return [...canvasIds].map((id) => [id, last.get(id)] as const);
}

async function mountTwoTracks() {
  fake.timeline = { tracks: tracks({ t1: 2048, t2: 2048 }), isReady: true };
  const view = render(ui());
  await act(async () => {});
  return view;
}

afterEach(() => {
  cleanup();
  fake.holdRenders = false;
  fake.heldRenders = [];
  fake.pending = [];
  fake.renders = [];
  fake.ratio = 1;
});

describe('SpectrogramProvider: a replaced pass leaves its unfinished clips to the next', () => {
  it('a config change of one track during a ratio redraw still redraws the other track', async () => {
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();
    fake.renders = [];

    fake.ratio = 2;
    view.rerender(ui()); // the ratio pass waits on c1's FFT
    await act(async () => {});
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui()); // t2's look changes: a new pass replaces it
    await act(async () => {});
    await settle();

    expect(lastRatios(['c1-ch0-chunk0', 'c2-ch0-chunk0'])).toEqual([
      ['c1-ch0-chunk0', 2],
      ['c2-ch0-chunk0', 2],
    ]);
  });

  it('a canvas registered while a pass waits is drawn after another track changes', async () => {
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();
    fake.renders = [];

    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0)); // waits on c1's FFT
    });
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', 1]]);
  });

  it("an older pass's failed draw does not mark the clip done for the newer pass", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();

    fake.holdRenders = true;
    fake.ratio = 1.25;
    view.rerender(ui()); // pass A: its draw of c1 is held
    await act(async () => {});
    await act(async () => fake.pending.splice(0).forEach((resolve) => resolve()));
    expect(fake.heldRenders).toHaveLength(1);

    fake.ratio = 1.5;
    view.rerender(ui()); // pass B replaces A; B waits on c1's FFT
    await act(async () => {});
    await act(async () => fake.heldRenders.shift()!.reject(new Error('worker error'))); // A warns
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui()); // pass C replaces B before B drew c1
    await act(async () => {});

    fake.holdRenders = false;
    fake.heldRenders.splice(0).forEach((held) => held.resolve());
    await settle();

    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', 1.5]]);
    vi.restoreAllMocks();
  });

  it('a finished pass leaves nothing to draw again', async () => {
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
    });
    await settle();
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui()); // t2 has no canvas: nothing to draw
    await act(async () => {});
    await settle();
    fake.renders = [];

    fake.timeline = { tracks: tracks({ t1: 2048, t2: 2048 }), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(fake.renders).toEqual([]);
  });

  it('a render that changes nothing for the spectrogram does not restart the pass in flight', async () => {
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0)); // waits on c1's FFT
    });
    expect(fake.pending).toHaveLength(1);

    // New track objects with the same look (as a mixer move gives).
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 2048 }), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    expect(fake.pending).toHaveLength(1); // no second request for the same FFT

    await settle();
    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', 1]]);
  });

  it('random sequences: every registered canvas ends drawn at the current ratio', async () => {
    const failures: Array<{ seed: number; ops: string[]; wrong: unknown }> = [];
    for (let seed = 1; seed <= 100; seed++) {
      let state = seed;
      const random = () => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return state / 0x7fffffff;
      };
      fake.ratio = 1;
      fake.renders = [];
      fake.pending = [];
      const fftSizes = { t1: 2048, t2: 2048 };
      const view = await mountTwoTracks();
      const registered = new Set<string>();
      const nextChunk: Record<string, number> = { c1: 0, c2: 0 };
      const ops: string[] = [];

      for (let step = 0; step < 12; step++) {
        const x = random();
        if (x < 0.25) {
          fake.ratio = [1, 1.25, 1.5, 2][Math.floor(random() * 4)];
          ops.push(`ratio ${fake.ratio}`);
          view.rerender(ui());
        } else if (x < 0.5) {
          const clipId = random() < 0.5 ? 'c1' : 'c2';
          const reg = registration(clipId, nextChunk[clipId]++);
          registered.add(reg.canvasId);
          ops.push(`register ${reg.canvasId}`);
          await act(async () => fake.integration!.registerSpectrogramCanvas(reg));
        } else if (x < 0.6 && registered.size > 0) {
          const id = [...registered][Math.floor(random() * registered.size)];
          registered.delete(id);
          ops.push(`unregister ${id}`);
          await act(async () => fake.integration!.unregisterSpectrogramCanvas(id));
        } else if (x < 0.75) {
          const t = random() < 0.5 ? 't1' : 't2';
          fftSizes[t] = fftSizes[t] === 2048 ? 1024 : 2048;
          ops.push(`config ${t}`);
          fake.timeline = { tracks: tracks(fftSizes), isReady: true };
          view.rerender(ui());
        } else {
          const count = Math.floor(random() * (fake.pending.length + 1));
          ops.push(`resolve ${count}`);
          await act(async () => {
            fake.pending.splice(0, count).forEach((resolve) => resolve());
            await new Promise((r) => setTimeout(r, 0));
          });
        }
        await act(async () => {});
      }
      await settle();
      const wrong = lastRatios(registered).filter(([, ratio]) => ratio !== fake.ratio);
      if (wrong.length > 0) failures.push({ seed, ops, wrong });
      cleanup();
    }
    expect(failures).toEqual([]);
  });
});
