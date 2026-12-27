// @vitest-environment jsdom
//
// The engine leaves during a drag of an annotation edge (a new `createAdapter`,
// an unmount): the drag is cancelled, as `<daw-editor>` cancels it (#1099).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/abstract';
import {
  createAnnotationStore,
  type AnnotationData,
  type AnnotationStore,
  type AnnotationStoreOptions,
} from '@waveform-playlist/core';
import { createArrangement, type EditorEngine } from '@waveform-playlist/engine';
import { recordingAdapter, renderWithArrangement } from './helpers/arrangementProvider';
import { useAnnotationDragHandlers } from '../hooks/useAnnotationDragHandlers';
import { useAdapterSource } from '../providerInternals/useAdapterSource';
import { useEngineRefs, usePlaybackControls } from '../contexts/providerContexts';

const annotation = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
const LIST = [annotation('a', 0, 1), annotation('b', 1, 2)];

let handlers: ReturnType<typeof useAnnotationDragHandlers>;
let engineRef: React.RefObject<EditorEngine | null>;
let shown: () => readonly AnnotationData[] | null;

/** A row of boxes of the app's own: 100 px to a second. */
const Boxes: React.FC<{ store: AnnotationStore; hasPreview: boolean }> = ({
  store,
  hasPreview,
}) => {
  const { annotationPreview } = usePlaybackControls();
  engineRef = useEngineRefs().playoutRef;
  shown = annotationPreview.source.getSnapshot;
  handlers = useAnnotationDragHandlers({
    store,
    samplesPerPixel: 480,
    sampleRate: 48000,
    duration: Infinity,
    linkEndpoints: true,
    preview: hasPreview ? annotationPreview : undefined,
  });
  return null;
};

const operation = {
  source: { data: { annotationId: 'a', edge: 'end' } },
  position: { initial: { x: 0 }, current: { x: 0 } },
};
const start = () => act(() => handlers.onDragStart({ operation } as unknown as DragStartEvent));
const move = (px: number) =>
  act(() => handlers.onDragMove({ operation, to: { x: px } } as unknown as DragMoveEvent));
const release = () =>
  act(() => handlers.onDragEnd({ operation: {}, canceled: false } as unknown as DragEndEvent));

async function mount(hasPreview: boolean, options?: AnnotationStoreOptions) {
  const store = createAnnotationStore(LIST, options);
  const newAdapter = () => async () => recordingAdapter();
  const view = renderWithArrangement([], {
    createAdapter: newAdapter(),
    annotationStore: store,
    children: <Boxes store={store} hasPreview={hasPreview} />,
  });
  await waitFor(() => expect(engineRef.current).not.toBeNull());
  return {
    store,
    view,
    /** The old engine is gone; the next one is not there yet. */
    leave: () => {
      act(() => view.update({ createAdapter: newAdapter() }));
      expect(engineRef.current).toBeNull();
    },
    arrive: async () => {
      await waitFor(() => expect(engineRef.current).not.toBeNull());
      await act(async () => {});
    },
  };
}

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe.each([true, false])('an annotation edge drag (preview: %s)', (hasPreview) => {
  it('is cancelled when the engine leaves: the edges go back, and later moves do nothing', async () => {
    const { store, leave, arrive } = await mount(hasPreview);
    start();
    move(50);
    expect((shown() ?? store.getAnnotations()).map((a) => a.end)).toEqual([1.5, 2]);
    leave();
    expect(shown()).toBeNull();
    expect(store.getAnnotations()).toEqual(LIST);
    move(60);
    await arrive();
    move(70);
    release();
    expect(shown()).toBeNull();
    expect(store.getAnnotations()).toEqual(LIST);
  });

  it('the next drag works with the engine that arrived', async () => {
    const { store, leave, arrive } = await mount(hasPreview);
    start();
    leave();
    await arrive();
    start();
    move(50);
    release();
    expect(store.getAnnotations().map((a) => [a.start, a.end])).toEqual([
      [0, 1.5],
      [1.5, 2],
    ]);
  });

  it('the provider unmounts: the edges are back', async () => {
    const { store, view } = await mount(hasPreview);
    start();
    move(50);
    act(() => view.unmount());
    expect(store.getAnnotations()).toEqual(LIST);
  });
});

it('a rule of the app that throws stops neither the disposal nor the next engine', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  let isBroken = false;
  const { leave, arrive } = await mount(false, {
    beforeChange: (next) => {
      if (isBroken) throw new Error('rule');
      return next;
    },
  });
  start();
  move(50);
  const engine = engineRef.current!;
  const dispose = vi.spyOn(engine, 'dispose');
  isBroken = true;
  leave();
  isBroken = false;
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls).toEqual([
    ['[waveform-playlist] Error as the engine was leaving:', new Error('rule')],
  ]);
  await arrive();
  expect(engineRef.current).not.toBe(engine);
});

it('`onLeaves` calls each listener until it unsubscribes, one added twice too', () => {
  const arrangement = createArrangement();
  const { result } = renderHook(() =>
    useAdapterSource({ current: null }, { current: null }, arrangement)
  );
  const { source, leaves } = result.current;
  const listener = vi.fn();
  const off = source.onLeaves(listener);
  source.onLeaves(listener);
  leaves();
  expect(listener).toHaveBeenCalledTimes(2);
  off();
  leaves();
  expect(listener).toHaveBeenCalledTimes(3);
});
