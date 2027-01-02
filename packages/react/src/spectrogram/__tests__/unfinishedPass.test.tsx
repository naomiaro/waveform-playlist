// A render pass that a newer one replaces before it finishes leaves its clips
// to the newer pass. Each render of the provider starts a pass for the tracks
// that need drawing (a new look, a canvas registered, a new device pixel ratio)
// and abandons the pass before it. The abandoned pass's unfinished clips used to
// be dropped: a config change of one track while a ratio change was being drawn
// left the other track at the old ratio, and a canvas registered while a pass
// waited was never drawn at all if another track's look changed next (review of
// #998, a seeded random-sequence probe).
//
// The provider on fake workers whose FFTs are answered when the test says so,
// and the provider hooks and the ratio, faked.
import React, { useEffect } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type { SpectrogramCanvasRegistration } from '@waveform-playlist/core';

const fake = vi.hoisted(() => ({
  arrangement: { updateTrack() {} },
  timeline: { tracks: [] as unknown[], isReady: true },
  integration: null as null | {
    registerSpectrogramCanvas: (reg: SpectrogramCanvasRegistration) => void;
    unregisterSpectrogramCanvas: (canvasId: string) => void;
  },
  ratio: 1,
  scrollContainers: [] as HTMLElement[],
  view: { mono: false, sampleRate: 48000 },
  zoom: { samplesPerPixel: 100 },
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
  useArrangement: () => fake.arrangement,
}));
// SpectrogramProvider reads the WebAudioProvider-only hooks from the
// `/web-audio` entry (#892): the same fake.
vi.mock('../../web-audio', async () => import('../../index'));

vi.mock('../../ui/index', () => ({
  useDevicePixelRatio: () => fake.ratio,
  useBeatsAndBars: () => ({ musicalTime: { tempos: [{ beat: 0, bpm: 120 }], meters: [] } }),
}));

import { SpectrogramProvider } from '../SpectrogramProvider';
import { evenTime } from './helpers/evenTime';
import { installFakeWorkers } from './helpers/fakeWorkers';

const workers = installFakeWorkers();
beforeEach(() => void (workers.holdsFfts = true));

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
      // So many frames that no FFT goes to the workers together with another.
      spectrogramConfig: { fftSize: fftSizes[id], hopSize: 8 },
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

const answerAll = () => [...workers.heldFfts].forEach((fft) => fft.answer());

/** Resolves every FFT request, including the ones the resolved ones lead to. */
async function settle() {
  let quiet = 0;
  for (let round = 0; round < 50; round++) {
    await act(async () => {
      answerAll();
      await new Promise((r) => setTimeout(r, 0));
    });
    quiet = workers.heldFfts.length === 0 ? quiet + 1 : 0;
    if (quiet === QUIET_ROUNDS) return;
  }
  throw new Error('the FFT requests did not settle');
}

/** Of every FFT request: one generation per pass that asked. */
const generations = () => workers.ffts.map((fft) => fft.generation);
const audioAsked = () => workers.ffts.map((fft) => fft.clipId);

/** The ratio each canvas was last drawn at (undefined: never drawn). */
function lastRatios(canvasIds: Iterable<string>) {
  const last = new Map<string, number>();
  for (const r of workers.draws) for (const id of r.canvasIds) last.set(id, r.devicePixelRatio);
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
    workers.clear();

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
    workers.clear();

    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0)); // waits on c1's FFT
    });
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', 1]]);
  });

  it.each([
    ['failed', () => workers.heldDraws[0].fail('worker error')],
    ['late', () => workers.heldDraws[0].answer()],
  ])("an older pass's %s draw does not mark the clip done for the newer pass", async (_, end) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();

    workers.holdsDraws = true;
    fake.ratio = 1.25;
    view.rerender(ui()); // pass A: its draw of c1 is held
    await act(async () => {});
    await act(async () => answerAll());
    expect(workers.heldDraws).toHaveLength(1);

    fake.ratio = 1.5;
    view.rerender(ui()); // pass B replaces A; B waits on c1's FFT
    await act(async () => {});
    await act(async () => end());
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui()); // pass C replaces B before B drew c1
    await act(async () => {});

    workers.holdsDraws = false;
    [...workers.heldDraws].forEach((draw) => draw.answer());
    await settle();

    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', 1.5]]);
    vi.restoreAllMocks();
  });

  it('an error is logged once, and the other track is drawn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();

    fake.ratio = 2;
    view.rerender(ui()); // pass A waits on c1's FFT
    await act(async () => {});
    const replaced = workers.heldFfts[0];
    fake.timeline = { tracks: tracks({ t1: 1024, t2: 2048 }), isReady: true };
    view.rerender(ui()); // pass B replaces A; B asks for c1's FFT too
    await act(async () => {});
    const newer = workers.heldFfts.find((r) => r.clipId === replaced.clipId);
    expect(newer, "pass B's request for c1").toBeDefined();
    await act(async () => newer!.fail('boom'));
    await settle();

    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([
      expect.stringMatching(/render failed for track t1 .*: boom$/),
    ]);
    expect(lastRatios(['c2-ch0-chunk0'])).toEqual([['c2-ch0-chunk0', 2]]);
    warn.mockRestore();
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
    workers.clear();

    fake.timeline = { tracks: tracks({ t1: 2048, t2: 2048 }), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(workers.draws).toEqual([]);
  });

  it('a render that changes nothing for the spectrogram does not restart the pass in flight', async () => {
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0)); // waits on c1's FFT
    });
    expect(workers.heldFfts).toHaveLength(1);

    // New track objects with the same look (as a mixer move gives).
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 2048 }), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    expect(workers.heldFfts).toHaveLength(1); // no second request for the same FFT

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
      workers.clear();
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
          const count = Math.floor(random() * (workers.heldFfts.length + 1));
          ops.push(`resolve ${count}`);
          await act(async () => {
            workers.heldFfts.slice(0, count).forEach((fft) => fft.answer());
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
    // On a busy machine more than the usual 5 s, and one that timed out would run on into the next tests.
  }, 30_000);
});

// #1031: what comes next is looked up before each draw, over all the clips.
describe('SpectrogramProvider: the order over all clips', () => {
  const PIXELS_A_SECOND = 480;
  const screen = { scrollLeft: 0, clientWidth: 900 };

  /** The two tracks, with the clip of the second at a pixel. */
  const withC2At = (left: number) => {
    const [t1, t2] = tracks({ t1: 2048, t2: 2048 });
    return [t1, { ...t2, clips: [{ ...t2.clips[0], start: left / PIXELS_A_SECOND }] }];
  };

  /** Mounts them and registers chunks, whose FFTs wait for the test. */
  async function mountChunks(c2Left: number, chunks: Array<[clipId: string, chunk: number]>) {
    screen.scrollLeft = 0;
    fake.scrollContainers = [screen as unknown as HTMLElement];
    fake.timeline = { tracks: withC2At(c2Left), isReady: true };
    const view = render(ui());
    await act(async () => {
      for (const [clipId, chunk] of chunks) {
        fake.integration!.registerSpectrogramCanvas(registration(clipId, chunk));
      }
    });
    return view;
  }
  const answer = () =>
    act(async () => {
      workers.heldFfts[0].answer();
      await new Promise((r) => setTimeout(r, 0));
    });
  const drawn = () =>
    workers.draws.map(({ canvasIds }) => canvasIds.join().replace(/-ch0-chunk/g, ':'));
  afterEach(() => {
    fake.scrollContainers = [];
  });

  it('draws what is on screen of every track, then the overscan of each, then the rest', async () => {
    await mountChunks(0, [
      ['c1', 0],
      ['c1', 1],
      ['c1', 3],
      ['c2', 0],
      ['c2', 1],
      ['c2', 3],
    ]);
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c2:0', 'c1:1', 'c2:1', 'c1:3', 'c2:3']);
  });

  it('a clip that a move brings on screen is next, and an FFT off screen stops for it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await mountChunks(5000, [
      ['c1', 0],
      ['c1', 1],
      ['c1', 3],
      ['c2', 0],
    ]);
    await answer(); // c1:0; the FFT of c1:1 is under way
    const generation = () => Math.max(...generations());
    const begun = generation();
    fake.timeline = { tracks: withC2At(0), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    expect(generation()).toBe(begun + 1);
    expect(workers.aborted[workers.aborted.length - 1]).toBe(begun + 1);
    await settle();
    // c1:1 later, and what was drawn is not drawn again.
    expect(drawn()).toEqual(['c1:0', 'c2:0', 'c1:1', 'c1:3']);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('an FFT off screen goes on while nothing on screen waits', async () => {
    const view = await mountChunks(5000, [
      ['c1', 0],
      ['c1', 1],
      ['c2', 0],
    ]);
    await answer();
    const generation = Math.max(...generations());
    fake.timeline = { tracks: withC2At(4000), isReady: true };
    view.rerender(ui());
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c1:1', 'c2:0']);
    expect(Math.max(...generations())).toBe(generation);
  });

  it('an FFT goes on that is of what is on screen, also when the clip is moved', async () => {
    const view = await mountChunks(0, [
      ['c1', 0],
      ['c2', 0],
    ]);
    const generation = Math.max(...generations());
    fake.timeline = { tracks: withC2At(100), isReady: true };
    view.rerender(ui());
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c2:0']);
    expect(Math.max(...generations())).toBe(generation);
  });

  it('a scroll that mounts no canvas stops an FFT off screen too, while a pass runs', async () => {
    const removed = vi.spyOn(document, 'removeEventListener');
    const view = await mountChunks(950, [
      ['c1', 0],
      ['c1', 3],
      ['c2', 0],
    ]);
    await answer(); // c1:0; the FFT of c2:0, just past the screen, is under way
    screen.scrollLeft = 2200; // c1:3 is on screen, c2:0 is not
    // At the view's own element: a scroll does not bubble.
    const element = document.body.appendChild(document.createElement('div'));
    element.dispatchEvent(new Event('scroll'));
    element.remove();
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c1:3', 'c2:0']);
    view.unmount();
    expect(removed.mock.calls.filter(([type]) => type === 'scroll').length).toBeGreaterThan(0);
    removed.mockRestore();
  });

  it('so is a chunk that a scroll brings on screen, and none is left out', async () => {
    await mountChunks(950, [
      ['c1', 0],
      ['c1', 1],
      ['c2', 0],
    ]);
    screen.scrollLeft = 60; // c2 is on screen, and c1:1 is 40 px past it
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c2:0', 'c1:1']);
  });

  it('a draw that has ended is not begun again by a scroll', async () => {
    const idle: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
    await mountChunks(5000, [
      ['c1', 0],
      ['c1', 3],
      ['c2', 0],
    ]);
    await answer(); // c1:0; the pass waits for an idle page
    screen.scrollLeft = 5000;
    document.dispatchEvent(new Event('scroll'));
    await act(async () => idle.shift()!());
    await answer();
    await act(async () => idle.shift()!());
    await answer();
    vi.unstubAllGlobals();
    expect(drawn()).toEqual(['c1:0', 'c2:0', 'c1:3']);
  });

  it('a canvas that registers and a scroll in one task stop an FFT off screen once', async () => {
    await mountChunks(950, [
      ['c1', 0],
      ['c1', 3],
      ['c2', 0],
    ]);
    await answer(); // c1:0; the FFT of c2:0, just past the screen, is under way
    const aborts = workers.aborted.length;
    screen.scrollLeft = 2200;
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 4));
      document.dispatchEvent(new Event('scroll'));
    });
    expect(workers.aborted.length).toBe(aborts + 1);
  });

  it('a canvas that registers during an FFT starts nothing again, and what is drawn stays drawn', async () => {
    await mountChunks(5000, [
      ['c1', 0],
      ['c1', 1],
    ]);
    await answer(); // c1:0; the FFT of c1:1 is under way
    const aborts = workers.aborted.length;
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 2));
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c1:1', 'c1:2', 'c2:0']);
    expect(workers.ffts).toHaveLength(4);
    expect(workers.aborted).toHaveLength(aborts);
  });

  it('one that is released on screen no longer keeps its FFT from stopping', async () => {
    await mountChunks(0, [
      ['c1', 0],
      ['c2', 0],
    ]);
    const aborts = workers.aborted.length;
    await act(async () => fake.integration!.unregisterSpectrogramCanvas('c1-ch0-chunk0'));
    expect(workers.aborted).toHaveLength(aborts + 1);
    await settle();
    expect(drawn()).toEqual(['c2:0']);
  });

  it('an unmount ends the drawing', async () => {
    const view = await mountChunks(0, [
      ['c1', 0],
      ['c2', 0],
    ]);
    const { length } = workers.ffts;
    view.unmount();
    expect(workers.live()).toEqual([]);
    await settle();
    expect(drawn()).toEqual([]);
    expect(workers.ffts).toHaveLength(length);
  });

  it('nor does one that is released', async () => {
    await mountChunks(0, [
      ['c1', 0],
      ['c2', 0],
      ['c2', 1],
    ]);
    const aborts = workers.aborted.length;
    await act(async () => fake.integration!.unregisterSpectrogramCanvas('c2-ch0-chunk0'));
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c2:1']);
    expect(workers.ffts).toHaveLength(2);
    expect(workers.aborted).toHaveLength(aborts);
  });

  it("a track's new look leaves the FFT of another track alone", async () => {
    const view = await mountChunks(0, [
      ['c1', 0],
      ['c2', 0],
    ]);
    const aborts = workers.aborted.length;
    fake.timeline = { tracks: tracks({ t1: 2048, t2: 1024 }), isReady: true };
    view.rerender(ui());
    await settle();
    expect(drawn()).toEqual(['c1:0', 'c2:0']);
    expect(workers.aborted).toHaveLength(aborts);
  });

  it('a clip that is on a track of another look is drawn again, with the canvases it has', async () => {
    const view = await mountChunks(0, [
      ['c1', 0],
      ['c2', 0],
    ]);
    await settle();
    workers.clear();
    const [t1, t2] = tracks({ t1: 2048, t2: 1024 });
    fake.timeline = { tracks: [t1, t2], isReady: true };
    view.rerender(ui());
    await settle();
    expect(drawn()).toEqual(['c2:0']);
    workers.clear();
    const moved = { ...t2, clips: [...t2.clips, ...t1.clips] };
    fake.timeline = { tracks: [{ ...t1, clips: [] }, moved], isReady: true };
    view.rerender(ui());
    await settle();
    expect(drawn()).toEqual(['c1:0']);
  });

  it('what comes next is looked up when the page is idle, in the pass still current', async () => {
    const idle: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
    const view = await mountChunks(5000, [
      ['c1', 0],
      ['c1', 3],
      ['c2', 0],
    ]);
    await answer(); // c1:0; the pass waits for an idle page to go on with c1:3
    fake.timeline = { tracks: withC2At(0), isReady: true };
    view.rerender(ui());
    await act(async () => idle.shift()!());
    await answer();
    expect(drawn()).toEqual(['c1:0', 'c2:0']);

    const asked = workers.ffts.length; // the pass waits again
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c2', 3));
      idle.shift()!();
    });
    expect(new Set(generations().slice(asked)).size).toBe(1);
    vi.unstubAllGlobals();
  });

  const secondChannel = (clipId: string) => ({
    ...registration(clipId, 0),
    channelIndex: 1,
    canvasId: `${clipId}-ch1-chunk0`,
  });

  it('in mono, only the canvases of the first channel are drawn', async () => {
    const stereo = fake.view;
    fake.view = { ...stereo, mono: true };
    const [t1] = withC2At(0);
    const audioBuffer = { ...buffer('c1'), numberOfChannels: 2 };
    fake.timeline = {
      tracks: [{ ...t1, clips: [{ ...t1.clips[0], audioBuffer }] }],
      isReady: true,
    };
    render(ui());
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
      fake.integration!.registerSpectrogramCanvas(secondChannel('c1'));
    });
    await settle();
    fake.view = stereo;
    expect(new Set(drawn())).toEqual(new Set(['c1:0']));
  });

  it('a clip with nothing to draw does not have its track drawn again by each pass', async () => {
    const [t1, t2] = withC2At(0);
    const both = { ...t1, clips: [...t1.clips, ...t2.clips] };
    fake.timeline = { tracks: [both, { ...t2, clips: [] }], isReady: true };
    const view = render(ui());
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(secondChannel('c1')); // its audio has one channel
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();
    workers.clear();
    const look = { ...t2, clips: [], spectrogramConfig: { fftSize: 1024, hopSize: 8 } };
    fake.timeline = { tracks: [both, look], isReady: true };
    view.rerender(ui());
    await settle();
    expect(drawn()).toEqual([]);
  });

  it('a pass replaced during a draw asks for nothing more', async () => {
    workers.holdsDraws = true;
    const view = await mountChunks(0, [
      ['c1', 0],
      ['c1', 1],
    ]);
    await answer(); // the draw of c1:0 is held
    const replaced = generations()[generations().length - 1];
    fake.ratio = 2;
    view.rerender(ui());
    await act(async () => {});
    const asked = generations().length;
    workers.holdsDraws = false;
    await act(async () => workers.heldDraws[0].answer());
    await settle();
    expect(generations().slice(asked)).not.toContain(replaced);
  });

  it('a clip that fails stops no other, and the rest of it is not tried', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mountChunks(0, [
      ['c1', 0],
      ['c1', 1],
      ['c2', 0],
      ['c2', 1],
    ]);
    await act(async () => workers.heldFfts[0].fail('boom'));
    await settle();
    expect(drawn()).toEqual(['c2:0', 'c2:1']);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

// A computation whose clip's audio is replaced or removed while it runs answers
// `aborted` at an unchanged generation (#928). That stops only that clip: the
// rest of the pass draws, as `SpectrogramOrchestrator` does (#1003). And a clip
// whose audio is replaced under the same id is drawn again, as the
// orchestrator's `registerClip` does for a clip with canvases.
describe('SpectrogramProvider: audio replaced or removed under a clip', () => {
  async function drawBoth() {
    const view = await mountTwoTracks();
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
      fake.integration!.registerSpectrogramCanvas(registration('c2', 0));
    });
    await settle();
    return view;
  }

  function withC1(audio: 'no audio' | AudioBuffer) {
    const [t1, t2] = tracks({ t1: 2048, t2: 2048 });
    const audioBuffer = audio === 'no audio' ? undefined : audio;
    return [{ ...t1, clips: [{ ...t1.clips[0], audioBuffer }] }, t2];
  }

  function newBuffer(): AudioBuffer {
    return {
      numberOfChannels: 1,
      sampleRate: SAMPLE_RATE,
      getChannelData: () => new Float32Array(SAMPLE_RATE * 4),
    } as unknown as AudioBuffer;
  }

  it('an abort while the pass is current goes on to the next clip', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await drawBoth();
    workers.clear();

    fake.ratio = 2;
    view.rerender(ui()); // the ratio pass waits on c1's FFT
    await act(async () => {});
    expect(workers.heldFfts).toHaveLength(1);
    await act(async () => workers.heldFfts[0].abort()); // c1's audio changed: same generation
    await settle();

    expect(lastRatios(['c2-ch0-chunk0'])).toEqual([['c2-ch0-chunk0', 2]]);
    expect(warn).not.toHaveBeenCalled(); // an abort is not an error
    warn.mockRestore();
  });

  it('a clip that loses its audio while its FFT runs: the other track is still drawn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await drawBoth();
    workers.clear();

    fake.ratio = 2;
    view.rerender(ui()); // the ratio pass waits on c1's FFT
    await act(async () => {});
    // c1 keeps its id and its canvases, and has no audio any more: its audio
    // is released and its FFT answers aborted, and no new pass starts.
    fake.timeline = { tracks: withC1('no audio'), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(lastRatios(['c2-ch0-chunk0'])).toEqual([['c2-ch0-chunk0', 2]]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a clip whose audio is replaced is drawn again from the new audio', async () => {
    const view = await drawBoth();
    workers.clear();
    const askedBefore = new Set(audioAsked());

    fake.timeline = { tracks: withC1(newBuffer()), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    const newKeys = audioAsked().filter((key) => !askedBefore.has(key));
    expect(newKeys.length).toBeGreaterThan(0);
    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', 1]]);
  });

  it('a clip whose audio is replaced while its FFT runs is drawn from the new audio', async () => {
    const view = await drawBoth();
    workers.clear();

    fake.ratio = 2;
    view.rerender(ui()); // the ratio pass waits on c1's FFT
    await act(async () => {});
    const askedBefore = new Set(audioAsked());
    fake.timeline = { tracks: withC1(newBuffer()), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(audioAsked().some((key) => !askedBefore.has(key))).toBe(true);
    expect(lastRatios(['c1-ch0-chunk0', 'c2-ch0-chunk0'])).toEqual([
      ['c1-ch0-chunk0', 2],
      ['c2-ch0-chunk0', 2],
    ]);
  });

  it('a clip drawn before its audio arrived is drawn when the audio arrives', async () => {
    const [t1, t2] = tracks({ t1: 2048, t2: 2048 });
    // c1 has no audio yet (a clip drawn from its peaks while its audio loads).
    fake.timeline = {
      tracks: [{ ...t1, clips: [{ ...t1.clips[0], audioBuffer: undefined }] }, t2],
      isReady: true,
    };
    const view = render(ui());
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c1', 0));
    });
    await settle();
    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', undefined]]);

    fake.timeline = { tracks: withC1(newBuffer()), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(lastRatios(['c1-ch0-chunk0'])).toEqual([['c1-ch0-chunk0', 1]]);
  });

  /** Registers canvases from a child's effect: in the commit that gives the new tracks. */
  const Registers: React.FC<{ regs: SpectrogramCanvasRegistration[]; drop?: string[] }> = ({
    regs,
    drop = [],
  }) => {
    useEffect(() => {
      for (const id of drop) fake.integration!.unregisterSpectrogramCanvas(id);
      for (const reg of regs) fake.integration!.registerSpectrogramCanvas(reg);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as a mounting view
    return null;
  };

  const passes = () => new Set(generations()).size;

  it('a clip added with its canvases draws in one pass', async () => {
    const view = await drawBoth();
    workers.clear();
    const [t1, t2] = tracks({ t1: 2048, t2: 2048 });
    const c3 = { ...t1.clips[0], id: 'c3', start: 5, audioBuffer: newBuffer() };
    fake.timeline = { tracks: [{ ...t1, clips: [...t1.clips, c3] }, t2], isReady: true };
    view.rerender(
      <SpectrogramProvider>
        <Registers regs={[registration('c3', 0)]} />
      </SpectrogramProvider>
    );
    await act(async () => {});
    await settle();

    expect(lastRatios(['c3-ch0-chunk0'])).toEqual([['c3-ch0-chunk0', 1]]);
    expect(passes()).toBe(1);
  });

  it('a split draws in one pass', async () => {
    const view = await drawBoth();
    workers.clear();
    const [t1, t2] = tracks({ t1: 2048, t2: 2048 });
    const left = { ...t1.clips[0], duration: 1.5 };
    const right = { ...t1.clips[0], id: 'c1b', start: 1.5, offset: 1.5, duration: 1.5 };
    fake.timeline = { tracks: [{ ...t1, clips: [left, right] }, t2], isReady: true };
    view.rerender(
      <SpectrogramProvider>
        <Registers
          drop={['c1-ch0-chunk0']}
          regs={[{ ...registration('c1', 0), durationSamples: 72000 }, registration('c1b', 0)]}
        />
      </SpectrogramProvider>
    );
    await act(async () => {});
    await settle();

    expect(lastRatios(['c1-ch0-chunk0', 'c1b-ch0-chunk0'])).toEqual([
      ['c1-ch0-chunk0', 1],
      ['c1b-ch0-chunk0', 1],
    ]);
    expect(passes()).toBe(1);
  });

  it('new audio for a clip with no canvases starts no pass', async () => {
    const [t1, t2] = tracks({ t1: 2048, t2: 2048 });
    const c3 = { ...t1.clips[0], id: 'c3', start: 5, audioBuffer: newBuffer() };
    // c1 is not drawn (no canvases, as off screen); c3 on the same track is.
    fake.timeline = { tracks: [{ ...t1, clips: [t1.clips[0], c3] }, t2], isReady: true };
    const view = render(ui());
    await act(async () => {
      fake.integration!.registerSpectrogramCanvas(registration('c3', 0));
    });
    await settle();
    const asked = workers.ffts.length;

    const c1 = { ...t1.clips[0], audioBuffer: newBuffer() };
    fake.timeline = { tracks: [{ ...t1, clips: [c1, c3] }, t2], isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(workers.ffts).toHaveLength(asked);
  });

  it('new track objects on the same audio start no pass', async () => {
    const view = await drawBoth();
    workers.clear();
    const asked = workers.ffts.length;

    fake.timeline = { tracks: tracks({ t1: 2048, t2: 2048 }), isReady: true };
    view.rerender(ui());
    await act(async () => {});
    await settle();

    expect(workers.ffts).toHaveLength(asked);
    expect(workers.draws).toEqual([]);
  });
});
