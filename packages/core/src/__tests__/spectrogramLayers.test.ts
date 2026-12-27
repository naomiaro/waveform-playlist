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
/** The worker was given a canvas for each chunk of the top layer, and has drawn it. */
const draw = (layers: SpectrogramLayers, ...chunks: number[]) => {
  const { id } = layers.top;
  const all = chunks.reduce((l, chunk) => l.registered(id, chunk), layers);
  return chunks.reduce((l, chunk) => l.drawn(id, chunk), all);
};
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
    const done = draw(moved, 0);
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
    const layers = draw(start(0, 2500), 0, 1); // chunk 2 is not drawn
    const moved = layers.show(part(100, 2400));
    expect(shown(moved)[0]).toEqual([0, -100, [0, 1]]);
    // The new chunk 0 (100 to 1100 of the audio) covers the old one, 0 to 1000.
    const partly = draw(moved, 0);
    expect(shown(partly)[0]).toEqual([0, -100, [1]]);
    expect(shown(draw(partly, 1))).toEqual([[100, 0, [0, 1, 2]]]);
  });

  // A 2000 px view at the clip's start (left) or end (right), and a clip of 8 chunks.
  // The worker is given the chunks on screen and draws them together, or one a while later.
  describe.each([
    ['left', 'outward', -7],
    ['left', 'inward', 7],
    ['right', 'outward', 7],
    ['right', 'inward', -7],
  ])('the %s edge moves %s, two or three chunks in view', (edge, _what, step) => {
    const at = (i: number) =>
      edge === 'left' ? part(20000 + i * step, 8000 - i * step) : part(0, 8000 + i * step);
    /** The pixels of the view that no drawn picture shows. */
    const empty = (layers: SpectrogramLayers, onScreen: ReadonlySet<string>) => {
      const from = edge === 'left' ? 0 : layers.part.length - 2000;
      const spans = layers.shown.flatMap(({ layer, left, chunks }) =>
        chunks
          .filter((chunk) => onScreen.has(`${layer.id}-${chunk}`))
          .map((chunk) => [
            left + chunk * 1000,
            left + Math.min(layer.part.length, chunk * 1000 + 1000),
          ])
      );
      const end = Math.min(from + 2000, layers.part.length);
      const isEmpty = (x: number) => !spans.some(([a, b]) => a <= x && x < b);
      return Array.from({ length: end - from }, (_, i) => from + i).filter(isEmpty).length;
    };

    it.each([
      ['together', 0],
      ['the first one move later', 1],
      ['the last one move later', -1],
    ])('drawn %s: nothing that was shown goes', (_how, late) => {
      let layers = new SpectrogramLayers(at(0));
      /** Drawn canvases; one that is not shown any more is gone for good. */
      let onScreen = new Set<string>();
      let reports: Array<[number, number]> = [];
      let most = 0;
      let lastGiven = -1;
      const change = (next: SpectrogramLayers) => {
        layers = next;
        const ids = next.shown.flatMap((s) => s.chunks.map((chunk) => `${s.layer.id}-${chunk}`));
        onScreen = new Set([...onScreen].filter((id) => ids.includes(id)));
      };
      const report = ([id, chunk]: [number, number]) => {
        if (layers.shown.some((s) => s.layer.id === id && s.chunks.includes(chunk))) {
          onScreen.add(`${id}-${chunk}`);
        }
        change(layers.drawn(id, chunk));
      };
      for (let i = 0; i <= 200; i++) {
        change(layers.show(at(i)));
        const { id, part: drawn } = layers.top;
        const from = edge === 'left' ? 0 : drawn.length - 2000;
        const chunks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
          (c) => c * 1000 < Math.min(drawn.length, from + 2000) && c * 1000 + 1000 > from
        );
        const before = reports;
        reports = [];
        if (id !== lastGiven) {
          lastGiven = id;
          for (const chunk of chunks) layers = layers.registered(id, chunk);
          const all = chunks.map((chunk): [number, number] => [id, chunk]);
          reports = late === 0 ? [] : all.splice(late === 1 ? 0 : -1, 1);
          all.forEach(report);
        }
        before.forEach(report);
        most = Math.max(most, onScreen.size);
        // What has just come free is drawn within the next two moves.
        if (i > 0) expect(empty(layers, onScreen)).toBeLessThanOrEqual(3 * Math.abs(step));
      }
      expect(most).toBeLessThanOrEqual(9);
    });
  });

  // Old and new chunks do not start at the same places, and one can come much later than its
  // neighbour: an old one then outlives many newer ones. What bounds them is their place.
  it.each(['left', 'right'])(
    'a %s edge to and fro, chunks out of order: at most two old pictures in one place, none empty',
    (edge) => {
      // The same drags each time (a linear congruential generator).
      let seed = edge === 'left' ? 1 : 2;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      let most = 0;
      for (let drag = 0; drag < 60; drag++) {
        const length = 1200 + Math.floor(random() * 1500);
        const at = (by: number) =>
          edge === 'left' ? part(5000 + by, length - by) : part(5000, length + by);
        /** The drawn chunks as [from, to] in the audio, cut at the clip's ends. */
        const drawnSpans = (layers: SpectrogramLayers, isOld: boolean) => {
          const from = layers.part.offset! / 10;
          return layers.shown
            .filter(({ layer }) => !isOld || layer !== layers.top)
            .flatMap(({ layer, left }) =>
              [...layer.drawn].map((chunk) => [
                from + Math.max(0, left + chunk * 1000),
                from +
                  Math.min(
                    layers.part.length,
                    left + layer.part.length,
                    left + chunk * 1000 + 1000
                  ),
              ])
            );
        };
        const count = (spans: number[][], x: number) =>
          spans.filter(([a, b]) => a <= x && x < b).length;
        const chunksOf = ({ length: px }: SpectrogramPart) =>
          Array.from({ length: Math.ceil(px / 1000) }, (_, i) => i);

        let layers = draw(new SpectrogramLayers(at(0)), ...chunksOf(at(0)));
        let given = layers.top.id;
        let onTheWay: Array<{ id: number; chunk: number; due: number }> = [];
        for (let move = 1; move <= 120; move++) {
          const before = drawnSpans(layers, false);
          for (const { id, chunk } of onTheWay.filter(({ due }) => due <= move)) {
            layers = layers.drawn(id, chunk);
          }
          layers = layers.show(at(Math.round((random() - 0.5) * 160)));
          const { id, part: top } = layers.top;
          onTheWay = onTheWay.filter(({ due }) => due > move);
          if (id !== given) {
            given = id;
            for (const chunk of chunksOf(top)) {
              layers = layers.registered(id, chunk);
              const isLate = random() < 0.3;
              onTheWay.push({
                id,
                chunk,
                due: move + 1 + Math.floor(random() * (isLate ? 30 : 3)),
              });
            }
          }
          const [now, old] = [drawnSpans(layers, false), drawnSpans(layers, true)];
          const from = layers.part.offset! / 10;
          for (let x = from; x < from + layers.part.length; x += 5) {
            most = Math.max(most, count(old, x));
            if (count(before, x) > 0 && count(now, x) === 0) {
              expect.fail(`drag ${drag}, move ${move}: ${x} went empty`);
            }
          }
        }
      }
      // The chunks of two pictures start at the same places when only the right edge moves.
      expect(most).toBe(edge === 'left' ? 2 : 1);
    }
  );

  it('a report for the picture before the top one counts, while its canvas is there', () => {
    const both = [0, 1].reduce(
      (l, chunk) => l.registered(1, chunk),
      draw(start(0, 1500), 0, 1).show(part(10, 1500))
    );
    const next = both.show(part(20, 1500)).drawn(1, 0);
    expect(shown(next)).toEqual([
      [0, -20, [1]],
      [10, -10, [0, 1]],
      [20, 0, [0, 1]],
    ]);
    expect(shown(next.drawn(1, 1))).toEqual([
      [10, -10, [0, 1]],
      [20, 0, [0, 1]],
    ]);
    // One picture later it can no longer come, and its canvas is gone.
    const later = draw(next, 0).show(part(30, 1500));
    expect(later.drawn(1, 1)).toBe(later);
    expect(later.registered(1, 0)).toBe(later);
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

  it('a chunk on its way takes the place of an older one that covers it', () => {
    // Inward: each new chunk lies on drawn ones of the picture before.
    const both = [0, 1].reduce(
      (l, chunk) => l.registered(1, chunk),
      draw(start(0, 1500), 0, 1).show(part(0, 1490))
    );
    const next = both.show(part(0, 1480)).drawn(1, 0);
    expect(shown(next)).toEqual([
      [0, 0, [1]],
      [0, 0, [0, 1]],
      [0, 0, [0, 1]],
    ]);
    expect(shown(next.drawn(1, 1))).toEqual([
      [0, 0, [0, 1]],
      [0, 0, [0, 1]],
    ]);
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
    const moved = draw(start(0, 1500), 0, 1).show(part(0, 900));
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
    const given = layers.registered(0, 1);
    expect(given.registered(0, 1)).toBe(given);
    expect(layers.expired(0)).toBe(layers);
  });

  it('a chunk registered again is no longer drawn', () => {
    const layers = draw(start(0, 1500), 0, 1).registered(0, 0);
    expect([...layers.top.drawn]).toEqual([1]);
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
