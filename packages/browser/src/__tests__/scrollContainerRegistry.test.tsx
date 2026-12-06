// @vitest-environment jsdom
//
// #803: every view under one provider registers its scrolling element with
// `registerScrollContainer` (a React 19 ref callback with cleanup), and
// `getScrollContainers()` lists them in registration order. The provider gives
// each element a number on its first registration (`getViewNumber`).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, act, cleanup, renderHook } from '@testing-library/react';
import React, { Activity, StrictMode, useCallback, useState } from 'react';
import { flushSync } from 'react-dom';
import WaveformData from 'waveform-data';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { WaveformFrame } from '@waveform-playlist/ui-components';
import { MediaElementProvider } from '../MediaElementProvider';
import { WaveformRoot } from '../components/WaveformRoot';
import { MediaElementWaveformRoot } from '../components/MediaElementWaveformRoot';
import { usePlaybackControls } from '../contexts/providerContexts';
import type { PlaybackControlsContextValue } from '../contexts/providerContexts';
import { useScrollFollow } from '../providerInternals/useScrollFollow';
import { renderWithArrangement } from './helpers/arrangementProvider';

afterEach(async () => {
  await act(async () => cleanup());
});

let controls: PlaybackControlsContextValue;
let readerRenders = 0;
const Reader: React.FC = () => {
  controls = usePlaybackControls();
  readerRenders++;
  return null;
};
const READER = <Reader />;

// By identity: `toEqual` compares DOM nodes with `isEqualNode`, so two empty
// elements are equal in either order.
function expectSame<T>(actual: readonly T[], expected: readonly T[]) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((element, i) => expect(actual[i]).toBe(element));
}

const scrollElements = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-container]'));

describe('useScrollFollow: the registry (#803)', () => {
  it('lists elements in registration order and numbers each one once', async () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const removeA = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    expectSame(result.current.getScrollContainers(), [a, b]);
    expect(result.current.getViewNumber(a)).toBe(1);
    expect(result.current.getViewNumber(b)).toBe(2);

    removeA?.();
    // Out of the list at once.
    expectSame(result.current.getScrollContainers(), [b]);
    await act(async () => {});
    // Registered again in a later task: last, with the number it had.
    result.current.registerScrollContainer(a);
    expectSame(result.current.getScrollContainers(), [b, a]);
    expect(result.current.getViewNumber(a)).toBe(1);
  });

  it('keeps the place of an element removed and registered again in the same task', () => {
    // What React does with a ref callback whose identity changed (an inline
    // one), and in StrictMode: the old cleanup, then the new callback.
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const removeA = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    removeA?.();
    result.current.registerScrollContainer(a);
    expectSame(result.current.getScrollContainers(), [a, b]);
  });

  it('lists the element again when it is registered after a read made while it was leaving', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const removeA = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    removeA?.();
    expectSame(result.current.getScrollContainers(), [b]);
    result.current.registerScrollContainer(a);
    expectSame(result.current.getScrollContainers(), [a, b]);
  });

  it('keeps the same array when an element leaves and comes back with nothing else changed', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    let removeA = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(document.createElement('div'));
    const before = result.current.getScrollContainers();
    removeA?.();
    removeA = result.current.registerScrollContainer(a);
    expect(result.current.getScrollContainers()).toBe(before);
  });

  it('builds nothing on a read when nothing changed since the last read (the animation loops read every frame)', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    result.current.registerScrollContainer(document.createElement('div'));
    const list = result.current.getScrollContainers();
    const keys = vi.spyOn(Map.prototype, 'keys');
    try {
      expect(result.current.getScrollContainers()).toBe(list);
      expect(result.current.getScrollContainers()).toBe(list);
      expect(keys).not.toHaveBeenCalled();
    } finally {
      keys.mockRestore();
    }
  });

  it('builds the list when a removal settles, so the cached array holds no element that left', async () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const removeA = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    result.current.getScrollContainers();
    removeA?.();
    await act(async () => {});
    // No read since the removal: the settle built the list.
    const keys = vi.spyOn(Map.prototype, 'keys');
    try {
      expectSame(result.current.getScrollContainers(), [b]);
      expect(keys).not.toHaveBeenCalled();
    } finally {
      keys.mockRestore();
    }
  });

  it('ignores a removal that is not the current registration: called twice, or an older attachment', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const first = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    first?.();
    result.current.registerScrollContainer(a);
    // The first registration's removal again: the element is registered anew.
    first?.();
    expectSame(result.current.getScrollContainers(), [a, b]);
    // An older attachment's removal while a newer one is current.
    const older = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(a);
    older?.();
    expectSame(result.current.getScrollContainers(), [a, b]);
  });

  it('keeps one entry, in its first place, for an element registered twice', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const removeA1 = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    const removeA2 = result.current.registerScrollContainer(a);
    expectSame(result.current.getScrollContainers(), [a, b]);
    removeA1?.();
    removeA2?.();
    expectSame(result.current.getScrollContainers(), [b]);
  });

  it('returns undefined for null, and no number for null or an element never registered', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    // Empty and frozen before any view registers.
    expect(result.current.getScrollContainers()).toHaveLength(0);
    expect(Object.isFrozen(result.current.getScrollContainers())).toBe(true);
    expect(result.current.registerScrollContainer(null)).toBeUndefined();
    expect(result.current.getViewNumber(null)).toBeUndefined();
    expect(result.current.getViewNumber(document.createElement('div'))).toBeUndefined();
  });

  it('gives a frozen array that keeps its identity until the set changes', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    result.current.registerScrollContainer(a);
    const first = result.current.getScrollContainers();
    expect(Object.isFrozen(first)).toBe(true);
    expect(result.current.getScrollContainers()).toBe(first);
    result.current.registerScrollContainer(document.createElement('div'));
    expect(result.current.getScrollContainers()).not.toBe(first);
  });

  it('does not render when views in the same document register and leave', async () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return useScrollFollow(true);
    });
    const before = renders;
    await act(async () => {
      const removeA = result.current.registerScrollContainer(document.createElement('div'));
      result.current.registerScrollContainer(document.createElement('div'));
      removeA?.();
    });
    expect(renders).toBe(before);
    expectSame(result.current.containerDocuments, [document]);
  });

  it('follows the documents the views are in, and goes back to the page with none', async () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const otherDocument = frame.contentDocument!;
    const inFrame = otherDocument.createElement('div');
    let remove: (() => void) | undefined;
    // A join is settled a microtask later too.
    await act(async () => {
      remove = result.current.registerScrollContainer(inFrame);
    });
    expectSame(result.current.containerDocuments, [otherDocument]);
    expect(Object.isFrozen(result.current.containerDocuments)).toBe(true);
    // Settled a microtask after the removal.
    await act(async () => remove?.());
    expectSame(result.current.containerDocuments, [document]);
    expect(Object.isFrozen(result.current.containerDocuments)).toBe(true);
    frame.remove();
  });
});

describe('useScrollFollow: the documents follow the registered elements (#803)', () => {
  function frameDocument() {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    return { frame, frameDocument: frame.contentDocument! };
  }

  it('a view joining while a view of another document re-attaches', async () => {
    const { frame, frameDocument: other } = frameDocument();
    const { result } = renderHook(() => useScrollFollow(true));
    const inFrame = other.createElement('div');
    const onPage = document.createElement('div');
    let removeInFrame: (() => void) | undefined;
    await act(async () => {
      removeInFrame = result.current.registerScrollContainer(inFrame);
    });
    await act(async () => {
      removeInFrame?.();
      result.current.registerScrollContainer(onPage);
      removeInFrame = result.current.registerScrollContainer(inFrame);
    });
    expectSame(result.current.getScrollContainers(), [inFrame, onPage]);
    expect(new Set(result.current.containerDocuments)).toEqual(new Set([other, document]));
    frame.remove();
  });

  it('keeps the document of a view that is re-attaching while another view joins, in every render', async () => {
    const { frame, frameDocument: other } = frameDocument();
    const rendered: Document[][] = [];
    const { result } = renderHook(() => {
      const scrollFollow = useScrollFollow(true);
      rendered.push([...scrollFollow.containerDocuments]);
      return scrollFollow;
    });
    const inFrame = other.createElement('div');
    let removeInFrame: (() => void) | undefined;
    await act(async () => {
      removeInFrame = result.current.registerScrollContainer(inFrame);
    });
    rendered.length = 0;
    await act(async () => {
      removeInFrame?.();
      // A render forced between the two attaches (React itself renders after
      // the commit): the re-attaching view's document is in every state.
      flushSync(() => {
        result.current.registerScrollContainer(document.createElement('div'));
      });
      removeInFrame = result.current.registerScrollContainer(inFrame);
    });
    expect(rendered.length).toBeGreaterThan(0);
    for (const documents of rendered) expect(documents).toContain(other);
    frame.remove();
  });

  it('an element moved to another document and registered again in the same task', async () => {
    const { frame, frameDocument: other } = frameDocument();
    const { result } = renderHook(() => useScrollFollow(true));
    const element = document.createElement('div');
    let remove: (() => void) | undefined;
    await act(async () => {
      remove = result.current.registerScrollContainer(element);
    });
    await act(async () => {
      remove?.();
      other.body.appendChild(other.adoptNode(element));
      remove = result.current.registerScrollContainer(element);
    });
    expectSame(result.current.containerDocuments, [other]);
    frame.remove();
  });

  it('sets no new documents when only their order changes', async () => {
    const { frame, frameDocument: other } = frameDocument();
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return useScrollFollow(true);
    });
    let removeFirst: (() => void) | undefined;
    await act(async () => {
      removeFirst = result.current.registerScrollContainer(document.createElement('div'));
      result.current.registerScrollContainer(other.createElement('div'));
      result.current.registerScrollContainer(document.createElement('div'));
    });
    const documents = result.current.containerDocuments;
    const before = renders;
    // page, frame becomes frame, page: the same set.
    await act(async () => removeFirst?.());
    expect(result.current.containerDocuments).toBe(documents);
    expect(renders).toBe(before);
    frame.remove();
  });
});

describe('useScrollFollow: an inline ref callback in an iframe (#803)', () => {
  it('does not render the provider when the view leaves and comes back in one task', async () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return useScrollFollow(true);
    });
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const inFrame = frame.contentDocument!.createElement('div');
    let remove: (() => void) | undefined;
    await act(async () => {
      remove = result.current.registerScrollContainer(inFrame);
    });
    const before = renders;
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        remove?.();
        remove = result.current.registerScrollContainer(inFrame);
      });
    }
    expect(renders).toBe(before);
    expectSame(result.current.getScrollContainers(), [inFrame]);
    frame.remove();
  });
});

describe('views register under WebAudioProvider (#803)', () => {
  it('lists two views in mount order with numbers 1 and 2', () => {
    const { container } = renderWithArrangement([], {
      children: (
        <>
          {READER}
          <WaveformRoot />
          <WaveformRoot />
        </>
      ),
    });
    const [first, second] = scrollElements(container);
    expectSame(controls.getScrollContainers(), [first, second]);
    expect(controls.getViewNumber(first)).toBe(1);
    expect(controls.getViewNumber(second)).toBe(2);
  });

  it('keeps the other view when one unmounts, and puts a remounted one last with a new number', async () => {
    const view = (showFirst: boolean) => (
      <>
        {READER}
        {showFirst && <WaveformRoot key="first" />}
        <WaveformRoot key="second" />
      </>
    );
    const result = renderWithArrangement([], { children: view(true) });
    const second = scrollElements(result.container)[1];
    await act(async () => result.update({ children: view(false) }));
    expectSame(controls.getScrollContainers(), [second]);

    await act(async () => result.update({ children: view(true) }));
    const remounted = scrollElements(result.container)[0];
    expectSame(controls.getScrollContainers(), [second, remounted]);
    expect(controls.getViewNumber(remounted)).toBe(3);

    await act(async () => result.update({ children: READER }));
    expectSame(controls.getScrollContainers(), []);
  });

  it('changes no context value when a second view registers', () => {
    const result = renderWithArrangement([], {
      children: (
        <>
          {READER}
          <WaveformRoot key="first" />
        </>
      ),
    });
    const value = controls;
    const renders = readerRenders;
    act(() =>
      result.update({
        children: (
          <>
            {READER}
            <WaveformRoot key="first" />
            <WaveformRoot key="second" />
          </>
        ),
      })
    );
    expect(controls).toBe(value);
    expect(readerRenders).toBe(renders);
    expect(controls.getScrollContainers()).toHaveLength(2);
  });

  it('keeps the order under StrictMode', () => {
    const { container } = renderWithArrangement([], {
      wrapper: StrictMode,
      children: (
        <>
          {READER}
          <WaveformRoot />
          <WaveformRoot />
        </>
      ),
    });
    const [first, second] = scrollElements(container);
    expectSame(controls.getScrollContainers(), [first, second]);
  });

  it('leaves a view hidden in <Activity> out, and puts it last with its number when shown', async () => {
    const view = (mode: 'visible' | 'hidden') => (
      <>
        {READER}
        <Activity mode={mode}>
          <WaveformRoot />
        </Activity>
        <WaveformRoot />
      </>
    );
    const result = renderWithArrangement([], { children: view('visible') });
    const [first, second] = scrollElements(result.container);
    await act(async () => result.update({ children: view('hidden') }));
    expectSame(controls.getScrollContainers(), [second]);
    await act(async () => result.update({ children: view('visible') }));
    expectSame(controls.getScrollContainers(), [second, first]);
    expect(controls.getViewNumber(first)).toBe(1);
  });
});

describe('a view built from ui-components WaveformFrame (#803)', () => {
  const StableView: React.FC = () => {
    const { registerScrollContainer } = usePlaybackControls();
    const ref = useCallback(
      (element: HTMLDivElement | null) => registerScrollContainer(element),
      [registerScrollContainer]
    );
    return <WaveformFrame scrollContainerRef={ref} />;
  };

  let rerenderInline: () => void = () => {};
  const InlineView: React.FC = () => {
    const { registerScrollContainer } = usePlaybackControls();
    const [, setCount] = useState(0);
    rerenderInline = () => setCount((n) => n + 1);
    return <WaveformFrame scrollContainerRef={(element) => registerScrollContainer(element)} />;
  };

  it('registers with a stable callback and leaves on unmount', async () => {
    const result = renderWithArrangement([], {
      children: (
        <>
          {READER}
          <StableView />
        </>
      ),
    });
    const [element] = scrollElements(result.container);
    expectSame(controls.getScrollContainers(), [element]);
    await act(async () => result.update({ children: READER }));
    expectSame(controls.getScrollContainers(), []);
  });

  it('with an inline callback, keeps its place and number across renders', async () => {
    const { container } = renderWithArrangement([], {
      children: (
        <>
          {READER}
          <InlineView />
          <StableView />
        </>
      ),
    });
    const [inline, stable] = scrollElements(container);
    expectSame(controls.getScrollContainers(), [inline, stable]);
    await act(async () => rerenderInline());
    expectSame(controls.getScrollContainers(), [inline, stable]);
    expect(controls.getViewNumber(inline)).toBe(1);
  });
});

describe('views register under MediaElementProvider (#803)', () => {
  const SAMPLE_RATE = 44100;
  const LENGTH = 400;
  const TRACK = {
    source: 'test.mp3',
    name: 'Test',
    waveformData: WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: SAMPLE_RATE,
      samples_per_pixel: 441,
      bits: 8,
      length: LENGTH,
      data: Array.from({ length: LENGTH * 2 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
    }),
  };
  const createPlayout = () =>
    ({
      addTrack() {},
      getTrack: () => undefined,
      setOnPlaybackComplete() {},
      on() {},
      off() {},
      play() {},
      pause() {},
      stop() {},
      seekTo() {},
      setPlaybackRate() {},
      getCurrentTime: () => 0,
      dispose() {},
    }) as unknown as MediaElementPlayout;

  it('lists two views in mount order', () => {
    const { container } = render(
      <MediaElementProvider track={TRACK} samplesPerPixel={441} createPlayout={createPlayout}>
        {READER}
        <MediaElementWaveformRoot />
        <MediaElementWaveformRoot />
      </MediaElementProvider>
    );
    const [first, second] = scrollElements(container);
    expectSame(controls.getScrollContainers(), [first, second]);
    expect(controls.getViewNumber(second)).toBe(2);
  });
});
