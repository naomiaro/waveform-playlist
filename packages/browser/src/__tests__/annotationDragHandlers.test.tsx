// @vitest-environment jsdom
//
// #704 close-out. Two things about dragging an annotation edge:
// - Escape restores every annotation the drag moved, not only the dragged one
//   (a linked or pushed neighbour used to stay where the drag had put it).
// - With a `preview` source the moves are published there and the store
//   changes once, on release. Without one it changes on every move.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, renderHook, act, cleanup } from '@testing-library/react';
import { startTransition, use, useEffect, useLayoutEffect, useState } from 'react';
import type { DragStartEvent, DragMoveEvent, DragEndEvent } from '@dnd-kit/abstract';
import {
  CLIP_TIME_LIMIT_SECONDS,
  CLIP_TIME_LIMIT_UNITS,
  clipTimeSeconds,
  createAnnotationStore,
  createValueSource,
  type AnnotationData,
  type AnnotationStore,
  type AnnotationStoreOptions,
} from '@waveform-playlist/core';
import { EditorEngine, createArrangement } from '@waveform-playlist/engine';
import { ArrangementContext } from '../contexts/providerContexts';
import { ClipInteractionOptions, type SnapFunction } from '../contexts/ClipInteractionContext';
import { useAnnotationDragHandlers } from '../hooks/useAnnotationDragHandlers';
import { useAnnotationsWithPreview } from '../hooks/useAnnotationsWithPreview';

// 1 px = 0.01 s
const SAMPLE_RATE = 1000;
const SAMPLES_PER_PIXEL = 10;

const annotation = (id: string, start: number, end: number): AnnotationData =>
  ({ id, start, end, lines: [id] }) as AnnotationData;

const initial = () => [annotation('a', 0, 1), annotation('b', 1, 2), annotation('c', 3, 4)];

const IDS = ['a', 'b', 'c'];

const source = (annotationIndex: number, edge: 'start' | 'end') => ({
  data: { annotationId: IDS[annotationIndex], edge },
});

const startEvent = (annotationIndex: number, edge: 'start' | 'end') =>
  ({ operation: { source: source(annotationIndex, edge) } }) as unknown as DragStartEvent;

const moveEvent = (annotationIndex: number, edge: 'start' | 'end', px: number) =>
  ({
    operation: {
      source: source(annotationIndex, edge),
      position: { initial: { x: 100 }, current: { x: 100 } },
    },
    to: { x: 100 + px, y: 0 },
  }) as unknown as DragMoveEvent;

const endEvent = (canceled: boolean) => ({ operation: {}, canceled }) as unknown as DragEndEvent;

function setup(options: { preview?: boolean } = {}) {
  const preview = createValueSource<AnnotationData[] | null>(null);
  // The store owns the annotations (#867); `storeChanges` counts its changes.
  const store = createAnnotationStore(initial());
  const storeChanges = vi.fn();
  store.subscribe(storeChanges);
  const view = renderHook(() =>
    useAnnotationDragHandlers({
      store,
      samplesPerPixel: SAMPLES_PER_PIXEL,
      sampleRate: SAMPLE_RATE,
      duration: 10,
      linkEndpoints: true,
      preview: options.preview ? preview : undefined,
    })
  );
  const run = (fn: (handlers: typeof view.result.current) => void) => {
    act(() => fn(view.result.current));
    view.rerender();
  };
  return {
    run,
    storeChanges,
    preview,
    current: () => store.getAnnotations(),
    unmount: view.unmount,
  };
}

const times = (list: readonly AnnotationData[]) => list.map((a) => [a.start, a.end]);

describe('useAnnotationDragHandlers: a change of the tempo during a drag (#1099)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function mount(hasPreview: boolean, options?: AnnotationStoreOptions) {
    const preview = createValueSource<AnnotationData[] | null>(null);
    const store = createAnnotationStore(initial(), options);
    const arrangement = createArrangement();
    const engine = new EditorEngine({ arrangement });
    const { result } = renderHook(
      () =>
        useAnnotationDragHandlers({
          store,
          samplesPerPixel: SAMPLES_PER_PIXEL,
          sampleRate: SAMPLE_RATE,
          duration: 10,
          linkEndpoints: true,
          preview: hasPreview ? preview : undefined,
        }),
      {
        wrapper: ({ children }) => (
          <ArrangementContext value={arrangement}>{children}</ArrangementContext>
        ),
      }
    );
    const drag = (px: number) => act(() => result.current.onDragMove(moveEvent(0, 'end', px)));
    act(() => result.current.onDragStart(startEvent(0, 'end')));
    drag(30);
    return {
      store,
      arrangement,
      engine,
      drag,
      end: () => act(() => result.current.onDragEnd(endEvent(false))),
      drawn: () => times(preview.source.getSnapshot() ?? store.getAnnotations()),
    };
  }
  const BEFORE = times(initial());

  it.each([true, false])('cancels it, as in <daw-editor> (preview: %s)', (hasPreview) => {
    const { engine, drag, end, drawn } = mount(hasPreview);
    expect(drawn()[0]).toEqual([0, 1.3]);
    act(() => engine.setTempo(90));
    expect(drawn()).toEqual(BEFORE);
    drag(50);
    end();
    expect(drawn()).toEqual(BEFORE);
  });

  it.each([
    ['a tempo', { tempos: [{ tick: 0, bpm: 90 }], meters: [] }],
    ['a time signature', { tempos: [], meters: [{ tick: 0, numerator: 3, denominator: 4 }] }],
  ])('%s set on the arrangement cancels it too', (_name, time) => {
    const { arrangement, drawn } = mount(true);
    act(() => arrangement.setMusicalTime(time));
    expect(drawn()).toEqual(BEFORE);
  });

  it('an edit of the tracks is none: the drag goes on', () => {
    const { engine, end, drawn } = mount(true);
    act(() => engine.setTracks([]));
    end();
    expect(drawn()[0]).toEqual([0, 1.3]);
  });

  it('writes nothing over an edit the app made during a drag with a preview', () => {
    const { store, engine } = mount(true);
    act(() => store.update((list) => list.map((a, i) => (i === 0 ? { ...a, end: 0.5 } : a))));
    act(() => engine.setTempo(90));
    expect(times(store.getAnnotations())[0]).toEqual([0, 0.5]);
  });

  it("a rule of the app that throws ends the drag, and the arrangement warns: the tempo's caller hears nothing", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let isBroken = false;
    const { engine, store, drag } = mount(false, {
      beforeChange: (next) => {
        if (isBroken) throw new Error('rule');
        return next;
      },
    });
    isBroken = true;
    expect(() => act(() => engine.setTempo(90))).not.toThrow();
    expect(engine.getState().bpm).toBe(90);
    expect(warn.mock.calls).toEqual([
      ['[waveform-playlist] Error in an arrangement subscriber:', new Error('rule')],
    ]);
    isBroken = false;
    const left = store.getAnnotations();
    drag(50);
    expect(store.getAnnotations()).toBe(left);
  });
});

describe("useAnnotationDragHandlers: the view's snap (#1287)", () => {
  afterEach(() => cleanup());

  /** An annotation from 1 to 2 s, with the snap of the view above the hook. */
  function mount(initial?: SnapFunction) {
    const store = createAnnotationStore([annotation('a', 1, 2)]);
    const view = { snap: initial };
    const { result, rerender } = renderHook(
      () =>
        useAnnotationDragHandlers({
          store,
          samplesPerPixel: SAMPLES_PER_PIXEL,
          sampleRate: SAMPLE_RATE,
          duration: 10,
          linkEndpoints: false,
        }),
      {
        wrapper: ({ children }) => (
          <ClipInteractionOptions snap={view.snap}>{children}</ClipInteractionOptions>
        ),
      }
    );
    return {
      start: (edge: 'start' | 'end') => act(() => result.current.onDragStart(startEvent(0, edge))),
      move: (edge: 'start' | 'end', px: number) => {
        act(() => result.current.onDragMove(moveEvent(0, edge, px)));
        return times(store.getAnnotations());
      },
      setSnap: (snap: SnapFunction) => {
        view.snap = snap;
        rerender();
      },
    };
  }
  const drag = (edge: 'start' | 'end', px: number, snap?: SnapFunction) => {
    const { start, move } = mount(snap);
    start(edge);
    return move(edge, px);
  };
  const toHalfSeconds = (position: number) => Math.round(position / 500) * 500;
  const toSeconds = (position: number) => Math.round(position / 1000) * 1000;

  it('an edge lands where the snap puts its position on the timeline', () => {
    expect(drag('end', 63, toHalfSeconds)).toEqual([[1, 2.5]]);
    expect(drag('start', -37, toHalfSeconds)).toEqual([[0.5, 2]]);
  });

  it('an edge off the grid stays there while the pointer is at its press, also out and back (#1264)', () => {
    const { start, move } = mount((position) => Math.round(position / 300) * 300);
    start('end');
    expect(move('end', 0)).toEqual([[1, 2]]);
    expect(move('end', 20)).toEqual([[1, 2.1]]);
    expect(move('end', 0)).toEqual([[1, 2]]);
  });

  it('a snap that changes during the drag applies to its next move', () => {
    const { start, move, setSnap } = mount(toHalfSeconds);
    start('end');
    expect(move('end', 63)).toEqual([[1, 2.5]]);
    setSnap(toSeconds);
    expect(move('end', 63)).toEqual([[1, 3]]);
  });

  it.each([
    ['no snap', undefined],
    ['a function that answers no number', () => NaN],
  ])('%s: it follows the pointer', (_name, snap) => {
    expect(drag('end', 63, snap)[0][1]).toBeCloseTo(2.63, 9);
  });
});

describe('useAnnotationDragHandlers', () => {
  afterEach(() => cleanup());

  describe('without a preview source', () => {
    it('reports every move', () => {
      const { run, storeChanges, current } = setup();

      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));

      expect(storeChanges).toHaveBeenCalledTimes(2);
      // The linked neighbour's start follows the dragged end.
      expect(times(current())).toEqual([
        [0, 1.5],
        [1.5, 2],
        [3, 4],
      ]);
    });

    it('Escape restores every annotation the drag moved', () => {
      const { run, current } = setup();
      const before = current();

      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      expect(current()[1].start).toBe(1.5);
      run((h) => h.onDragEnd(endEvent(true)));

      expect(times(current())).toEqual(times(before));
    });

    // #747: with linked endpoints, an edge dragged into a separated
    // neighbour picks it up and carries it along. That needs each move to be
    // applied to the result of the previous one.
    it('an edge dragged into a separated neighbour carries it along', () => {
      const { run, current } = setup();

      // c starts at 3; b ends at 2.
      run((h) => h.onDragStart(startEvent(1, 'end')));
      for (let px = 10; px <= 130; px += 10) {
        run((h) => h.onDragMove(moveEvent(1, 'end', px)));
      }

      expect(current()[1].end).toBeCloseTo(3.3, 5);
      expect(current()[2].start).toBe(current()[1].end);
    });

    // #748: the carried neighbour stops at its minimum duration and the dragged
    // edge stops with it; back again, both follow the pointer.
    it("a linked edge stops at the neighbour's minimum and follows the pointer back", () => {
      const { run, current } = setup();

      run((h) => h.onDragStart(startEvent(0, 'end')));
      for (let px = 10; px <= 200; px += 10) {
        run((h) => h.onDragMove(moveEvent(0, 'end', px)));
        const [a, b] = current();
        expect(b.start).toBe(a.end);
        expect(b.end - b.start).toBeGreaterThanOrEqual(0.1 - 1e-9);
      }
      expect(current()[0].end).toBeCloseTo(1.9, 9);
      expect(current()[2]).toEqual(annotation('c', 3, 4));

      for (let px = 190; px >= 50; px -= 10) {
        run((h) => h.onDragMove(moveEvent(0, 'end', px)));
      }
      run((h) => h.onDragEnd(endEvent(false)));
      expect(times(current())).toEqual([
        [0, 1.5],
        [1.5, 2],
        [3, 4],
      ]);
    });

    it('a release keeps what the moves reported and reports nothing more', () => {
      const { run, storeChanges, current } = setup();

      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      run((h) => h.onDragEnd(endEvent(false)));

      expect(storeChanges).toHaveBeenCalledTimes(1);
      expect(current()[0].end).toBe(1.5);
    });
  });

  describe('with a preview source', () => {
    it('publishes moves to the preview and reports once, on release', () => {
      const { run, storeChanges, preview, current } = setup({ preview: true });
      const before = current();

      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));

      expect(storeChanges).not.toHaveBeenCalled();
      expect(current()).toBe(before);
      expect(times(preview.source.getSnapshot()!)).toEqual([
        [0, 1.5],
        [1.5, 2],
        [3, 4],
      ]);

      run((h) => h.onDragEnd(endEvent(false)));

      expect(storeChanges).toHaveBeenCalledTimes(1);
      expect(times(current())).toEqual([
        [0, 1.5],
        [1.5, 2],
        [3, 4],
      ]);
      expect(preview.source.getSnapshot()).toBeNull();
    });

    it('an edge dragged into a separated neighbour carries it along', () => {
      const { run, preview } = setup({ preview: true });

      run((h) => h.onDragStart(startEvent(1, 'end')));
      for (let px = 10; px <= 130; px += 10) {
        run((h) => h.onDragMove(moveEvent(1, 'end', px)));
      }

      const previewed = preview.source.getSnapshot()!;
      expect(previewed[1].end).toBeCloseTo(3.3, 5);
      expect(previewed[2].start).toBe(previewed[1].end);
    });

    it('Escape drops the preview and reports nothing', () => {
      const { run, storeChanges, preview, current } = setup({ preview: true });
      const before = current();

      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      run((h) => h.onDragEnd(endEvent(true)));

      expect(storeChanges).not.toHaveBeenCalled();
      expect(current()).toBe(before);
      expect(preview.source.getSnapshot()).toBeNull();
    });

    // #855: what the release's `flushSync` is for. dnd-kit calls `onDragEnd`
    // inside `startTransition`, so the list this row keeps in state changes in
    // a transition update, while the cleared preview is drawn at once. The
    // built-in boxes keep no such copy (annotationStoreDrag.test.tsx).
    it('a release shows no old bounds in a row that keeps the list in state', () => {
      const store = createAnnotationStore(initial());
      const preview = createValueSource<AnnotationData[] | null>(null);
      const drawn: number[][][] = [];
      const { result } = renderHook(() => {
        const [list, setList] = useState(() => store.getAnnotations());
        useEffect(() => store.subscribe(() => setList(store.getAnnotations())), []);
        const shown = times(useAnnotationsWithPreview(list, preview));
        useLayoutEffect(() => {
          drawn.push(shown);
        });
        return useAnnotationDragHandlers({
          store,
          samplesPerPixel: SAMPLES_PER_PIXEL,
          sampleRate: SAMPLE_RATE,
          duration: 10,
          linkEndpoints: true,
          preview,
        });
      });
      act(() => result.current.onDragStart(startEvent(0, 'end')));
      act(() => startTransition(() => result.current.onDragMove(moveEvent(0, 'end', 50))));
      const dragged = [
        [0, 1.5],
        [1.5, 2],
        [3, 4],
      ];
      expect(drawn[drawn.length - 1]).toEqual(dragged);
      drawn.length = 0;

      act(() => startTransition(() => result.current.onDragEnd(endEvent(false))));

      expect(drawn).toEqual([dragged]);
      expect(preview.source.getSnapshot()).toBeNull();
    });

    it('a press and release without a move reports nothing', () => {
      const { run, storeChanges, preview } = setup({ preview: true });

      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 0)));
      expect(preview.source.getSnapshot()).toBeNull();
      run((h) => h.onDragEnd(endEvent(false)));

      expect(storeChanges).not.toHaveBeenCalled();
      expect(preview.source.getSnapshot()).toBeNull();
    });

    it('a drag whose component unmounts does not leave its preview behind', () => {
      const { run, preview, unmount } = setup({ preview: true });

      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      expect(preview.source.getSnapshot()).not.toBeNull();
      unmount();

      expect(preview.source.getSnapshot()).toBeNull();
    });

    it('keeps the same handlers for the whole drag', () => {
      const { run, preview } = setup({ preview: true });
      let first: unknown;
      let last: unknown;

      run((h) => {
        first = h.onDragMove;
        h.onDragStart(startEvent(0, 'end'));
      });
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      run((h) => {
        last = h.onDragMove;
      });

      expect(preview.source.getSnapshot()).not.toBeNull();
      expect(last).toBe(first);
    });
  });

  // #867: with a store, a drag writes only what it moved, by id, onto the
  // store's list as it is at the time of the write.
  describe('with a store', () => {
    function setupStore(
      options: { preview?: boolean; store?: AnnotationStoreOptions; list?: AnnotationData[] } = {}
    ) {
      const preview = createValueSource<AnnotationData[] | null>(null);
      const store: AnnotationStore = createAnnotationStore(
        options.list ?? initial(),
        options.store
      );
      const view = renderHook(() =>
        useAnnotationDragHandlers({
          store,
          samplesPerPixel: SAMPLES_PER_PIXEL,
          sampleRate: SAMPLE_RATE,
          duration: 10,
          linkEndpoints: true,
          preview: options.preview ? preview : undefined,
        })
      );
      const run = (fn: (handlers: typeof view.result.current) => void) => {
        act(() => fn(view.result.current));
      };
      return { run, store, preview };
    }

    it("an end stops at the hook's `duration`", () => {
      const { run, store } = setupStore({ list: [annotation('a', 0, 1)] });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 5000)));
      expect(store.getAnnotations()[0].end).toBe(10);
    });

    const extra = annotation('x', 8, 9);
    const ids = (list: readonly AnnotationData[]) => list.map((a) => a.id);

    // #960: a write the rules of a list refuse changes nothing and warns.
    it('Escape over an annotation the app added where the edge was writes nothing and warns', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { run, store } = setupStore();
      run((h) => h.onDragStart(startEvent(2, 'start')));
      run((h) => h.onDragMove(moveEvent(2, 'start', 50))); // c starts at 3.5
      store.update((c) => [...c, annotation('x', 3, 3.4)]);
      expect(() => run((h) => h.onDragEnd(endEvent(true)))).not.toThrow();
      expect(times(store.getAnnotations())).toEqual([
        [0, 1],
        [1, 2],
        [3, 3.4],
        [3.5, 4],
      ]);
      expect(warn.mock.calls.map((c) => c[0])).toEqual([
        '[waveform-playlist] annotations "x" (3–3.4) and "c" (3–4) overlap; annotations may touch ' +
          'but not overlap. The change is refused.',
      ]);
      warn.mockRestore();
    });

    it('a release over an annotation the app added under the preview writes nothing and warns', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { run, store, preview } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(2, 'start')));
      run((h) => h.onDragMove(moveEvent(2, 'start', -50))); // the preview starts c at 2.5
      store.update((c) => [...c, annotation('x', 2.6, 2.9)]);
      expect(() => run((h) => h.onDragEnd(endEvent(false)))).not.toThrow();
      expect(times(store.getAnnotations())).toEqual([
        [0, 1],
        [1, 2],
        [2.6, 2.9],
        [3, 4],
      ]);
      expect(preview.source.getSnapshot()).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('a release keeps an annotation added during the drag', () => {
      const { run, store, preview } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(2, 'start')));
      run((h) => h.onDragMove(moveEvent(2, 'start', 20)));
      store.update((c) => [...c, extra]);
      run((h) => h.onDragEnd(endEvent(false)));

      expect(ids(store.getAnnotations())).toEqual(['a', 'b', 'c', 'x']);
      expect(store.getAnnotations()[2].start).toBeCloseTo(3.2, 5);
      expect(preview.source.getSnapshot()).toBeNull();
    });

    // Maintainer, 2026-11-24: the drag is drawn over the store's current
    // list, so a change made elsewhere during the drag shows at once.
    it('the preview shows an annotation added during the drag at once, without another move', () => {
      const { run, store, preview } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(2, 'start')));
      run((h) => h.onDragMove(moveEvent(2, 'start', 20)));
      act(() => {
        store.update((c) => [...c, extra]);
      });

      const shown = preview.source.getSnapshot()!;
      expect(ids(shown)).toEqual(['a', 'b', 'c', 'x']);
      expect(shown[2].start).toBeCloseTo(3.2, 5);
    });

    it('the preview keeps a text change made during the drag, with the moved bounds', () => {
      const { run, store, preview } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      act(() => {
        store.update((c) => c.map((a) => (a.id === 'b' ? { ...a, lines: ['edited'] } : a)));
      });
      run((h) => h.onDragMove(moveEvent(0, 'end', 60)));

      const shown = preview.source.getSnapshot()!;
      expect(shown[1].lines).toEqual(['edited']);
      expect(shown[0].end).toBeCloseTo(1.6, 5);
      expect(shown[1].start).toBeCloseTo(1.6, 5);
    });

    // An insert before the dragged annotation shifts its row: the box draws
    // with the new index, and dnd-kit hands that index to the next move.
    it('an insert before the dragged annotation does not send the next move to another one', () => {
      const { run, store, preview } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(2, 'start')));
      run((h) => h.onDragMove(moveEvent(2, 'start', 20)));
      act(() => {
        // In the gap between b and c: annotations do not overlap (#960).
        store.update((c) => [annotation('first', 2, 2.5), ...c]);
      });
      // c is now at index 3 of what is drawn.
      run((h) => h.onDragMove(moveEvent(3, 'start', 30)));
      run((h) => h.onDragEnd(endEvent(false)));

      const byId = Object.fromEntries(store.getAnnotations().map((a) => [a.id, a]));
      expect(byId.c.start).toBeCloseTo(3.3, 5);
      expect(byId.b.start).toBe(1);
      expect(byId.b.end).toBe(2);
      expect(byId.first.start).toBe(2);
      expect(preview.source.getSnapshot()).toBeNull();
    });

    it('a beforeChange that throws on release still clears the preview', () => {
      const { run, preview } = setupStore({
        preview: true,
        store: {
          beforeChange: () => {
            throw new Error('rule failed');
          },
        },
      });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      expect(() => run((h) => h.onDragEnd(endEvent(false)))).toThrow('rule failed');
      expect(preview.source.getSnapshot()).toBeNull();
    });

    it('a store change after the drag ended publishes no preview', () => {
      const { run, store, preview } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      run((h) => h.onDragEnd(endEvent(false)));
      act(() => {
        store.update((c) => [...c, extra]);
      });
      expect(preview.source.getSnapshot()).toBeNull();
    });

    it('a carried neighbour is written by id and keeps a text change made during the drag', () => {
      const { run, store } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      store.update((c) => c.map((a) => (a.id === 'b' ? { ...a, lines: ['edited'] } : a)));
      run((h) => h.onDragEnd(endEvent(false)));

      const [a, b] = store.getAnnotations();
      expect(a.end).toBeCloseTo(1.5, 5);
      expect(b.start).toBeCloseTo(1.5, 5);
      expect(b.lines).toEqual(['edited']);
    });

    it('a release does nothing when the dragged annotation was removed', () => {
      const { run, store } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      store.update((c) => c.filter((a) => a.id !== 'a'));
      const before = store.getAnnotations();
      const listener = vi.fn();
      store.subscribe(listener);
      run((h) => h.onDragEnd(endEvent(false)));

      expect(store.getAnnotations()).toBe(before);
      expect(listener).not.toHaveBeenCalled();
    });

    it('Escape with a preview leaves the store as it was', () => {
      const { run, store, preview } = setupStore({ preview: true });
      const before = store.getAnnotations();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      run((h) => h.onDragEnd(endEvent(true)));

      expect(store.getAnnotations()).toBe(before);
      expect(preview.source.getSnapshot()).toBeNull();
    });

    describe.each([true, false])(
      'the app changes the times of the dragged annotation (preview %s): the drag ends, what the app wrote stays (#1099)',
      (withPreview) => {
        const put = (fields: Partial<AnnotationData>) => (c: readonly AnnotationData[]) =>
          c.map((a) => (a.id === 'a' ? { ...a, ...fields } : a));
        const toTicks = (c: readonly AnnotationData[]) =>
          c.map((a) => ({ ...a, startTick: a.start * 960, endTick: a.end * 960 }));

        it.each<[string, (c: readonly AnnotationData[]) => readonly AnnotationData[]]>([
          ['its dragged edge', put({ end: 0.7 })],
          ['its other edge', put({ start: 0.2 })],
          ['a lone tick', put({ startTick: 0 })],
          ['the list to ticks', toTicks],
        ])('%s', (_, change) => {
          const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
          for (const canceled of [true, false]) {
            const { run, store, preview } = setupStore({ preview: withPreview });
            run((h) => h.onDragStart(startEvent(0, 'end')));
            run((h) => h.onDragMove(moveEvent(0, 'end', -20))); // a ends at 0.8
            act(() => store.update(change));
            const written = store.getAnnotations();
            expect(preview.source.getSnapshot()).toBeNull();
            run((h) => h.onDragMove(moveEvent(0, 'end', -40)));
            expect(preview.source.getSnapshot()).toBeNull();
            run((h) => h.onDragEnd(endEvent(canceled)));
            expect(store.getAnnotations()).toBe(written);
          }
          expect(warn).not.toHaveBeenCalled();
          warn.mockRestore();
        });

        it('before the first move', () => {
          const { run, store } = setupStore({ preview: withPreview });
          run((h) => h.onDragStart(startEvent(0, 'end')));
          act(() => store.update(put({ start: 0.2 })));
          const written = store.getAnnotations();
          run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
          run((h) => h.onDragEnd(endEvent(false)));
          expect(store.getAnnotations()).toBe(written);
        });
      }
    );

    describe("without a preview, the store's answer to a move is no change by the app", () => {
      it('beforeChange stops the edges: the drag goes on, and Escape puts all back', () => {
        const { run, store } = setupStore({
          store: {
            beforeChange: (next) =>
              next.map((a) => {
                if (a.id === 'a') return { ...a, end: Math.min(a.end, 1.4) };
                return a.id === 'b' ? { ...a, start: Math.min(a.start, 1.4) } : a;
              }),
          },
        });
        run((h) => h.onDragStart(startEvent(0, 'end')));
        run((h) => h.onDragMove(moveEvent(0, 'end', 60)));
        expect(times(store.getAnnotations()).slice(0, 2)).toEqual([
          [0, 1.4],
          [1.4, 2],
        ]);
        run((h) => h.onDragMove(moveEvent(0, 'end', 20)));
        expect(times(store.getAnnotations()).slice(0, 2)).toEqual([
          [0, 1.2],
          [1.2, 2],
        ]);
        run((h) => h.onDragMove(moveEvent(0, 'end', 70)));
        run((h) => h.onDragEnd(endEvent(true)));
        expect(times(store.getAnnotations())).toEqual(times(initial()));
      });

      it('a beforeChange that throws leaves the drag where it was', () => {
        let throws = false;
        const { run, store } = setupStore({
          store: {
            beforeChange: (next) => {
              if (throws) throw new Error('no');
              return next;
            },
          },
        });
        run((h) => h.onDragStart(startEvent(0, 'end')));
        run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
        throws = true;
        expect(() => run((h) => h.onDragMove(moveEvent(0, 'end', 60)))).toThrow('no');
        throws = false;
        // Not taken for the drag's own write: this ends the drag, though the end comes back.
        for (const end of [1.1, 1.5]) {
          act(() => store.update((c) => c.map((a) => (a.id === 'a' ? { ...a, end } : a))));
        }
        const written = store.getAnnotations();
        run((h) => h.onDragMove(moveEvent(0, 'end', 70)));
        expect(store.getAnnotations()).toBe(written);
      });
    });

    it('a drag warns once, however many of its writes are refused', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      // A store of the app's own that checks nothing, and holds an overlap.
      let list: readonly AnnotationData[] = [...initial(), annotation('d', 3.5, 5)];
      const before = list;
      const store: AnnotationStore = {
        getAnnotations: () => list,
        subscribe: () => () => {},
        set: () => {},
        update: (fn) => {
          list = fn(list);
        },
      };
      const { result } = renderHook(() =>
        useAnnotationDragHandlers({
          store,
          samplesPerPixel: SAMPLES_PER_PIXEL,
          sampleRate: SAMPLE_RATE,
          duration: 10,
          linkEndpoints: true,
        })
      );
      act(() => result.current.onDragStart(startEvent(0, 'end')));
      for (const px of [60, 70, 80]) act(() => result.current.onDragMove(moveEvent(0, 'end', px)));
      expect(warn).toHaveBeenCalledTimes(1);
      expect(list).toBe(before);
      warn.mockRestore();
    });

    it.each([false, true])(
      'a carried neighbour the app moves during the drag stays where the app put it (preview %s)',
      (withPreview) => {
        const { run, store } = setupStore({ preview: withPreview });
        run((h) => h.onDragStart(startEvent(0, 'end')));
        run((h) => h.onDragMove(moveEvent(0, 'end', 50))); // b is carried to 1.5
        store.update((c) => c.map((a) => (a.id === 'b' ? { ...a, start: 6, end: 7 } : a)));
        run((h) => h.onDragMove(moveEvent(0, 'end', 60)));
        run((h) => h.onDragEnd(endEvent(withPreview ? false : true)));
        const b = store.getAnnotations().find((a) => a.id === 'b');
        expect(b).toMatchObject({ start: 6, end: 7 });
        const a = store.getAnnotations().find((x) => x.id === 'a');
        if (withPreview) expect(a?.end).toBeCloseTo(1.6, 5);
        else expect(a).toMatchObject({ start: 0, end: 1 });
      }
    );

    const moveB = (store: AnnotationStore, start: number, end: number) =>
      store.update((c) => c.map((a) => (a.id === 'b' ? { ...a, start, end } : a)));
    const byId = (store: AnnotationStore, id: string) =>
      store.getAnnotations().find((a) => a.id === id);

    it('the move after the app moved a carried neighbour lands at once, with no warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { run, store } = setupStore();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50))); // b is carried to 1.5
      moveB(store, 6, 7);
      run((h) => h.onDragMove(moveEvent(0, 'end', 60)));
      expect(byId(store, 'a')?.end).toBeCloseTo(1.6, 5);
      expect(byId(store, 'b')).toMatchObject({ start: 6, end: 7 });
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('Escape leaves a carried neighbour the app moved after the last move where the app put it', () => {
      const { run, store } = setupStore();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      moveB(store, 6, 7);
      run((h) => h.onDragEnd(endEvent(true)));
      expect(byId(store, 'a')).toMatchObject({ start: 0, end: 1 });
      expect(byId(store, 'b')).toMatchObject({ start: 6, end: 7 });
    });

    it.each([false, true])(
      'a neighbour the app moved stays there when the pointer is back at its press (preview %s)',
      (preview) => {
        const { run, store } = setupStore({ preview });
        run((h) => h.onDragStart(startEvent(0, 'end')));
        run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
        moveB(store, 8, 9);
        run((h) => h.onDragMove(moveEvent(0, 'end', 0)));
        run((h) => h.onDragEnd(endEvent(false)));
        expect(byId(store, 'a')).toMatchObject({ start: 0, end: 1 });
        expect(byId(store, 'b')).toMatchObject({ start: 8, end: 9 });
      }
    );

    it('Escape puts a neighbour the app moved before the drag carried it where the app put it', () => {
      const { run, store } = setupStore();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      moveB(store, 1.2, 2);
      run((h) => h.onDragMove(moveEvent(0, 'end', 20)));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      expect(byId(store, 'b')?.start).toBeCloseTo(1.5, 5);
      run((h) => h.onDragEnd(endEvent(true)));
      expect(byId(store, 'b')).toMatchObject({ start: 1.2, end: 2 });
    });

    it('Escape puts back the edge the drag moved of a neighbour whose other edge the app changed', () => {
      const { run, store } = setupStore();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      moveB(store, 1.5, 2.5); // its end only: 1.5 is where the drag has it
      run((h) => h.onDragEnd(endEvent(true)));
      expect(byId(store, 'a')).toMatchObject({ start: 0, end: 1 });
      expect(byId(store, 'b')).toMatchObject({ start: 1, end: 2.5 });
    });

    it('Escape leaves the edge the app moved of a neighbour the drag carried by it', () => {
      const { run, store } = setupStore();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      moveB(store, 1.7, 2); // its start only
      run((h) => h.onDragEnd(endEvent(true)));
      expect(byId(store, 'a')).toMatchObject({ start: 0, end: 1 });
      expect(byId(store, 'b')).toMatchObject({ start: 1.7, end: 2 });
    });

    it('an edge the app changes twice during the drag keeps its last value at the release', () => {
      const { run, store } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      moveB(store, 1, 2.5);
      run((h) => h.onDragMove(moveEvent(0, 'end', 60)));
      moveB(store, 1, 2);
      run((h) => h.onDragEnd(endEvent(false)));
      expect(byId(store, 'b')?.start).toBeCloseTo(1.6, 5);
      expect(byId(store, 'b')?.end).toBe(2);
    });

    it('the preview release lands when the app changed the other edge of a carried neighbour', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { run, store } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      moveB(store, 1, 2.5);
      run((h) => h.onDragEnd(endEvent(false)));
      expect(warn).not.toHaveBeenCalled();
      expect(byId(store, 'a')?.end).toBeCloseTo(1.5, 5);
      expect(byId(store, 'b')).toMatchObject({ start: 1.5, end: 2.5 });
      warn.mockRestore();
    });

    it('the preview release leaves a carried neighbour the app moved after the last move where the app put it', () => {
      const { run, store } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      moveB(store, 6, 7);
      run((h) => h.onDragEnd(endEvent(false)));
      expect(byId(store, 'a')?.end).toBeCloseTo(1.5, 5);
      expect(byId(store, 'b')).toMatchObject({ start: 6, end: 7 });
    });

    it('a tick-based annotation shows no preview outside a provider: the drag does not start, one warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ticks = [
        { ...annotation('a', 0, 1), startTick: 0, endTick: 960 },
        { ...annotation('b', 2, 3), startTick: 1920, endTick: 2880 },
      ];
      const { run, store, preview } = setupStore({ list: ticks, preview: true });
      const before = store.getAnnotations();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      expect(preview.source.getSnapshot()).toBeNull();
      run((h) => h.onDragEnd(endEvent(false)));
      expect(store.getAnnotations()).toBe(before);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('a tick-based annotation is not dragged outside a provider: one warning, and the store keeps its list', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ticks = [
        { ...annotation('a', 0, 1), startTick: 0, endTick: 960 },
        { ...annotation('b', 2, 3), startTick: 1920, endTick: 2880 },
      ];
      const { run, store } = setupStore({ list: ticks });
      const before = store.getAnnotations();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      run((h) => h.onDragEnd(endEvent(false)));
      expect(store.getAnnotations()).toBe(before);
      expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
        '[waveform-playlist] annotation "a" is tick-based, and there is no tempo to move its ticks ' +
          'by: that needs a WebAudioProvider whose engine is ready. The change is refused.',
      ]);
      warn.mockRestore();
    });

    it('without a preview, each move is written and Escape writes the start bounds back by id', () => {
      const { run, store } = setupStore();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      expect(store.getAnnotations()[0].end).toBeCloseTo(1.5, 5);
      store.update((c) => [...c, extra]);
      run((h) => h.onDragEnd(endEvent(true)));

      expect(times(store.getAnnotations())).toEqual([
        [0, 1],
        [1, 2],
        [3, 4],
        [8, 9],
      ]);
    });

    it('an edge dragged into a separated neighbour carries it along', () => {
      const { run, store } = setupStore({ preview: true });
      run((h) => h.onDragStart(startEvent(1, 'end')));
      for (let px = 10; px <= 130; px += 10) {
        run((h) => h.onDragMove(moveEvent(1, 'end', px)));
      }
      run((h) => h.onDragEnd(endEvent(false)));

      const list = store.getAnnotations();
      expect(list[1].end).toBeCloseTo(3.3, 5);
      expect(list[2].start).toBe(list[1].end);
    });

    it('a release that beforeChange refuses leaves the store and clears the preview', () => {
      const { run, store, preview } = setupStore({
        preview: true,
        store: { beforeChange: (_next, current) => current },
      });
      const before = store.getAnnotations();
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 50)));
      run((h) => h.onDragEnd(endEvent(false)));

      expect(store.getAnnotations()).toBe(before);
      expect(preview.source.getSnapshot()).toBeNull();
    });
  });

  // PR review, round 1 (#867).
  describe('with a store, review round 1', () => {
    const ids = (list: readonly AnnotationData[]) => list.map((a) => a.id);

    function mountWith(
      store: AnnotationStore,
      preview?: ReturnType<typeof createValueSource<AnnotationData[] | null>>
    ) {
      const view = renderHook(
        ({ current }: { current: AnnotationStore }) =>
          useAnnotationDragHandlers({
            store: current,
            samplesPerPixel: SAMPLES_PER_PIXEL,
            sampleRate: SAMPLE_RATE,
            duration: 10,
            linkEndpoints: true,
            preview,
          }),
        { initialProps: { current: store } }
      );
      const run = (fn: (handlers: typeof view.result.current) => void) => {
        act(() => fn(view.result.current));
      };
      const swap = (next: AnnotationStore) => view.rerender({ current: next });
      return { run, swap, unmount: view.unmount };
    }

    it('without a preview, an edge dragged out and back ends where it started', () => {
      const store = createAnnotationStore(initial());
      const { run } = mountWith(store);
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
      run((h) => h.onDragMove(moveEvent(0, 'end', 0)));
      expect(store.getAnnotations()[0].end).toBe(1);
      expect(store.getAnnotations()[1].start).toBe(1);
    });

    it('without a preview, Escape after a move back still restores every edge', () => {
      const store = createAnnotationStore(initial());
      const { run } = mountWith(store);
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
      // Back to where the edge started: the edge and its carried neighbour
      // must still be restored by Escape.
      run((h) => h.onDragMove(moveEvent(0, 'end', 0)));
      run((h) => h.onDragMove(moveEvent(0, 'end', 20)));
      run((h) => h.onDragMove(moveEvent(0, 'end', 0)));
      run((h) => h.onDragEnd(endEvent(true)));
      expect(times(store.getAnnotations())).toEqual(times(initial()));
    });

    it('a store swapped during a drag (preview): the release writes nothing to the new store', () => {
      const first = createAnnotationStore(initial());
      const second = createAnnotationStore([annotation('a', 5, 6)]);
      const preview = createValueSource<AnnotationData[] | null>(null);
      const { run, swap } = mountWith(first, preview);
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
      act(() => swap(second));
      expect(preview.source.getSnapshot()).toBeNull();
      run((h) => h.onDragEnd(endEvent(false)));
      expect(times(second.getAnnotations())).toEqual([[5, 6]]);
      expect(times(first.getAnnotations())).toEqual(times(initial()));
    });

    it('a store swapped during a drag (no preview): later moves and Escape write nothing to the new store', () => {
      const first = createAnnotationStore(initial());
      const second = createAnnotationStore([annotation('a', 5, 6)]);
      const { run, swap } = mountWith(first);
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
      act(() => swap(second));
      run((h) => h.onDragMove(moveEvent(0, 'end', 40)));
      run((h) => h.onDragEnd(endEvent(true)));
      expect(times(second.getAnnotations())).toEqual([[5, 6]]);
    });

    it("a move stops at a neighbour where the store has it now (maintainer's choice a)", () => {
      const store = createAnnotationStore(initial());
      const preview = createValueSource<AnnotationData[] | null>(null);
      const { run } = mountWith(store, preview);
      run((h) => h.onDragStart(startEvent(1, 'end')));
      run((h) => h.onDragMove(moveEvent(1, 'end', 10)));
      // The app moves c's start from 3 to 2.2 during the drag.
      act(() => {
        store.update((c) => c.map((a) => (a.id === 'c' ? { ...a, start: 2.2 } : a)));
      });
      // b's end is dragged to 2.5, past c's new start.
      run((h) => h.onDragMove(moveEvent(1, 'end', 50)));
      run((h) => h.onDragEnd(endEvent(false)));

      // The edge stops at c's new start (linked endpoints: a separated
      // neighbour is met first and carried by the next move, #747); before
      // the fix b ended at 2.5 over c at 2.2.
      const [, b, c] = store.getAnnotations();
      expect(b.end).toBeCloseTo(2.2, 5);
      expect(c.start).toBeGreaterThanOrEqual(b.end - 1e-9);
    });

    describe('an end without a release takes back what the drag wrote, and only that (#1099)', () => {
      const at = (store: AnnotationStore) =>
        store.getAnnotations().map((x) => [x.id, x.start, x.end]);
      const [, , c] = initial().map((x) => [x.id, x.start, x.end]);
      const dragged = (hasPreview: boolean) => {
        const store = createAnnotationStore(initial());
        const preview = hasPreview ? createValueSource<AnnotationData[] | null>(null) : undefined;
        const view = mountWith(store, preview);
        view.run((h) => h.onDragStart(startEvent(0, 'end')));
        view.run((h) => h.onDragMove(moveEvent(0, 'end', 20))); // a 0-1.2, b 1.2-2
        return { store, preview, ...view };
      };
      const put = (id: string, change: Partial<AnnotationData>) => (l: readonly AnnotationData[]) =>
        l.map((x) => (x.id === id ? { ...x, ...change } : x));

      it.each([true, false])('new times of the dragged one (preview: %s)', async (hasPreview) => {
        const { store, run, preview } = dragged(hasPreview);
        await act(async () => store.update(put('a', { start: 0.25 })));
        expect(at(store)).toEqual([['a', 0.25, 1], ['b', 1, 2], c]);
        expect(preview?.source.getSnapshot() ?? null).toBeNull();
        run((h) => h.onDragEnd(endEvent(false)));
        expect(at(store)).toEqual([['a', 0.25, 1], ['b', 1, 2], c]);
      });

      it('new times where the neighbour was: they stand, and the neighbour stays', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { store } = dragged(false);
        await act(async () => store.update(put('a', { end: 1.1 })));
        expect(at(store)).toEqual([['a', 0, 1.1], ['b', expect.closeTo(1.2), 2], c]);
        expect(warn).not.toHaveBeenCalled();
      });

      it('with a preview the store has the neighbour at its old place: it refuses times over it', () => {
        const { store, preview } = dragged(true);
        expect(() => store.update(put('a', { end: 1.1 }))).toThrow(TypeError);
        expect(at(store)).toEqual([['a', 0, 1], ['b', 1, 2], c]);
        expect(preview!.source.getSnapshot()).not.toBeNull();
      });

      it('without one it has the moves: a neighbour the dragged edge covers is not added back', () => {
        const { store } = dragged(false);
        const b = initial()[1];
        act(() => store.update((l) => l.filter((x) => x.id !== 'b')));
        expect(() => store.update((l) => [...l, b])).toThrow(TypeError);
      });

      it.each(['store', 'unmount'])('another store, or an unmount (%s)', async (how) => {
        const { store, swap, unmount } = dragged(false);
        await act(async () => (how === 'store' ? swap(createAnnotationStore([])) : unmount()));
        expect(at(store)).toEqual([['a', 0, 1], ['b', 1, 2], c]);
      });

      // A pointer event between the commit and the effects that end the drag.
      it.each(['move', 'release'])(
        'another store, and a %s before the effects of that render',
        async (event) => {
          const store = createAnnotationStore(initial());
          const second = createAnnotationStore(initial());
          const { result, rerender } = renderHook(
            ({ current }: { current: AnnotationStore }) => {
              const handlers = useAnnotationDragHandlers({
                store: current,
                samplesPerPixel: SAMPLES_PER_PIXEL,
                sampleRate: SAMPLE_RATE,
                duration: 10,
                linkEndpoints: true,
              });
              useLayoutEffect(() => {
                if (current !== second) return;
                if (event === 'move') handlers.onDragMove(moveEvent(0, 'end', 40));
                else handlers.onDragEnd(endEvent(false));
              });
              return handlers;
            },
            { initialProps: { current: store } }
          );
          act(() => result.current.onDragStart(startEvent(0, 'end')));
          act(() => result.current.onDragMove(moveEvent(0, 'end', 20)));
          const told = vi.fn();
          store.subscribe(told);
          await act(async () => rerender({ current: second }));
          expect(at(store)).toEqual([['a', 0, 1], ['b', 1, 2], c]);
          expect(told).toHaveBeenCalledTimes(1);
          expect(times(second.getAnnotations())).toEqual(times(initial()));
        }
      );

      // dnd-kit starts no drag before the last one has ended; an app that calls
      // the handlers itself can.
      it.each([true, false])(
        'a second start with no end before it (preview: %s): the first drag goes back, the second runs',
        async (hasPreview) => {
          const { store, run, preview } = dragged(hasPreview);
          await act(async () => run((h) => h.onDragStart(startEvent(0, 'end'))));
          expect(preview?.source.getSnapshot() ?? null).toBeNull();
          expect(at(store)).toEqual([['a', 0, 1], ['b', 1, 2], c]);
          run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
          run((h) => h.onDragEnd(endEvent(false)));
          expect(at(store)).toEqual([
            ['a', 0, expect.closeTo(1.3)],
            ['b', expect.closeTo(1.3), 2],
            c,
          ]);
        }
      );

      it('a view that goes away leaves the preview of a drag in another view alone', () => {
        const { preview, store } = dragged(true);
        const idle = mountWith(store, preview);
        act(() => idle.unmount());
        expect(preview!.source.getSnapshot()).not.toBeNull();
      });

      // What the hook is given in one render during a drag, and when the drag
      // hears of it: from the effects, or from an event that comes before them.
      it.each<[string, string, string, boolean, string]>([
        ['p1', 'p2', 'the same store', false, 'the effects'],
        ['p1', 'none', 'the same store', false, 'the effects'],
        ['none', 'p1', 'the same store', false, 'the effects'],
        ['p1', 'p1', 'another store', true, 'the effects'],
        ['p1', 'p2', 'another store', true, 'the effects'],
        ['p1', 'p2', 'another store', true, 'a move'],
        ['p1', 'p2', 'another store', true, 'a release'],
        ['p1', 'none', 'another store', true, 'the effects'],
        ['none', 'p1', 'another store', true, 'the effects'],
      ])(
        'preview %s, then %s and %s: the drag is over, no preview shows it, its moves go back',
        async (from, to, _, isOtherStore, noticedBy) => {
          const previews = {
            p1: createValueSource<AnnotationData[] | null>(null),
            p2: createValueSource<AnnotationData[] | null>(null),
            none: undefined,
          };
          const previewOf = (name: string) => previews[name as keyof typeof previews];
          const store = createAnnotationStore(initial());
          const second = createAnnotationStore(initial());
          const { result, rerender } = renderHook(
            ({ isSwapped }: { isSwapped: boolean }) => {
              const handlers = useAnnotationDragHandlers({
                store: isSwapped && isOtherStore ? second : store,
                samplesPerPixel: SAMPLES_PER_PIXEL,
                sampleRate: SAMPLE_RATE,
                duration: 10,
                linkEndpoints: true,
                preview: previewOf(isSwapped ? to : from),
              });
              useLayoutEffect(() => {
                if (!isSwapped) return;
                if (noticedBy === 'a move') handlers.onDragMove(moveEvent(0, 'end', 40));
                if (noticedBy === 'a release') handlers.onDragEnd(endEvent(false));
              });
              return handlers;
            },
            { initialProps: { isSwapped: false } }
          );
          act(() => result.current.onDragStart(startEvent(0, 'end')));
          act(() => result.current.onDragMove(moveEvent(0, 'end', 20)));
          const shown = previewOf(from)?.source.getSnapshot() ?? store.getAnnotations();
          expect(shown[0].end).toBeCloseTo(1.2);
          await act(async () => rerender({ isSwapped: true }));
          const isOver = () => {
            expect(previews.p1.source.getSnapshot()).toBeNull();
            expect(previews.p2.source.getSnapshot()).toBeNull();
            expect(times(store.getAnnotations())).toEqual(times(initial()));
            expect(times(second.getAnnotations())).toEqual(times(initial()));
          };
          isOver();
          act(() => result.current.onDragMove(moveEvent(0, 'end', 40)));
          act(() => result.current.onDragEnd(endEvent(false)));
          isOver();
          // The next drag is the new preview's and the new store's, its release too.
          const current = isOtherStore ? second : store;
          act(() => result.current.onDragStart(startEvent(0, 'end')));
          act(() => result.current.onDragMove(moveEvent(0, 'end', 30)));
          const shownNow = previewOf(to)?.source.getSnapshot() ?? current.getAnnotations();
          expect(shownNow[0].end).toBeCloseTo(1.3);
          act(() => result.current.onDragEnd(endEvent(false)));
          expect(current.getAnnotations()[0].end).toBeCloseTo(1.3);
          expect(previewOf(to)?.source.getSnapshot() ?? null).toBeNull();
        }
      );

      it('a neighbour that gets the id of the removed one in the same task', async () => {
        const { store } = dragged(false);
        await act(async () => {
          store.update((l) => l.filter((x) => x.id !== 'a'));
          store.rename!('b', 'a');
        });
        expect(at(store)).toEqual([['a', 1, 2], c]);
      });

      it('a neighbour removed and added again stays in a drag with a preview', () => {
        const { store, run, preview } = dragged(true);
        const [, b] = store.getAnnotations();
        act(() => store.update((l) => l.filter((x) => x.id !== 'b')));
        act(() => store.update((l) => [...l, { ...b }]));
        expect(preview!.source.getSnapshot()![1].start).toBeCloseTo(1.2);
        run((h) => h.onDragEnd(endEvent(false)));
        expect(times(store.getAnnotations())[1][0]).toBeCloseTo(1.2);
      });

      it('a text edit before the first move shows no preview', () => {
        const store = createAnnotationStore(initial());
        const preview = createValueSource<AnnotationData[] | null>(null);
        const { run } = mountWith(store, preview);
        run((h) => h.onDragStart(startEvent(0, 'end')));
        act(() => store.update(put('a', { lines: ['new'] })));
        expect(preview.source.getSnapshot()).toBeNull();
      });
    });

    describe('the app removes the dragged annotation, without a preview: the neighbour the drag moved goes back', () => {
      const without = (id: string) => (list: readonly AnnotationData[]) =>
        list.filter((a) => a.id !== id);
      const byId = (store: AnnotationStore) =>
        Object.fromEntries(store.getAnnotations().map((a) => [a.id, [a.start, a.end]]));
      /** a's end and b's start are at 1.2. */
      const dragged = (store = createAnnotationStore(initial())) => {
        const view = mountWith(store);
        view.run((h) => h.onDragStart(startEvent(0, 'end')));
        view.run((h) => h.onDragMove(moveEvent(0, 'end', 20)));
        return { store, ...view };
      };
      const [, b, c] = initial().map((a) => [a.start, a.end]);

      it('in one write after the removal, which every subscriber is told of first; later moves do nothing', async () => {
        const store = createAnnotationStore(initial());
        const counted = { ...store, listening: 0 };
        counted.subscribe = (listener) => {
          counted.listening++;
          const stop = store.subscribe(listener);
          return () => {
            counted.listening--;
            stop();
          };
        };
        const { run } = dragged(counted);
        const seen: number[] = [];
        store.subscribe(() => seen.push(store.getAnnotations()[0].start));
        await act(async () => {
          store.update(without('a'));
          expect(seen).toEqual([expect.closeTo(1.2)]);
        });
        expect(seen).toEqual([expect.closeTo(1.2), b[0]]);
        expect(counted.listening).toBe(1); // the hook's own
        expect(byId(store)).toEqual({ b, c });
        const after = store.getAnnotations();
        run((h) => h.onDragMove(moveEvent(0, 'end', 60)));
        run((h) => h.onDragEnd(endEvent(false)));
        expect(store.getAnnotations()).toBe(after);
      });

      it('no write when the drag moved none, or when the app moved that edge since', async () => {
        const { store, run } = dragged();
        run((h) => h.onDragMove(moveEvent(0, 'end', 0)));
        const told = vi.fn();
        store.subscribe(told);
        await act(async () => store.update(without('a')));
        expect(told).toHaveBeenCalledTimes(1);

        const second = dragged();
        second.store.subscribe(told);
        await act(async () => {
          second.store.update(without('a'));
          second.store.update((l) => l.map((x) => (x.id === 'b' ? { ...x, start: 1.5 } : x)));
        });
        expect(told).toHaveBeenCalledTimes(3);
        expect(byId(second.store)).toEqual({ b: [1.5, b[1]], c });
      });

      it('under the id the neighbour got in the same task', async () => {
        const { store } = dragged();
        await act(async () => {
          store.update(without('a'));
          store.rename!('b', 'z');
        });
        expect(byId(store)).toEqual({ z: b, c });
      });

      it('when a subscriber removes it inside the write of a move', async () => {
        const store = createAnnotationStore(initial());
        store.subscribe(() => store.update(without('a')));
        dragged(store);
        await act(async () => {});
        expect(byId(store)).toEqual({ b, c });
      });

      it('a rule of the app that throws then: one warning, and the store keeps its list', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        let isLocked = false;
        const { store } = dragged(
          createAnnotationStore(initial(), {
            beforeChange: (next) => {
              if (isLocked) throw new Error('locked');
              return next;
            },
          })
        );
        await act(async () => {
          store.update(without('a'));
          isLocked = true;
        });
        expect(byId(store).b[0]).toBeCloseTo(1.2);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain('Error putting back an annotation edge drag');
      });
    });

    // The app renames in its own subscriber, inside the write of a move: told
    // before the hook, or after it.
    describe.each([true, false])('a rename inside the write of a move (first: %s)', (isFirst) => {
      const renamedDuringMove = (from: string, to: string) => {
        const store = createAnnotationStore(initial());
        const rename = () => {
          if (store.getAnnotations().some((a) => a.id === from)) store.rename!(from, to);
        };
        if (isFirst) store.subscribe(rename);
        const { run } = mountWith(store);
        if (!isFirst) store.subscribe(rename);
        run((h) => h.onDragStart(startEvent(0, 'end')));
        run((h) => h.onDragMove(moveEvent(0, 'end', 20)));
        return { store, run };
      };

      it('of a carried neighbour: the drag goes on with it, and Escape puts its edge back', () => {
        const { store, run } = renamedDuringMove('b', 'z');
        expect(times(store.getAnnotations())[1][0]).toBeCloseTo(1.2);
        run((h) => h.onDragMove(moveEvent(0, 'end', 40)));
        expect(times(store.getAnnotations())[1][0]).toBeCloseTo(1.4);
        run((h) => h.onDragEnd(endEvent(true)));
        expect(ids(store.getAnnotations())).toEqual(['a', 'z', 'c']);
        expect(times(store.getAnnotations())).toEqual(times(initial()));
      });

      it('of the dragged one: the drag is cancelled, every edge back', () => {
        const { store, run } = renamedDuringMove('a', 'z');
        expect(ids(store.getAnnotations())).toEqual(['z', 'b', 'c']);
        expect(times(store.getAnnotations())).toEqual(times(initial()));
        run((h) => h.onDragMove(moveEvent(0, 'end', 40)));
        run((h) => h.onDragEnd(endEvent(false)));
        expect(times(store.getAnnotations())).toEqual(times(initial()));
      });
    });

    it('"clear all" during a drag clears the preview, and later annotations are drawn', () => {
      const store = createAnnotationStore(initial());
      const preview = createValueSource<AnnotationData[] | null>(null);
      const { run } = mountWith(store, preview);
      run((h) => h.onDragStart(startEvent(0, 'end')));
      run((h) => h.onDragMove(moveEvent(0, 'end', 30)));
      act(() => {
        store.set([]);
      });
      expect(preview.source.getSnapshot()).toBeNull();
      act(() => {
        store.set([annotation('n', 5, 6)]);
      });
      expect(preview.source.getSnapshot()).toBeNull();
      expect(ids(store.getAnnotations())).toEqual(['n']);
    });
  });
});

describe('useAnnotationDragHandlers at the clip-time limit (#1141)', () => {
  afterEach(() => cleanup());

  it('a drag under the multitrack view (no end) stops an end at the last time below the limit', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const L = CLIP_TIME_LIMIT_SECONDS;
    const store = createAnnotationStore([annotation('a', L - 10, L - 5)]);
    // WaveformRoot hands the drag `annotationEdgeEnd: Infinity`.
    const view = renderHook(() =>
      useAnnotationDragHandlers({
        store,
        samplesPerPixel: SAMPLES_PER_PIXEL,
        sampleRate: SAMPLE_RATE,
        duration: Infinity,
        linkEndpoints: false,
      })
    );
    act(() => view.result.current.onDragStart(startEvent(0, 'end')));
    act(() => view.result.current.onDragMove(moveEvent(0, 'end', 1000))); // +10 s
    act(() => view.result.current.onDragEnd(endEvent(false)));
    expect(store.getAnnotations()[0].end).toBe(clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('useAnnotationDragHandlers: a render that is not on the screen yet', () => {
  afterEach(cleanup);

  // Another store, zoom and end arrive in a transition that a child holds open.
  function mount() {
    const never = new Promise<void>(() => {});
    const Unfinished = () => {
      use(never);
      return null;
    };
    const shown = createAnnotationStore(initial());
    const coming = createAnnotationStore(initial());
    let handlers!: ReturnType<typeof useAnnotationDragHandlers>;
    let change!: () => void;
    let renderedComing = false;
    const View = () => {
      const [isComing, setIsComing] = useState(false);
      change = () => setIsComing(true);
      renderedComing ||= isComing;
      const next = useAnnotationDragHandlers({
        store: isComing ? coming : shown,
        samplesPerPixel: isComing ? 2 * SAMPLES_PER_PIXEL : SAMPLES_PER_PIXEL,
        sampleRate: SAMPLE_RATE,
        duration: 10,
        linkEndpoints: true,
      });
      // The committed handlers, as dnd-kit has them.
      useLayoutEffect(() => {
        handlers = next;
      });
      return isComing ? <Unfinished /> : null;
    };
    render(<View />);
    return {
      shown,
      coming,
      start: () => act(() => handlers.onDragStart(startEvent(0, 'end'))),
      move: () => act(() => handlers.onDragMove(moveEvent(0, 'end', 30))),
      changeStore: () => {
        act(() => startTransition(change));
        expect(renderedComing).toBe(true);
      },
    };
  }

  it('a drag that begins then moves the annotations on the screen, at the zoom there', () => {
    const { shown, coming, start, move, changeStore } = mount();
    changeStore();
    start();
    move();
    expect(times(shown.getAnnotations())[0]).toEqual([0, 1.3]);
    expect(times(coming.getAnnotations())).toEqual(times(initial()));
  });

  it('a drag that runs goes on', () => {
    const { shown, start, move, changeStore } = mount();
    start();
    changeStore();
    move();
    expect(times(shown.getAnnotations())[0]).toEqual([0, 1.3]);
  });
});

it('a drag moves the annotation its handle names, where the store has it at another index', () => {
  const store = createAnnotationStore(initial().slice(1));
  const { result } = renderHook(() =>
    useAnnotationDragHandlers({
      store,
      samplesPerPixel: SAMPLES_PER_PIXEL,
      sampleRate: SAMPLE_RATE,
      duration: 10,
      linkEndpoints: false,
    })
  );
  // Drawn as the second box, before `a` was removed: index 1 is `c` now.
  act(() => result.current.onDragStart(startEvent(1, 'end')));
  act(() => result.current.onDragMove(moveEvent(1, 'end', 30)));
  expect(times(store.getAnnotations())).toEqual([
    [1, 2.3],
    [3, 4],
  ]);
});
