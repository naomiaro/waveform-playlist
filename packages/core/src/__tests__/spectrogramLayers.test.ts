import { describe, expect, it, vi } from 'vitest';
import { SpectrogramLayers } from '../spectrogramLayers';

type SpectrogramPart = SpectrogramLayers['part'];

/** Ten samples a pixel at zoom 1. */
const part = (at: number, length: number, zoom = 1): SpectrogramPart => ({
  length,
  offset: at * 10,
  duration: length * 10 * zoom,
  picture: 'clip',
});
/** A picture the worker was given its canvases of. */
const start = (at: number, length: number) =>
  new SpectrogramLayers(part(at, length)).registered(0, 0);
/** The same for a new one on top. */
const given = (layers: SpectrogramLayers) => layers.registered(layers.top.id, 0);
/** Each layer as [where its part starts, its position now, its chunks]. */
const shown = (layers: SpectrogramLayers) =>
  layers.shown.map((s) => [s.layer.part.offset! / 10, s.left, s.chunks]);

describe('SpectrogramLayers', () => {
  it('the picture that was drawn stays in place under the new one until that is drawn', () => {
    const first = start(100, 500).drawn(0, 0);
    const moved = first.show(part(150, 450));
    expect(shown(moved)).toEqual([
      [100, -50, [0]],
      [150, 0, [0]],
    ]);
    expect(moved.isWaiting).toBe(true);
    const done = moved.drawn(moved.top.id, 0);
    expect(shown(done)).toEqual([[150, 0, [0]]]);
    expect(done.isWaiting).toBe(false);
  });

  it('starts no second picture while one is on its way: the next is the latest part', () => {
    const inFlight = given(start(100, 500).drawn(0, 0).show(part(110, 490)));
    const later = inFlight.show(part(120, 480)).show(part(130, 470));
    expect(later.top).toBe(inFlight.top);
    expect(shown(later)).toEqual([
      [100, -30, [0]],
      [110, -20, [0]],
    ]);
    const next = later.drawn(later.top.id, 0);
    expect(shown(next)).toEqual([
      [110, -20, [0]],
      [130, 0, [0]],
    ]);
  });

  it('a picture the worker has no canvas of yet gives way at once, not what lies under it', () => {
    const made = start(100, 500).drawn(0, 0).show(part(110, 490));
    expect(shown(made.show(part(120, 480)))).toEqual([
      [100, -20, [0]],
      [120, 0, [0]],
    ]);
  });

  it('back at the part that is on its way, nothing waits behind it', () => {
    const inFlight = given(start(100, 500).drawn(0, 0).show(part(110, 490)));
    const back = inFlight.show(part(120, 480)).show(part(110, 490));
    const done = back.drawn(back.top.id, 0);
    expect(shown(done)).toEqual([[110, 0, [0]]]);
  });

  it('a chunk goes when what was drawn above covers it, not before', () => {
    const layers = start(0, 2500).drawn(0, 0).drawn(0, 1); // chunk 2 is not drawn
    const moved = layers.show(part(100, 2400));
    expect(shown(moved)[0]).toEqual([0, -100, [0, 1]]);
    // The new chunk 0 (100 to 1100 of the audio) covers the old one, 0 to 1000.
    const partly = moved.drawn(moved.top.id, 0);
    expect(shown(partly)[0]).toEqual([0, -100, [1]]);
    expect(shown(partly.drawn(partly.top.id, 1))).toEqual([[100, 0, [0, 1, 2]]]);
  });

  // The chunk on screen only: the others of each picture are never drawn.
  it.each([
    ['outward', -2],
    ['inward', 2],
  ])('a long drag %s keeps one old picture, whatever of it stays uncovered', (_what, step) => {
    let layers = start(2000, 8000).drawn(0, 2).drawn(0, 3);
    const counts = new Set<number>();
    for (let i = 1; i <= 300; i++) {
      layers = given(layers.show(part(2000 + i * step, 8000 - i * step)));
      counts.add(layers.shown.length);
      layers = layers.drawn(layers.top.id, 3);
    }
    expect([...counts]).toEqual([2]);
  });

  it('a picture that has another on top takes no report: its other canvases are gone', () => {
    const moved = given(start(0, 1500).drawn(0, 0).drawn(0, 1).show(part(10, 1490)));
    expect(moved.drawn(0, 1)).toBe(moved);
    const partly = moved.drawn(moved.top.id, 0);
    expect(partly.shown).toHaveLength(2);
    expect(partly.registered(0, 0)).toBe(partly);
  });

  it.each([
    [2, 2],
    [3, 1],
  ])('a width %i px off counts as the same scale only when rounding gives it', (off, kept) => {
    const layers = start(0, 500).drawn(0, 0);
    const wider = { ...part(0, 500 + off), duration: 5000 };
    expect(layers.show(wider).shown).toHaveLength(kept);
  });

  it.each([600, 700])('a part with no audio of the picture on its way waits for nothing', (at) => {
    const layers = start(100, 500).show(part(at, 500));
    expect(layers.top.part.offset).toBe(at * 10);
    expect(layers.isWaiting).toBe(false);
  });

  it('a drawn picture counts as on the screen after two frames', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback)
    );
    const seen = vi.fn();
    SpectrogramLayers.onScreen(seen);
    frames.shift()!(0);
    expect(seen).not.toHaveBeenCalled();
    frames.shift()!(0);
    expect(seen).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('does not keep what lies outside the clip', () => {
    const moved = start(0, 1500).drawn(0, 0).drawn(0, 1).show(part(0, 900));
    expect(shown(moved)[0]).toEqual([0, 0, [0]]);
  });

  it('nothing is kept at another zoom', () => {
    const zoomed = start(0, 500)
      .drawn(0, 0)
      .show(part(0, 250, 2));
    expect(shown(zoomed)).toEqual([[0, 0, [0]]]);
    expect(zoomed.top.part.length).toBe(250);
  });

  it('the first picture is replaced only once it is drawn, or its time is up', () => {
    const waiting = start(0, 500).show(part(10, 490));
    expect(waiting.isWaiting).toBe(true);
    expect(waiting.top.part.offset).toBe(0);
    const expired = waiting.expired(waiting.top.id);
    expect(shown(expired)).toEqual([[10, 0, [0]]]);
  });

  it('when its time is up, what lay under the picture goes', () => {
    const moved = start(0, 500).drawn(0, 0).show(part(10, 490));
    const expired = moved.expired(moved.top.id);
    expect(shown(expired)).toEqual([[10, 0, [0]]]);
    expect(expired.isWaiting).toBe(false);
    // The time of a picture replaced meanwhile changes nothing.
    expect(moved.expired(0)).toBe(moved);
  });

  it('is the same object when nothing changes', () => {
    const layers = start(0, 500).drawn(0, 0);
    expect(layers.show(part(0, 500))).toBe(layers);
    expect(layers.drawn(0, 0)).toBe(layers);
    expect(layers.drawn(99, 0)).toBe(layers);
    expect(layers.registered(0, 1)).toBe(layers);
    expect(layers.expired(0)).toBe(layers);
  });

  it('a chunk registered again is no longer drawn', () => {
    const layers = start(0, 1500).drawn(0, 0).drawn(0, 1).registered(0, 0);
    expect(shown(layers.show(part(10, 1490)))[0]).toEqual([0, -10, [1]]);
  });

  it('an empty part has no chunks', () => {
    expect(shown(start(0, 0))).toEqual([[0, 0, []]]);
  });

  describe('under a tempo that changes inside the clip', () => {
    /** 100 pixels a second up to second 2 of the audio, then 50. */
    const px = (at: number) => (at < 2 ? at * 100 : 200 + (at - 2) * 50);
    const tempo = (offset: number, end: number, pixels = px): SpectrogramPart => {
      const [from, to] = [Math.round(pixels(offset)), Math.round(pixels(end))];
      const segments = [
        { start: 0, end: 2 - offset, pixelStart: 0, pixelEnd: pixels(2) - from },
        { start: 2 - offset, end: end - offset, pixelStart: pixels(2) - from, pixelEnd: to - from },
      ];
      return { length: to - from, offset, duration: end - offset, segments, picture: 'clip' };
    };
    const lefts = (layers: SpectrogramLayers) => layers.shown.map((s) => s.left);

    it('stays where its audio is, whichever way the edge moves', () => {
      const layers = new SpectrogramLayers(tempo(1, 4)).registered(0, 0).drawn(0, 0);
      expect(lefts(layers.show(tempo(1.5, 4)))).toEqual([-50, 0]);
      expect(lefts(layers.show(tempo(0.5, 4)))).toEqual([50, 0]);
      expect(lefts(layers.show(tempo(1, 5)))).toEqual([0, 0]);
    });

    it('goes at once when the tempo itself is another one', () => {
      const slower = (at: number) => (at < 2 ? at * 100 : 200 + (at - 2) * 80);
      const layers = new SpectrogramLayers(tempo(1, 4)).registered(0, 0).drawn(0, 0);
      expect(lefts(layers.show(tempo(1, 4, slower)))).toEqual([0]);
    });
  });

  it.each([
    ['another picture', { ...part(100, 500), picture: 'taller' }],
    ['a part that shares nothing with it', part(700, 500)],
    ['a part without a place', { length: 480, picture: 'clip' }],
    ['nothing', part(100, 0)],
  ])('%s keeps nothing', (_what, next) => {
    const layers = start(100, 500).drawn(0, 0).show(next);
    expect(layers.shown).toHaveLength(1);
    expect(layers.top.part).toBe(next);
  });
});
