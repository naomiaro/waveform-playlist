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
    draw: () => act(() => registered.splice(0).forEach((reg) => reg.onDrawn!())),
    canvases: () => Array.from(view.container.querySelectorAll('canvas')),
    lefts: () =>
      Array.from(view.container.querySelectorAll('canvas')).map((c) => parseFloat(c.style.left)),
  };
}

describe('SpectrogramChannel keeps the picture until the new one is drawn', () => {
  beforeEach(() => {
    (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen = () => ({});
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen;
  });

  it('under the new canvas, in its place in the audio, and no longer the worker’s', () => {
    const { trim, draw, canvases, lefts, registered, live } = mount(at(120, 600));
    const [old] = canvases();
    draw();
    trim(at(150, 570));
    expect(canvases()).toHaveLength(2);
    expect(canvases()[0]).toBe(old);
    expect(lefts()).toEqual([-30, 0]);
    expect(registered).toHaveLength(1);
    expect(live.size).toBe(1);
    const [, fresh] = canvases();
    draw();
    expect(canvases()).toEqual([fresh]);
  });

  it('a moving edge registers one picture at a time, and the latest part last', () => {
    const { trim, draw, registered, lefts } = mount(at(120, 600));
    draw();
    for (const px of [10, 20, 30, 40]) trim(at(120 - px, 600 + px));
    expect(registered.map((reg) => reg.offsetSamples)).toEqual([11000]);
    // Both are in their place: the edge is 40 px out, they start 40 and 30 px in.
    expect(lefts()).toEqual([40, 30]);
    draw();
    expect(registered.map((reg) => reg.offsetSamples)).toEqual([8000]);
    draw();
    expect(lefts()).toEqual([0]);
  });

  it('a chunk that has no canvas in the shorter clip is given back', () => {
    const { trim, draw, live, lefts } = mount(at(0, 1500));
    draw();
    expect(live.size).toBe(2);
    // The old second chunk is still shown under the new first one.
    trim(at(900, 600));
    expect(lefts()).toEqual([-900, 100, 0]);
    expect([...live]).toEqual(['clip-ch0-chunk0']);
  });

  it('goes when the time is up, and the part that waits is registered then', () => {
    vi.useFakeTimers();
    const { trim, draw, registered, canvases } = mount(at(120, 600));
    draw();
    trim(at(130, 590));
    trim(at(140, 580));
    act(() => vi.advanceTimersByTime(SPECTROGRAM_DRAW_LIMIT_MS - 1));
    expect(registered).toHaveLength(1);
    expect(canvases()).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(registered.map((reg) => reg.offsetSamples)).toEqual([13000, 14000]);
    expect(canvases()).toHaveLength(1);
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
