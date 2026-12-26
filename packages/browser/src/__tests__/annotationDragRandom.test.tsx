// @vitest-environment jsdom
//
// #1099: random edge drags with what an app changes during them, the ones
// dawcore's test runs (`annotation-drag-random.test.ts`), on
// `useAnnotationDragHandlers` and on core's functions beside it.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/abstract';
import * as core from '@waveform-playlist/core';
import { useAnnotationDragHandlers } from '../hooks/useAnnotationDragHandlers';
import {
  applyAppStep,
  EDGE_DRAG_EVENTS,
  EDGE_LIST,
  EDGE_VIEW,
  edgeDragOf,
  runEdgeDrag,
} from '../../../../scripts/testing/annotation-edge-steps.mjs';
import type { EdgeDrag } from '../../../../scripts/testing/annotation-edge-steps.mjs';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function startDrag(drag: EdgeDrag, { showsOnly }: { showsOnly: boolean }) {
  const store = core.createAnnotationStore(EDGE_LIST);
  const preview = core.createValueSource<core.AnnotationData[] | null>(null);
  const { result } = renderHook(() =>
    useAnnotationDragHandlers({
      store,
      ...EDGE_VIEW,
      duration: Infinity,
      linkEndpoints: drag.linkEndpoints,
      preview: showsOnly ? preview : undefined,
    })
  );
  const data = {
    annotationId: drag.id,
    annotationIndex: EDGE_LIST.findIndex((a) => a.id === drag.id),
    edge: drag.edge,
  };
  const position = { initial: { x: 0 }, current: { x: 0 } };
  const operation = { source: { data }, position };
  act(() => result.current.onDragStart({ operation } as unknown as DragStartEvent));
  return {
    move: (px: number) =>
      act(() =>
        result.current.onDragMove({ operation, to: { x: px } } as unknown as DragMoveEvent)
      ),
    app: (step: Parameters<typeof applyAppStep>[1]) =>
      act(async () => {
        if (step.do === 'rename') store.rename!(step.id, step.to!);
        else store.update((list) => applyAppStep(list, step));
      }),
    end: (canceled: boolean) =>
      act(() => result.current.onDragEnd({ canceled } as unknown as DragEndEvent)),
    stored: () => store.getAnnotations(),
    shown: () => preview.source.getSnapshot() ?? store.getAnnotations(),
  };
}

it.each([true, false])(
  'random edge drags with changes by the app go as core says, and end when it changes the times or the id, or removes it (preview: %s)',
  async (showsOnly) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const met = new Map<string, number>();
    for (let seed = 1; seed <= 1000; seed++) {
      const drag = edgeDragOf(seed);
      const run = await runEdgeDrag(core, drag, startDrag(drag, { showsOnly }), { showsOnly });
      expect(run.difference).toBeNull();
      for (const event of run.met) met.set(event, (met.get(event) ?? 0) + 1);
      cleanup();
    }
    for (const event of EDGE_DRAG_EVENTS) {
      expect(met.get(event), event).toBeGreaterThan(20);
    }
  }
);
