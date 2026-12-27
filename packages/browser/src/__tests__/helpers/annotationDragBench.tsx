// An annotation edge drag through `useAnnotationDragHandlers` under a real
// `WebAudioProvider`, whose adapter converts with a tempo map (#1099).
import { act, waitFor } from '@testing-library/react';
import { expect } from 'vitest';
import React, { useLayoutEffect, useSyncExternalStore } from 'react';
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/abstract';
import {
  createAnnotationStore,
  createClipFromSeconds,
  createTrack,
  createValueSource,
  type AnnotationData,
  type AnnotationStoreOptions,
  type AudioClip,
  type MusicalTime,
  type SnapTo,
} from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';
import { BeatsAndBarsProvider } from '@waveform-playlist/ui-components';
import { createEdgeTempoMap } from '../../../../../scripts/testing/annotation-edge-steps.mjs';
import { ClipInteractionOptions, type SnapFunction } from '../../contexts/ClipInteractionContext';
import {
  useEditorControls,
  useEngineRefs,
  usePlaybackControls,
  useZoom,
} from '../../contexts/providerContexts';
import { useAnnotationDragHandlers } from '../../hooks/useAnnotationDragHandlers';
import { useAnnotationKeyboardControls } from '../../hooks/useAnnotationKeyboardControls';
import {
  recordingAdapter,
  renderWithArrangement,
  type RecordingAdapter,
} from './arrangementProvider';

/** With tempos at ticks and `musicalTime`, as the native adapter; 960 ticks to a beat. */
export function mapAdapter(): RecordingAdapter {
  const map = createEdgeTempoMap();
  const adapter = Object.assign(recordingAdapter(), {
    ppqn: map.ppqn,
    setTempo: (bpm: number, tick?: number) => map.setTempo(bpm, tick),
    ticksToSeconds: (ticks: number) => map.ticksToSeconds(ticks),
    secondsToTicks: (seconds: number) => Math.round(map.secondsToTicks(seconds)),
    secondsToTicksExact: (seconds: number) => map.secondsToTicks(seconds),
  });
  return Object.defineProperty(adapter, 'musicalTime', {
    get: () => map.musicalTime,
    set: (time: MusicalTime) => {
      map.musicalTime = time;
    },
  });
}

/** In ticks; the seconds are the provider's to derive. */
export const inTicks = (id: string, startTick: number, endTick: number): AnnotationData => ({
  id,
  start: startTick / 960,
  end: endTick / 960,
  startTick,
  endTick,
  lines: [id],
});

export interface BenchOptions {
  list: readonly AnnotationData[];
  hasPreview?: boolean;
  linkEndpoints?: boolean;
  snap?: SnapTo | SnapFunction;
  /** Set on the first engine: each from its tick on. */
  tempos?: readonly { bpm: number; tick: number }[];
  makeAdapter?: () => RecordingAdapter;
  /** The tempo of the ruler drawn. */
  rulerBpm?: number;
  /** The app's rule over the store's changes. */
  beforeChange?: AnnotationStoreOptions['beforeChange'];
  children?: React.ReactNode;
}

/** 100 px to a second; `editor().zoomOut()` makes it 50. */
export async function mountDragBench({
  list,
  hasPreview = true,
  linkEndpoints = true,
  snap = 'off',
  tempos = [],
  makeAdapter = mapAdapter,
  rulerBpm = 60,
  beforeChange,
  children,
}: BenchOptions) {
  const store = createAnnotationStore(list, { beforeChange });
  let handlers!: ReturnType<typeof useAnnotationDragHandlers>;
  let keys!: ReturnType<typeof useAnnotationKeyboardControls>;
  const { source: active, publish: select } = createValueSource<string | null>(null);
  let engineRef!: React.RefObject<EditorEngine | null>;
  let editor!: ReturnType<typeof useEditorControls>;
  let preview!: () => readonly AnnotationData[] | null;
  const Boxes: React.FC = () => {
    const { annotationPreview } = usePlaybackControls();
    engineRef = useEngineRefs().playoutRef;
    editor = useEditorControls();
    preview = annotationPreview.source.getSnapshot;
    const drawn = useAnnotationDragHandlers({
      store,
      samplesPerPixel: useZoom().samplesPerPixel,
      sampleRate: 48000,
      duration: Infinity,
      linkEndpoints,
      preview: hasPreview ? annotationPreview : undefined,
    });
    // The committed ones, as dnd-kit has them.
    useLayoutEffect(() => {
      handlers = drawn;
    });
    const activeAnnotationId = useSyncExternalStore(active.subscribe, active.getSnapshot);
    keys = useAnnotationKeyboardControls({
      store,
      activeAnnotationId,
      duration: Infinity,
      linkEndpoints,
      editable: true,
    });
    return null;
  };
  const clip = createClipFromSeconds({ start: 2, duration: 1, sourceDuration: 1 });
  const factory = (make: () => RecordingAdapter) => async () => make();
  const view = renderWithArrangement([createTrack({ name: 't', clips: [clip] })], {
    createAdapter: factory(makeAdapter),
    annotationStore: store,
    annotationList: { editable: true, linkEndpoints },
    samplesPerPixel: 480,
    zoomLevels: [480, 960],
    children: (
      <BeatsAndBarsProvider bpm={rulerBpm} timeSignature={[4, 4]}>
        <ClipInteractionOptions snap={snap}>
          <Boxes />
          {children}
        </ClipInteractionOptions>
      </BeatsAndBarsProvider>
    ),
  });
  const arrived = async () => {
    await waitFor(() => expect(engineRef.current).not.toBeNull());
    await act(async () => {});
  };
  await arrived();
  act(() => {
    engineRef.current!.setTempo(60);
    for (const { bpm, tick } of tempos) engineRef.current!.setTempo(bpm, tick);
  });
  let source: object = {};
  const operation = () => ({
    source,
    position: { initial: { x: 0 }, current: { x: 0 } },
  });
  return {
    store,
    view,
    engine: () => engineRef.current,
    editor: () => editor,
    clip: () => view.arrangement.getTracks()[0].clips[0] as AudioClip,
    /** The old engine is gone; the next one is not there yet. */
    leave: (make = makeAdapter) => {
      act(() => view.update({ createAdapter: factory(make) }));
      expect(engineRef.current).toBeNull();
    },
    arrived,
    /** The provider's option; the edge that is held is not told (`disable`). */
    setEditable: (editable: boolean) =>
      act(() => view.update({ annotationList: { editable, linkEndpoints } })),
    /** As dnd-kit has the source once its box is not `editable`. */
    disable: () => {
      source = { ...source, disabled: true };
    },
    /**
     * `element`: the edge that is pressed, where the release asks for it. `stop`:
     * that of the manager, which dnd-kit gives the handler too.
     */
    start: (id: string, edge: 'start' | 'end', element?: Element, stop?: () => void) => {
      const data = { annotationId: id, edge };
      source = { data, element };
      const manager = stop && ({ actions: { stop } } as never);
      act(() =>
        handlers.onDragStart({ operation: operation() } as unknown as DragStartEvent, manager)
      );
    },
    move: (px: number) =>
      act(() =>
        handlers.onDragMove({ operation: operation(), to: { x: px } } as unknown as DragMoveEvent)
      ),
    end: (canceled: boolean) =>
      act(() =>
        handlers.onDragEnd({ canceled, operation: operation() } as unknown as DragEndEvent)
      ),
    /** One boundary key, with `id` selected. */
    press: (id: string, key: '[' | ']' | '{' | '}') => {
      act(() => select(id));
      act(() => keys.shortcuts.find((s) => s.key === key)!.action());
    },
    preview: () => preview(),
    shown: () => preview() ?? store.getAnnotations(),
  };
}
