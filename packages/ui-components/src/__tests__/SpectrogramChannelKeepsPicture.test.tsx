import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { SPECTROGRAM_DRAW_LIMIT_MS } from '@waveform-playlist/core';
import type { SpectrogramCanvasRegistration } from '@waveform-playlist/core';
import { SpectrogramChannel } from '../components/SpectrogramChannel';

// A trim needs new canvases at each move of the edge, which are empty until the
// worker has drawn them. The picture there was stays until then.

type Prototype = { transferControlToOffscreen?: () => unknown };

/** 100 samples a pixel. */
const at = (offsetPx: number, length: number) => ({
  length,
  offsetSamples: offsetPx * 100,
  durationSamples: length * 100,
});

let frames: FrameRequestCallback[] = [];
const frame = () => act(() => frames.splice(0).forEach((callback) => callback(0)));

function mount(first: ReturnType<typeof at>) {
  const registered: SpectrogramCanvasRegistration[] = [];
  const live = new Set<string>();
  const props = {
    index: 0,
    waveHeight: 80,
    clipId: 'clip',
    onCanvasRegister: (reg: SpectrogramCanvasRegistration) => {
      registered.push(reg);
      live.add(reg.canvasId);
    },
    onCanvasUnregister: (id: string) => live.delete(id),
  };
  const view = render(<SpectrogramChannel {...props} {...first} />);
  return {
    live,
    registered,
    trim: (part: ReturnType<typeof at>, more = {}) =>
      view.rerender(<SpectrogramChannel {...props} {...part} {...more} />),
    /** The worker has drawn every canvas it was given. */
    report: () => act(() => registered.splice(0).forEach((reg) => reg.onDrawn!())),
    /** The same, and it is on the screen. */
    draw() {
      this.report();
      frame();
      frame();
    },
    canvases: () => Array.from(view.container.querySelectorAll('canvas')),
    lefts: () =>
      Array.from(view.container.querySelectorAll('canvas')).map((c) => parseFloat(c.style.left)),
  };
}

describe('SpectrogramChannel keeps the picture until the new one is drawn', () => {
  beforeEach(() => {
    (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen = () => ({});
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback)
    );
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen;
  });

  it('under the new canvas, in its place in the audio, and no longer the worker’s', () => {
    const page = mount(at(120, 600));
    const { trim, canvases, lefts, registered, live } = page;
    const [old] = canvases();
    page.draw();
    trim(at(150, 570));
    expect(canvases()).toHaveLength(2);
    expect(canvases()[0]).toBe(old);
    expect(lefts()).toEqual([-30, 0]);
    expect(registered).toHaveLength(1);
    expect(live.size).toBe(1);
    const [, fresh] = canvases();
    page.draw();
    expect(canvases()).toEqual([fresh]);
  });

  it('also after it is drawn, until the browser shows it', () => {
    const page = mount(at(120, 600));
    page.draw();
    page.trim(at(150, 570));
    page.report();
    frame();
    expect(page.lefts()).toEqual([-30, 0]);
    frame();
    expect(page.lefts()).toEqual([0]);
  });

  it.each([
    ['two', 1500, 1530],
    ['three', 2500, 2530],
  ])('with %s chunks in view, each stays until its own is on the screen', (_what, from, to) => {
    const page = mount(at(120, from));
    page.draw();
    const old = page.canvases();
    page.trim(at(120, to));
    const fresh = page.canvases().slice(old.length);
    const reports = page.registered.splice(0).map((reg) => reg.onDrawn!);
    expect(reports).toHaveLength(old.length);
    // The last first: the chunks are reported in any order, and shown one by one.
    for (let i = reports.length - 1; i >= 0; i--) {
      expect(page.canvases()).toEqual([...old.slice(0, i + 1), ...fresh]);
      act(() => reports[i]());
      frame();
      expect(page.canvases()).toEqual([...old.slice(0, i + 1), ...fresh]);
      frame();
    }
    expect(page.canvases()).toEqual(fresh);
  });

  it('a chunk drawn after the edge moved on covers its place all the same', () => {
    const page = mount(at(120, 1500));
    page.draw();
    const [, oldSecond] = page.canvases();
    page.trim(at(120, 1510));
    const [first, second] = page.registered.splice(0);
    const freshSecond = page.canvases()[3];
    act(() => first.onDrawn!());
    frame();
    frame();
    page.trim(at(120, 1520)); // the next picture is on its way
    expect(page.canvases()).toEqual(expect.arrayContaining([oldSecond, freshSecond]));
    act(() => second.onDrawn!());
    frame();
    frame();
    expect(page.canvases()).not.toContain(oldSecond);
    expect(page.canvases()).toContain(freshSecond);
  });

  it('a moving edge registers one picture at a time, and the latest part last', () => {
    const page = mount(at(120, 600));
    const { trim, registered, lefts } = page;
    page.draw();
    for (const px of [10, 20, 30, 40]) trim(at(120 - px, 600 + px));
    expect(registered.map((reg) => reg.offsetSamples)).toEqual([11000]);
    // Both are in their place: the edge is 40 px out, they start 40 and 30 px in.
    expect(lefts()).toEqual([40, 30]);
    page.draw();
    expect(registered.map((reg) => reg.offsetSamples)).toEqual([8000]);
    page.draw();
    expect(lefts()).toEqual([0]);
  });

  it('a chunk that has no canvas in the shorter clip is given back', () => {
    const page = mount(at(0, 1500));
    const { trim, live, lefts } = page;
    page.draw();
    expect(live.size).toBe(2);
    // The old second chunk is still shown under the new first one.
    trim(at(900, 600));
    expect(lefts()).toEqual([-900, 100, 0]);
    expect([...live]).toEqual(['clip-ch0-chunk0']);
  });

  it('goes when the time is up, and the part that waits is registered then', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const page = mount(at(120, 600));
    const { trim, registered, canvases } = page;
    page.draw();
    trim(at(130, 590));
    trim(at(140, 580));
    act(() => vi.advanceTimersByTime(SPECTROGRAM_DRAW_LIMIT_MS - 1));
    expect(registered).toHaveLength(1);
    expect(canvases()).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(registered.map((reg) => reg.offsetSamples)).toEqual([13000, 14000]);
    expect(canvases()).toHaveLength(1);
  });

  it('the time is counted anew for each wait', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { trim, registered } = mount(at(120, 600));
    trim(at(130, 590)); // waits for the first picture
    act(() => vi.advanceTimersByTime(SPECTROGRAM_DRAW_LIMIT_MS / 2));
    trim(at(120, 600)); // back: nothing waits
    trim(at(140, 580));
    act(() => vi.advanceTimersByTime(SPECTROGRAM_DRAW_LIMIT_MS - 1));
    expect(registered).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(registered).toHaveLength(2);
  });

  // Only the first canvas of each picture is drawn before the next move, as the
  // worker draws what is on the screen first: the others never cover an old one.
  it.each([
    ['outward', -2],
    ['inward', 2],
  ])('a long drag %s keeps the canvases of two old pictures at most', (_what, step) => {
    const page = mount(at(2000, 6000));
    const chunks = page.canvases().length;
    page.draw();
    let most = 0;
    for (let i = 1; i <= 60; i++) {
      page.trim(at(2000 + i * step, 6000 - i * step));
      most = Math.max(most, page.canvases().length);
      act(() => page.registered.splice(0)[0]?.onDrawn!());
      frame();
      frame();
    }
    expect(most).toBeLessThanOrEqual(3 * chunks);
  });

  it.each([
    ['zoom', { length: 300 }],
    ['height', { waveHeight: 40 }],
    ['channel', { channelIndex: 1 }],
    ['clip', { clipId: 'other' }],
  ])('another %s keeps nothing and waits for nothing', (_what, more) => {
    const { trim, registered, canvases } = mount(at(120, 600));
    trim(at(120, 600), more);
    expect(registered).toHaveLength(2);
    expect(canvases()).toHaveLength(1);
  });
});
