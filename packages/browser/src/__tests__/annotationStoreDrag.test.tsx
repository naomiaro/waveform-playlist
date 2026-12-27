// @vitest-environment jsdom
//
// The annotation boxes on a store that starts empty: the first annotation the
// app adds is drawn, and its edge can be dragged (#867). What the boxes draw
// when an edge is released (#855).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import React, { startTransition, useLayoutEffect } from 'react';
import type { DragStartEvent, DragMoveEvent, DragEndEvent } from '@dnd-kit/abstract';

const dragProviderProps = vi.hoisted(
  () =>
    [] as {
      onDragStart?: (event: unknown) => void;
      onDragMove?: (event: unknown) => void;
      onDragEnd?: (event: unknown) => void;
    }[]
);

vi.mock('@dnd-kit/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/react')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    DragDropProvider: (props: React.ComponentProps<typeof actual.DragDropProvider>) => {
      dragProviderProps.push(props as (typeof dragProviderProps)[number]);
      return createElement(actual.DragDropProvider, props);
    },
  };
});

import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import { TestProvider, adapterFactory } from './helpers/arrangementProvider';
import {
  AnnotationIntegrationContext,
  type AnnotationIntegration,
  type AnnotationBoxIntegrationProps,
  type AnnotationBoxesWrapperIntegrationProps,
} from '../AnnotationIntegrationContext';
import { WaveformAnnotationBoxes } from '../components/WaveformAnnotationBoxes';
import { WaveformExtentContext } from '../components/waveformLayoutContext';

// 1 px = 0.01 s
const SAMPLE_RATE = 1000;
const SAMPLES_PER_PIXEL = 10;

/** Every place a box was drawn at, in pixels, in the order of the commits. */
const drawn: string[] = [];

const FakeBox: React.FC<AnnotationBoxIntegrationProps> = (props) => {
  const place = `${props.annotationId} ${props.startPosition}-${props.endPosition}`;
  useLayoutEffect(() => {
    drawn.push(place);
  });
  return <button data-box={props.annotationId} />;
};
const FakeWrapper: React.FC<AnnotationBoxesWrapperIntegrationProps> = (props) => (
  <div>{props.children}</div>
);
const INTEGRATION = {
  AnnotationBox: FakeBox,
  AnnotationBoxesWrapper: FakeWrapper,
  AnnotationText: () => null,
} as unknown as AnnotationIntegration;

const dragSource = { data: { annotationId: 'a', edge: 'end' as const } };

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  dragProviderProps.length = 0;
  drawn.length = 0;
  vi.restoreAllMocks();
});

describe('WaveformAnnotationBoxes on a store that starts empty', () => {
  it('draws the first annotation the app adds, and its edge can be dragged', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const store = createAnnotationStore();
    const { container } = render(
      <AnnotationIntegrationContext value={INTEGRATION}>
        <TestProvider
          sampleRate={SAMPLE_RATE}
          samplesPerPixel={SAMPLES_PER_PIXEL}
          zoomLevels={[SAMPLES_PER_PIXEL]}
          createAdapter={adapterFactory(SAMPLE_RATE).createAdapter}
          annotationStore={store}
          annotationList={{ editable: true }}
        >
          <WaveformExtentContext
            value={{ displayDuration: 60, tracksFullWidth: 6000, annotationEdgeEnd: 60 }}
          >
            <WaveformAnnotationBoxes />
          </WaveformExtentContext>
        </TestProvider>
      </AnnotationIntegrationContext>
    );
    expect(container.querySelectorAll('[data-box]').length).toBe(0);

    const first: AnnotationData = { id: 'a', start: 1, end: 2, lines: ['a'] };
    await act(async () => {
      store.update((c) => [...c, first]);
    });
    expect(container.querySelectorAll('[data-box="a"]').length).toBe(1);

    const handlers = dragProviderProps[dragProviderProps.length - 1];
    act(() => {
      handlers.onDragStart?.({ operation: { source: dragSource } } as unknown as DragStartEvent);
    });
    act(() => {
      handlers.onDragMove?.({
        operation: {
          source: dragSource,
          position: { initial: { x: 100 }, current: { x: 100 } },
        },
        to: { x: 150, y: 0 },
      } as unknown as DragMoveEvent);
    });
    act(() => {
      handlers.onDragEnd?.({ operation: {}, canceled: false } as unknown as DragEndEvent);
    });

    expect(store.getAnnotations()[0].end).toBeCloseTo(2.5, 5);
  });

  it('a release through the boxes keeps an annotation the app added during the drag', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const store = createAnnotationStore([{ id: 'a', start: 1, end: 2, lines: ['a'] }]);
    render(
      <AnnotationIntegrationContext value={INTEGRATION}>
        <TestProvider
          sampleRate={SAMPLE_RATE}
          samplesPerPixel={SAMPLES_PER_PIXEL}
          zoomLevels={[SAMPLES_PER_PIXEL]}
          createAdapter={adapterFactory(SAMPLE_RATE).createAdapter}
          annotationStore={store}
          annotationList={{ editable: true }}
        >
          <WaveformExtentContext
            value={{ displayDuration: 60, tracksFullWidth: 6000, annotationEdgeEnd: 60 }}
          >
            <WaveformAnnotationBoxes />
          </WaveformExtentContext>
        </TestProvider>
      </AnnotationIntegrationContext>
    );
    const handlers = dragProviderProps[dragProviderProps.length - 1];
    act(() => {
      handlers.onDragStart?.({ operation: { source: dragSource } } as unknown as DragStartEvent);
    });
    act(() => {
      handlers.onDragMove?.({
        operation: {
          source: dragSource,
          position: { initial: { x: 100 }, current: { x: 100 } },
        },
        to: { x: 150, y: 0 },
      } as unknown as DragMoveEvent);
    });
    await act(async () => {
      store.update((c) => [...c, { id: 'x', start: 8, end: 9, lines: ['x'] }]);
    });
    act(() => {
      handlers.onDragEnd?.({ operation: {}, canceled: false } as unknown as DragEndEvent);
    });

    expect(store.getAnnotations().map((a) => a.id)).toEqual(['a', 'x']);
    expect(store.getAnnotations()[0].end).toBeCloseTo(2.5, 5);
  });
});

// #855: dnd-kit calls `onDragMove` and `onDragEnd` inside `startTransition`,
// where a state update renders later than a `useSyncExternalStore` change. A
// handler called directly is in no transition: the store's change and the
// cleared preview are drawn together then, whatever the code does.
describe('an edge released as dnd-kit releases it (#855)', () => {
  const handlers = () => dragProviderProps[dragProviderProps.length - 1];
  const release = () =>
    startTransition(() => handlers().onDragEnd?.({ operation: {}, canceled: false }));

  /** Two linked boxes, with the edge between them dragged from 200 px to 250 px. */
  async function dragLinkedEdge() {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const store = createAnnotationStore([
      { id: 'a', start: 1, end: 2, lines: ['a'] },
      { id: 'b', start: 2, end: 4, lines: ['b'] },
    ]);
    render(
      <AnnotationIntegrationContext value={INTEGRATION}>
        <TestProvider
          sampleRate={SAMPLE_RATE}
          samplesPerPixel={SAMPLES_PER_PIXEL}
          zoomLevels={[SAMPLES_PER_PIXEL]}
          createAdapter={adapterFactory(SAMPLE_RATE).createAdapter}
          annotationStore={store}
          annotationList={{ editable: true, linkEndpoints: true }}
        >
          <WaveformExtentContext
            value={{ displayDuration: 60, tracksFullWidth: 6000, annotationEdgeEnd: 60 }}
          >
            <WaveformAnnotationBoxes />
          </WaveformExtentContext>
        </TestProvider>
      </AnnotationIntegrationContext>
    );
    await act(async () => {});
    expect(drawn.slice(-2)).toEqual(['a 100-200', 'b 200-400']);

    act(() => handlers().onDragStart?.({ operation: { source: dragSource } }));
    drawn.length = 0;
    act(() =>
      startTransition(() =>
        handlers().onDragMove?.({
          operation: {
            source: dragSource,
            position: { initial: { x: 100 }, current: { x: 100 } },
          },
          to: { x: 150, y: 0 },
        })
      )
    );
    expect(drawn).toEqual(['a 100-250', 'b 250-400']);
    drawn.length = 0;
    return store;
  }

  it('draws neither box where it was before the drag, under act()', async () => {
    const store = await dragLinkedEdge();

    act(release);

    expect(drawn).toEqual(['a 100-250', 'b 250-400']);
    expect(store.getAnnotations().map((a) => [a.start, a.end])).toEqual([
      [1, 2.5],
      [2.5, 4],
    ]);
  });

  it('draws neither box where it was before the drag, from a task of its own (no act())', async () => {
    await dragLinkedEdge();
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      await new Promise<void>((done) =>
        setTimeout(() => {
          release();
          done();
        }, 0)
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    }

    expect(drawn).toEqual(['a 100-250', 'b 250-400']);
  });
});
