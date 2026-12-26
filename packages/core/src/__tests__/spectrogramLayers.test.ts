import { describe, expect, it } from 'vitest';
import { SpectrogramLayers } from '../spectrogramLayers';

interface Part {
  length: number;
  /** Where the part starts in the audio, in pixels. */
  at: number;
  zoom: number;
}

const rules = {
  compare: (a: Part, b: Part) =>
    a.zoom !== b.zoom ? 'other' : a.at === b.at && a.length === b.length ? 'same' : 'part',
  shift: (from: Part, to: Part) => from.at - to.at,
} as const;
const part = (at: number, length: number, zoom = 1): Part => ({ at, length, zoom });
const start = (at: number, length: number) => new SpectrogramLayers(part(at, length), rules);
/** Each layer as [where its part starts, its position now, its chunks]. */
const shown = (layers: SpectrogramLayers<Part>) =>
  layers.shown.map((s) => [s.layer.part.at, s.left, s.chunks]);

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
    const inFlight = start(100, 500).drawn(0, 0).show(part(110, 490));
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

  it('back at the part that is on its way, nothing waits behind it', () => {
    const inFlight = start(100, 500).drawn(0, 0).show(part(110, 490));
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
    expect(waiting.top.part.at).toBe(0);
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
  });

  it('a chunk registered again is no longer drawn', () => {
    const layers = start(0, 1500).drawn(0, 0).drawn(0, 1).registered(0, 0);
    expect(shown(layers.show(part(10, 1490)))[0]).toEqual([0, -10, [1]]);
  });

  it('an empty part has no chunks', () => {
    expect(shown(start(0, 0))).toEqual([[0, 0, []]]);
  });
});
