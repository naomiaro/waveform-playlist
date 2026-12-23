// @vitest-environment jsdom
//
// #769: the pieces both providers are built from. Each exists once, in
// `src/providerInternals`, and is tested here without a provider.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderHook, render, act, cleanup } from '@testing-library/react';
import {
  createAnnotationLookup,
  createAnnotationStore,
  type AnnotationData,
  type AnnotationStore,
} from '@waveform-playlist/core';
import { followAnnotations } from '../providerInternals/followAnnotations';
import { centrePlayhead } from '../providerInternals/useScrollFollow';
import { useScrollFollow } from '../providerInternals/useScrollFollow';
import { useFrameCallbacks } from '../providerInternals/useFrameCallbacks';
import { useAnnotationState } from '../providerInternals/useAnnotationState';
import { useMergedTheme } from '../providerInternals/useMergedTheme';
import { defaultTheme } from '@waveform-playlist/ui-components';
import { usePlaybackPhase } from '../providerInternals/usePlaybackPhase';

const ANNOTATIONS: AnnotationData[] = [
  { id: 'a', start: 0, end: 1, lines: ['a'] },
  { id: 'b', start: 1, end: 2, lines: ['b'] },
  // a gap between 2 and 3
  { id: 'c', start: 3, end: 4, lines: ['c'] },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function step(options: {
  time: number;
  visualTime?: number;
  playingId: string | null;
  endsAt?: number | null;
  annotations?: AnnotationData[];
}) {
  const setPlayingAnnotationId = vi.fn();
  const reachedEnd = followAnnotations({
    annotations: options.annotations ?? ANNOTATIONS,
    lookup: createAnnotationLookup<AnnotationData>(),
    time: options.time,
    visualTime: options.visualTime ?? options.time,
    playingId: options.playingId,
    endsAt: options.endsAt ?? null,
    setPlayingAnnotationId,
  });
  return { reachedEnd, setPlayingAnnotationId };
}

describe('followAnnotations', () => {
  it('does nothing without annotations and nothing playing', () => {
    const { reachedEnd, setPlayingAnnotationId } = step({
      time: 1.5,
      playingId: null,
      annotations: [],
    });
    expect(reachedEnd).toBe(false);
    expect(setPlayingAnnotationId).not.toHaveBeenCalled();
  });

  it('clears the highlight when the annotations are gone', () => {
    const { setPlayingAnnotationId } = step({ time: 1.5, playingId: 'b', annotations: [] });
    expect(setPlayingAnnotationId).toHaveBeenCalledExactlyOnceWith(null);
  });

  describe('the playing highlight', () => {
    it('moves to the annotation under the playhead', () => {
      const { reachedEnd, setPlayingAnnotationId } = step({ time: 1.5, playingId: 'a' });
      expect(reachedEnd).toBe(false);
      expect(setPlayingAnnotationId).toHaveBeenCalledExactlyOnceWith('b');
    });

    it('is set from nothing: a play that no annotation ends is not cut (#1080)', () => {
      // Before #1080 this play "adopted" the annotation and stopped at its end.
      const first = step({ time: 3.5, playingId: null });
      expect(first.reachedEnd).toBe(false);
      expect(first.setPlayingAnnotationId).toHaveBeenCalledExactlyOnceWith('c');
      // Past the end of the annotation it was in: still no end.
      expect(step({ time: 4.5, playingId: 'c' }).reachedEnd).toBe(false);
    });

    it('is not set again while the playhead stays in the same annotation', () => {
      const { setPlayingAnnotationId } = step({ time: 1.5, playingId: 'b' });
      expect(setPlayingAnnotationId).not.toHaveBeenCalled();
    });

    it('is cleared in a gap, and no end is reported', () => {
      const { reachedEnd, setPlayingAnnotationId } = step({ time: 2.5, playingId: 'b' });
      expect(reachedEnd).toBe(false);
      expect(setPlayingAnnotationId).toHaveBeenCalledExactlyOnceWith(null);
    });
  });

  it('the highlight follows what is heard, the end the position of the player', () => {
    const inFront = { time: 1.05, visualTime: 0.95, playingId: 'a' };
    const running = step(inFront);
    expect(running.reachedEnd).toBe(false);
    expect(running.setPlayingAnnotationId).not.toHaveBeenCalled();
    expect(step({ ...inFront, endsAt: 1 }).reachedEnd).toBe(true);
  });

  describe('a play that ends with an annotation', () => {
    it('reports the end once the playhead reaches it, and leaves the highlight there', () => {
      const { reachedEnd, setPlayingAnnotationId } = step({
        time: 1,
        playingId: 'a',
        endsAt: 1,
      });
      expect(reachedEnd).toBe(true);
      // Not moved on to 'b' first: the provider stops and clears it.
      expect(setPlayingAnnotationId).not.toHaveBeenCalled();
    });

    it('does not report an end before it, and follows the playhead meanwhile', () => {
      const { reachedEnd, setPlayingAnnotationId } = step({
        time: 0.99,
        playingId: null,
        endsAt: 1,
      });
      expect(reachedEnd).toBe(false);
      expect(setPlayingAnnotationId).toHaveBeenCalledExactlyOnceWith('a');
    });

    it('ends with ITS annotation, not with the one under the playhead', () => {
      // Started before 'c' with the play bound to 'c': passing the end of 'a'
      // and 'b' does not stop it.
      expect(step({ time: 2, playingId: 'b', endsAt: 4 }).reachedEnd).toBe(false);
      expect(step({ time: 4, playingId: 'c', endsAt: 4 }).reachedEnd).toBe(true);
    });
  });
});

describe('centrePlayhead', () => {
  const container = (clientWidth: number) =>
    ({ clientWidth, scrollLeft: -1 }) as unknown as HTMLDivElement;

  it('scrolls so the playhead is in the middle, in whole pixels', () => {
    const element = container(301);
    // 10.013 s * 1000 Hz / 10 spp = 1001.3 px; minus 150.5 = 850.8
    centrePlayhead(element, 10.013, 1000, 10);
    expect(element.scrollLeft).toBe(851);
  });

  it('does not scroll before the start', () => {
    const element = container(400);
    centrePlayhead(element, 1, 1000, 10);
    expect(element.scrollLeft).toBe(0);
  });
});

describe('useScrollFollow', () => {
  it('starts from the given value and keeps ref and state together', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    expect(result.current.isAutomaticScroll).toBe(true);
    expect(result.current.isAutomaticScrollRef.current).toBe(true);

    const before = result.current;
    act(() => {
      result.current.setAutomaticScroll(false);
      // Synchronously: a running loop reads the ref before the next render.
      expect(result.current.isAutomaticScrollRef.current).toBe(false);
    });
    expect(result.current.isAutomaticScroll).toBe(false);
    expect(result.current.setAutomaticScroll).toBe(before.setAutomaticScroll);
    expect(result.current.registerScrollContainer).toBe(before.registerScrollContainer);
    expect(result.current.getScrollContainers).toBe(before.getScrollContainers);
    expect(result.current.getViewNumber).toBe(before.getViewNumber);
  });
});

describe('useFrameCallbacks', () => {
  it('runs every registered callback with the frame data, in registration order', () => {
    const { result, rerender } = renderHook(() => useFrameCallbacks());
    const calls: string[] = [];
    const frame = { time: 1, visualTime: 0.9, sampleRate: 48000, samplesPerPixel: 1024 };
    result.current.registerFrameCallback('one', (data) => calls.push('one:' + data.visualTime));
    result.current.registerFrameCallback('two', (data) => calls.push('two:' + data.time));
    result.current.runFrameCallbacks(frame);
    expect(calls).toEqual(['one:0.9', 'two:1']);

    const before = result.current;
    rerender();
    expect(result.current.registerFrameCallback).toBe(before.registerFrameCallback);
    expect(result.current.unregisterFrameCallback).toBe(before.unregisterFrameCallback);
    expect(result.current.runFrameCallbacks).toBe(before.runFrameCallbacks);
  });

  it('stops calling an unregistered callback; the same id replaces', () => {
    const { result } = renderHook(() => useFrameCallbacks());
    const first = vi.fn();
    const second = vi.fn();
    const other = vi.fn();
    const frame = { time: 0, visualTime: 0, sampleRate: 1, samplesPerPixel: 1 };
    result.current.registerFrameCallback('id', first);
    result.current.registerFrameCallback('id', second);
    result.current.registerFrameCallback('other', other);
    result.current.unregisterFrameCallback('other');
    result.current.runFrameCallbacks(frame);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledExactlyOnceWith(frame);
    expect(other).not.toHaveBeenCalled();
  });
});

type State = ReturnType<typeof useAnnotationState>;

describe('useAnnotationState', () => {
  it("publishes the store's annotations, and getAnnotations reads the store when called", () => {
    const store = createAnnotationStore(ANNOTATIONS);
    const { result, rerender } = renderHook(
      ({ annotationStore }) => useAnnotationState({ annotationStore, annotationList: undefined }),
      { initialProps: { annotationStore: store } }
    );
    expect(result.current.annotations).toBe(store.getAnnotations());
    const getAnnotations = result.current.getAnnotations;

    // Read at the moment of the call: the loop does not wait for a render.
    store.set([ANNOTATIONS[0]]);
    expect(getAnnotations()).toBe(store.getAnnotations());

    const other = createAnnotationStore([ANNOTATIONS[1]]);
    rerender({ annotationStore: other });
    expect(result.current.annotations).toBe(other.getAnnotations());
    expect(getAnnotations()).toBe(other.getAnnotations());
    expect(result.current.getAnnotations).toBe(getAnnotations);
  });

  it('is an empty list without a store', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() =>
      useAnnotationState({ annotationStore: undefined, annotationList: undefined })
    );
    expect(result.current.annotations).toEqual([]);
    expect(result.current.getAnnotations()).toEqual([]);
    expect(error).not.toHaveBeenCalled();
  });

  it('the preview keeps its identity across renders', () => {
    const { result, rerender } = renderHook(() =>
      useAnnotationState({ annotationStore: undefined, annotationList: undefined })
    );
    const preview = result.current.annotationPreview;
    rerender();
    expect(result.current.annotationPreview).toBe(preview);
  });

  it('playing annotation and continuous play: ref first, then state, stable setters', () => {
    const { result } = renderHook(() =>
      useAnnotationState({
        annotationStore: undefined,
        annotationList: { isContinuousPlay: true },
      })
    );
    expect(result.current.continuousPlay).toBe(true);
    expect(result.current.continuousPlayRef.current).toBe(true);
    expect(result.current.activeAnnotationValue).toEqual({
      activeAnnotationId: null,
      playingAnnotationId: null,
    });

    const before = result.current;
    act(() => {
      result.current.setPlayingAnnotationId('b');
      expect(result.current.playingAnnotationIdRef.current).toBe('b');
      result.current.setContinuousPlay(false);
      expect(result.current.continuousPlayRef.current).toBe(false);
    });
    expect(result.current.activeAnnotationValue.playingAnnotationId).toBe('b');
    expect(result.current.continuousPlay).toBe(false);
    expect(result.current.setPlayingAnnotationId).toBe(before.setPlayingAnnotationId);
    expect(result.current.setActiveAnnotationId).toBe(before.setActiveAnnotationId);
    expect(result.current.setContinuousPlay).toBe(before.setContinuousPlay);
    expect(result.current.annotationLookup).toBe(before.annotationLookup);
  });

  it('the selection and the playing annotation are two values (#1080)', () => {
    const store = createAnnotationStore(ANNOTATIONS);
    const { result } = renderHook(() =>
      useAnnotationState({ annotationStore: store, annotationList: undefined })
    );
    act(() => {
      result.current.setActiveAnnotationId('a');
      result.current.setPlayingAnnotationId('b');
      result.current.playEndsWithAnnotationRef.current = 'b';
    });
    expect(result.current.activeAnnotationValue).toEqual({
      activeAnnotationId: 'a',
      playingAnnotationId: 'b',
    });

    // Playback stopping clears what playback owns and leaves the selection.
    const value = result.current.activeAnnotationValue;
    act(() => result.current.annotationPlaybackStopped());
    expect(result.current.activeAnnotationValue).toEqual({
      activeAnnotationId: 'a',
      playingAnnotationId: null,
    });
    expect(result.current.playEndsWithAnnotationRef.current).toBeNull();

    // Nothing to clear: the published value keeps its identity.
    const cleared = result.current.activeAnnotationValue;
    expect(cleared).not.toBe(value);
    act(() => result.current.annotationPlaybackStopped());
    expect(result.current.activeAnnotationValue).toBe(cleared);
  });

  describe('the selection names an annotation the store holds (#1083)', () => {
    const setup = (annotationStore = createAnnotationStore(ANNOTATIONS)) => {
      const hook = renderHook(
        ({ store }) => useAnnotationState({ annotationStore: store, annotationList: undefined }),
        { initialProps: { store: annotationStore } }
      );
      return { ...hook, store: annotationStore };
    };
    const selected = (r: { current: ReturnType<typeof useAnnotationState> }) =>
      r.current.activeAnnotationValue.activeAnnotationId;

    it('removing the selected annotation clears it, and one added later with its id is not selected', () => {
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId(ANNOTATIONS[1].id));
      expect(selected(result)).toBe(ANNOTATIONS[1].id);
      act(() => store.set([ANNOTATIONS[0]]));
      expect(selected(result)).toBeNull();
      act(() => store.set(ANNOTATIONS));
      expect(selected(result)).toBeNull();
    });

    it('removing another annotation keeps the selection and the published value', () => {
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId(ANNOTATIONS[0].id));
      const value = result.current.activeAnnotationValue;
      act(() => store.set([ANNOTATIONS[0]]));
      expect(result.current.activeAnnotationValue).toBe(value);
    });

    it('another store without the selected id clears it', () => {
      const { result, rerender } = setup();
      act(() => result.current.setActiveAnnotationId(ANNOTATIONS[0].id));
      rerender({ store: createAnnotationStore([ANNOTATIONS[1]]) });
      expect(selected(result)).toBeNull();
    });

    const WARNING = (id: string) =>
      `[waveform-playlist] setActiveAnnotationId: no annotation "${id}" in the store; the request is ignored`;

    it('a set to an id the store does not hold is ignored, with one warning, under StrictMode too', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const store = createAnnotationStore(ANNOTATIONS);
      const { result } = renderHook(
        () => useAnnotationState({ annotationStore: store, annotationList: undefined }),
        { wrapper: React.StrictMode }
      );
      act(() => result.current.setActiveAnnotationId(ANNOTATIONS[0].id));
      act(() => result.current.setActiveAnnotationId('nowhere'));
      expect(selected(result)).toBe(ANNOTATIONS[0].id);
      expect(warn.mock.calls).toEqual([[WARNING('nowhere')]]);
      // A later commit does not warn again.
      act(() => store.set([ANNOTATIONS[0]]));
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('a set made before the add in the same batch is taken, without a warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result, store } = setup(createAnnotationStore([ANNOTATIONS[0]]));
      act(() => {
        result.current.setActiveAnnotationId(ANNOTATIONS[1].id);
        store.set(ANNOTATIONS);
      });
      expect(selected(result)).toBe(ANNOTATIONS[1].id);
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('a set made with a new store in the same batch reads the new store', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result, rerender } = setup(createAnnotationStore([ANNOTATIONS[0]]));
      const select = result.current.setActiveAnnotationId;
      act(() => {
        rerender({ store: createAnnotationStore([ANNOTATIONS[2]]) });
        select(ANNOTATIONS[2].id);
      });
      expect(selected(result)).toBe(ANNOTATIONS[2].id);
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('after a new store has rendered, a set reads it', () => {
      const { result, rerender } = setup(createAnnotationStore([ANNOTATIONS[0]]));
      rerender({ store: createAnnotationStore([ANNOTATIONS[2]]) });
      act(() => result.current.setActiveAnnotationId(ANNOTATIONS[2].id));
      expect(selected(result)).toBe(ANNOTATIONS[2].id);
    });

    it("the store's rename moves the selection; a rename by update clears it", () => {
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId('b'));
      act(() => store.rename('b', 'b2'));
      expect(selected(result)).toBe('b2');
      act(() => store.rename('a', 'a2'));
      expect(selected(result)).toBe('b2');
      act(() => store.update((list) => list.map((a) => (a.id === 'b2' ? { ...a, id: 'b3' } : a))));
      expect(selected(result)).toBeNull();
    });

    it('a rename in a transition ends with the annotation selected', () => {
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId('b'));
      // React renders the store's change in the sync lane and the rename's
      // update to the selection in the transition: one render in between has
      // the new list and no selection, and the transition's render has both.
      act(() => React.startTransition(() => store.rename('b', 'b2')));
      expect(selected(result)).toBe('b2');
    });

    it("a rename by a store of the app's own that reports none clears the selection", () => {
      const inner = createAnnotationStore(ANNOTATIONS);
      const own: AnnotationStore = {
        getAnnotations: () => inner.getAnnotations(),
        subscribe: (listener) => inner.subscribe(() => listener()),
        set: (list) => inner.set(list),
        update: (fn) => inner.update(fn),
      };
      const { result } = renderHook(() =>
        useAnnotationState({ annotationStore: own, annotationList: undefined })
      );
      act(() => result.current.setActiveAnnotationId('b'));
      act(() => inner.rename('b', 'b2'));
      expect(selected(result)).toBeNull();
    });

    /** A provider-like host whose child selects from its own effect, as an app restoring a saved selection does. */
    function mountWithChild(
      store: AnnotationStore,
      childEffect: (state: State, annotationStore: AnnotationStore) => void
    ) {
      const latest: { current: State | null } = { current: null };
      function Child({
        state,
        annotationStore,
      }: {
        state: State;
        annotationStore: AnnotationStore;
      }) {
        React.useEffect(() => childEffect(state, annotationStore), [annotationStore]); // eslint-disable-line react-hooks/exhaustive-deps
        return null;
      }
      function Host({ annotationStore }: { annotationStore: AnnotationStore }) {
        const state = useAnnotationState({ annotationStore, annotationList: undefined });
        latest.current = state;
        return <Child state={state} annotationStore={annotationStore} />;
      }
      const view = render(<Host annotationStore={store} />);
      return {
        latest: latest as { current: State },
        swap: (next: AnnotationStore) => view.rerender(<Host annotationStore={next} />),
      };
    }

    it("a child's effect that selects a held id on mount is taken, without a warning", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { latest } = mountWithChild(createAnnotationStore(ANNOTATIONS), (state) =>
        state.setActiveAnnotationId('b')
      );
      expect(latest.current.activeAnnotationValue.activeAnnotationId).toBe('b');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it("a refused id warns once, also when a child's effect selects in a later commit", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const storeB = createAnnotationStore(ANNOTATIONS);
      const { latest, swap } = mountWithChild(
        createAnnotationStore(ANNOTATIONS),
        (state, store) => {
          if (store === storeB) state.setActiveAnnotationId('b');
        }
      );
      act(() => latest.current.setActiveAnnotationId('nowhere'));
      // The swap's commit still holds the refused request; the child asks for
      // 'b' in the same flush, before the warning effect runs.
      act(() => swap(storeB));
      expect(latest.current.activeAnnotationValue.activeAnnotationId).toBe('b');
      expect(warn.mock.calls).toEqual([[WARNING('nowhere')]]);
      warn.mockRestore();
    });

    it('two sets in one batch: the second, ignored, leaves the first', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result } = setup();
      act(() => result.current.setActiveAnnotationId('a'));
      act(() => {
        result.current.setActiveAnnotationId('c');
        result.current.setActiveAnnotationId('nowhere');
      });
      expect(selected(result)).toBe('c');
      expect(warn.mock.calls).toEqual([[WARNING('nowhere')]]);
      warn.mockRestore();
    });

    it('an ignored id does not keep a selection whose annotation left in the same batch', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId('b'));
      act(() => {
        store.set([ANNOTATIONS[0]]);
        result.current.setActiveAnnotationId('nowhere');
      });
      expect(selected(result)).toBeNull();
      warn.mockRestore();
    });

    it('a rendered select drops the one before it: removing it does not bring the older one back', () => {
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId('a'));
      act(() => result.current.setActiveAnnotationId('b'));
      act(() => store.set([ANNOTATIONS[0]]));
      expect(selected(result)).toBeNull();
    });

    it('an ignored id keeps the published value', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result } = setup();
      act(() => result.current.setActiveAnnotationId('a'));
      const value = result.current.activeAnnotationValue;
      act(() => result.current.setActiveAnnotationId('nowhere'));
      expect(result.current.activeAnnotationValue).toBe(value);
      warn.mockRestore();
    });

    it('a rename in the same batch as a select reaches the request not yet rendered', () => {
      const { result, store } = setup();
      act(() => {
        result.current.setActiveAnnotationId('b');
        store.rename('b', 'b2');
      });
      expect(selected(result)).toBe('b2');
    });

    it('an ignored id, with a rename of the selection in the same batch, leaves the new id', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId('b'));
      act(() => {
        result.current.setActiveAnnotationId('nowhere');
        store.rename('b', 'b2');
      });
      expect(selected(result)).toBe('b2');
      warn.mockRestore();
    });

    it('a set in a transition, with a sync update committed first, warns nothing', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result } = setup();
      act(() => {
        React.startTransition(() => result.current.setActiveAnnotationId('b'));
        result.current.setPlayingAnnotationId('a');
      });
      expect(selected(result)).toBe('b');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('a set repeated with the same id, then a removal, warns nothing', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result, store } = setup();
      act(() => result.current.setActiveAnnotationId('a'));
      act(() => result.current.setActiveAnnotationId('a'));
      act(() => store.set([ANNOTATIONS[1]]));
      expect(selected(result)).toBeNull();
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it("a rename by a child's effect right after a store swap moves the selection", () => {
      const storeB = createAnnotationStore(ANNOTATIONS);
      const { latest, swap } = mountWithChild(
        createAnnotationStore(ANNOTATIONS),
        (_state, store) => {
          if (store === storeB) storeB.rename('b', 'b2');
        }
      );
      act(() => {
        swap(storeB);
        latest.current.setActiveAnnotationId('b');
      });
      expect(latest.current.activeAnnotationValue.activeAnnotationId).toBe('b2');
    });

    it('after a store swap, a rename in the old store moves nothing and one in the new store does', () => {
      const old = createAnnotationStore(ANNOTATIONS);
      const next = createAnnotationStore(ANNOTATIONS);
      const { result, rerender } = renderHook(
        ({ store }) => useAnnotationState({ annotationStore: store, annotationList: undefined }),
        { initialProps: { store: old }, wrapper: React.StrictMode }
      );
      rerender({ store: next });
      act(() => result.current.setActiveAnnotationId('b'));
      act(() => old.rename('b', 'bx'));
      expect(selected(result)).toBe('b');
      act(() => next.rename('b', 'b2'));
      expect(selected(result)).toBe('b2');
    });

    it('without a store nothing can be selected', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { result } = renderHook(() =>
        useAnnotationState({ annotationStore: undefined, annotationList: undefined })
      );
      act(() => result.current.setActiveAnnotationId('a'));
      expect(selected(result)).toBeNull();
      warn.mockRestore();
    });
  });
});

describe('useMergedTheme', () => {
  it('merges the theme over the default one', () => {
    const { result } = renderHook(() => useMergedTheme(undefined));
    expect(result.current.playheadColor).toBeDefined();
  });

  it('keeps its identity across renders with an equal inline object', () => {
    const { result, rerender } = renderHook(
      ({ color }) => useMergedTheme({ playheadColor: color }),
      { initialProps: { color: 'red' } }
    );
    const first = result.current;
    expect(first.playheadColor).toBe('red');

    rerender({ color: 'red' });
    expect(result.current).toBe(first);

    rerender({ color: 'blue' });
    expect(result.current.playheadColor).toBe('blue');
  });

  // #818: a key given as undefined or null used to replace the default, and
  // the components drew a fallback literal of their own, or invalid CSS.
  it('keeps the default for a key given as undefined or null', () => {
    const { result } = renderHook(() =>
      useMergedTheme({
        textColor: undefined,
        borderColor: null as unknown as string,
        playheadColor: 'red',
      })
    );
    expect(result.current.textColor).toBe(defaultTheme.textColor);
    expect(result.current.borderColor).toBe(defaultTheme.borderColor);
    expect(result.current.playheadColor).toBe('red');
  });

  it('keeps a given falsy value that is not undefined or null', () => {
    const { result } = renderHook(() => useMergedTheme({ placeholderClipOpacity: 0 }));
    expect(result.current.placeholderClipOpacity).toBe(0);
  });
});

describe('usePlaybackPhase (#726)', () => {
  it('starts stopped; play, pause and stop move it, isPlaying derived', () => {
    const { result } = renderHook(() => usePlaybackPhase());
    expect(result.current.phase).toBe('stopped');
    expect(result.current.isPlaying).toBe(false);

    act(() => result.current.setIsPlaying(true));
    expect(result.current.phase).toBe('playing');
    expect(result.current.isPlaying).toBe(true);

    act(() => result.current.markPaused());
    expect(result.current.phase).toBe('paused');
    expect(result.current.isPlaying).toBe(false);

    // Every end of playback but a pause is a stop, also from paused.
    act(() => result.current.setIsPlaying(false));
    expect(result.current.phase).toBe('stopped');
  });

  it('a pause while stopped stays stopped, and one while paused changes nothing', () => {
    const { result } = renderHook(() => usePlaybackPhase());
    act(() => result.current.markPaused());
    expect(result.current.phase).toBe('stopped');

    act(() => result.current.setIsPlaying(true));
    act(() => result.current.markPaused());
    const paused = result.current;
    act(() => result.current.markPaused());
    expect(result.current.phase).toBe('paused');
    // No new state: the value keeps its identity.
    expect(result.current).toBe(paused);
  });

  it('a pause in the same batch as a play reads the play (functional update)', () => {
    const { result } = renderHook(() => usePlaybackPhase());
    act(() => {
      result.current.setIsPlaying(true);
      result.current.markPaused();
    });
    expect(result.current.phase).toBe('paused');
  });

  it('endPlayKeepingPause: playing becomes stopped, paused and stopped stay', () => {
    const { result } = renderHook(() => usePlaybackPhase());
    act(() => result.current.endPlayKeepingPause());
    expect(result.current.phase).toBe('stopped');

    act(() => result.current.setIsPlaying(true));
    act(() => result.current.markPaused());
    act(() => result.current.endPlayKeepingPause());
    expect(result.current.phase).toBe('paused');

    act(() => result.current.setIsPlaying(true));
    act(() => result.current.endPlayKeepingPause());
    expect(result.current.phase).toBe('stopped');
  });

  it('the setters keep their identity', () => {
    const { result } = renderHook(() => usePlaybackPhase());
    const { setIsPlaying, markPaused, endPlayKeepingPause } = result.current;
    act(() => setIsPlaying(true));
    act(() => markPaused());
    act(() => endPlayKeepingPause());
    expect(result.current.setIsPlaying).toBe(setIsPlaying);
    expect(result.current.markPaused).toBe(markPaused);
    expect(result.current.endPlayKeepingPause).toBe(endPlayKeepingPause);
  });
});
