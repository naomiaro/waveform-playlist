// @vitest-environment jsdom
//
// #803: every view under one provider registers its scrolling element with
// `registerScrollContainer` (a React 19 ref callback with cleanup), and
// `getScrollContainers()` lists them in registration order. The provider gives
// each element a number on its first registration (`getViewNumber`).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, afterEach } from 'vitest';
import { render, act, cleanup, renderHook } from '@testing-library/react';
import React, { Activity, StrictMode, useCallback, useState } from 'react';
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

const scrollElements = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-container]'));

describe('useScrollFollow: the registry (#803)', () => {
  it('lists elements in registration order and numbers each one once', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const removeA = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    expect(result.current.getScrollContainers()).toEqual([a, b]);
    expect(result.current.getViewNumber(a)).toBe(1);
    expect(result.current.getViewNumber(b)).toBe(2);

    removeA?.();
    expect(result.current.getScrollContainers()).toEqual([b]);
    // Registered again: last, with the number it had.
    result.current.registerScrollContainer(a);
    expect(result.current.getScrollContainers()).toEqual([b, a]);
    expect(result.current.getViewNumber(a)).toBe(1);
  });

  it('keeps one entry, in its first place, for an element registered twice', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const a = document.createElement('div');
    const b = document.createElement('div');
    const removeA1 = result.current.registerScrollContainer(a);
    result.current.registerScrollContainer(b);
    const removeA2 = result.current.registerScrollContainer(a);
    expect(result.current.getScrollContainers()).toEqual([a, b]);
    removeA1?.();
    removeA2?.();
    expect(result.current.getScrollContainers()).toEqual([b]);
  });

  it('returns undefined for null, and no number for null or an element never registered', () => {
    const { result } = renderHook(() => useScrollFollow(true));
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

  it('does not render when views in the same document register and leave', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return useScrollFollow(true);
    });
    const before = renders;
    act(() => {
      const removeA = result.current.registerScrollContainer(document.createElement('div'));
      result.current.registerScrollContainer(document.createElement('div'));
      removeA?.();
    });
    expect(renders).toBe(before);
    expect(result.current.containerDocuments).toEqual([document]);
  });

  it('follows the documents the views are in, and goes back to the page with none', () => {
    const { result } = renderHook(() => useScrollFollow(true));
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const otherDocument = frame.contentDocument!;
    const inFrame = otherDocument.createElement('div');
    let remove: (() => void) | undefined;
    act(() => {
      remove = result.current.registerScrollContainer(inFrame);
    });
    expect(result.current.containerDocuments).toEqual([otherDocument]);
    act(() => remove?.());
    expect(result.current.containerDocuments).toEqual([document]);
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
    expect(controls.getScrollContainers()).toEqual([first, second]);
    expect(controls.getViewNumber(first)).toBe(1);
    expect(controls.getViewNumber(second)).toBe(2);
  });

  it('keeps the other view when one unmounts, and puts a remounted one last with a new number', () => {
    const view = (showFirst: boolean) => (
      <>
        {READER}
        {showFirst && <WaveformRoot key="first" />}
        <WaveformRoot key="second" />
      </>
    );
    const result = renderWithArrangement([], { children: view(true) });
    const second = scrollElements(result.container)[1];
    act(() => result.update({ children: view(false) }));
    expect(controls.getScrollContainers()).toEqual([second]);

    act(() => result.update({ children: view(true) }));
    const remounted = scrollElements(result.container)[0];
    expect(controls.getScrollContainers()).toEqual([second, remounted]);
    expect(controls.getViewNumber(remounted)).toBe(3);

    act(() => result.update({ children: READER }));
    expect(controls.getScrollContainers()).toEqual([]);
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
    expect(controls.getScrollContainers()).toEqual([first, second]);
  });

  it('leaves a view hidden in <Activity> out, and puts it last with its number when shown', () => {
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
    act(() => result.update({ children: view('hidden') }));
    expect(controls.getScrollContainers()).toEqual([second]);
    act(() => result.update({ children: view('visible') }));
    expect(controls.getScrollContainers()).toEqual([second, first]);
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

  it('registers with a stable callback and leaves on unmount', () => {
    const result = renderWithArrangement([], {
      children: (
        <>
          {READER}
          <StableView />
        </>
      ),
    });
    const [element] = scrollElements(result.container);
    expect(controls.getScrollContainers()).toEqual([element]);
    act(() => result.update({ children: READER }));
    expect(controls.getScrollContainers()).toEqual([]);
  });

  it('with an inline callback, moves last on a render and keeps its number', () => {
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
    expect(controls.getScrollContainers()).toEqual([inline, stable]);
    act(() => rerenderInline());
    expect(controls.getScrollContainers()).toEqual([stable, inline]);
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
    expect(controls.getScrollContainers()).toEqual([first, second]);
    expect(controls.getViewNumber(second)).toBe(2);
  });
});
