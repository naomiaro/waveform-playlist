// @vitest-environment jsdom
//
// React's timescale snap quantizes to the ruler's smallest drawn step, which
// comes from core's time table, and does not snap at all where the ruler
// draws nothing.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

const SAMPLE_RATE = 48000;

let contextValue: Record<string, unknown> = {};
const arrangement = { getTracks: () => [], subscribe: () => () => {} };
vi.mock('../contexts/providerContexts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/providerContexts')>()),
  useAudioSettings: () => contextValue,
  useZoom: () => contextValue,
  useTimeline: () => contextValue,
  useEditorControls: () => ({
    setSelectedTrackId: vi.fn(),
    reorderTrack: vi.fn(),
    setTrackDragPreview: vi.fn(),
  }),
  useArrangement: () => arrangement,
}));

let dndProps: Record<string, unknown> = {};
vi.mock('@dnd-kit/react', () => ({
  DragDropProvider: (props: Record<string, unknown> & { children: React.ReactNode }) => {
    dndProps = props;
    return <>{props.children}</>;
  },
  useDragDropManager: () => null,
  useDragDropMonitor: () => {},
}));
vi.mock('../hooks/useDragSensors', () => ({ useDragSensors: () => [] }));

// What the provider hands the drag handlers.
let handlerOptions: { snapSamplePosition?: (sample: number) => number } = {};
vi.mock('../hooks/useClipDragHandlers', () => ({
  useClipDragHandlers: (options: typeof handlerOptions) => {
    handlerOptions = options;
    return { onDragStart: () => {}, onDragMove: () => {}, onDragEnd: () => {} };
  },
}));

import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';

afterEach(() => {
  cleanup();
});

function mount(samplesPerPixel: number, snap = true) {
  contextValue = { samplesPerPixel, sampleRate: SAMPLE_RATE, tracks: [] };
  handlerOptions = {};
  render(
    <ClipInteractionProvider snap={snap}>
      <div />
    </ClipInteractionProvider>
  );
  const descriptor = (dndProps.modifiers as Array<{ plugin?: unknown; options?: unknown }>).find(
    (entry) => entry.plugin === SnapToGridModifier
  );
  return {
    modifierGrid: (descriptor?.options as { gridSamples?: number } | undefined)?.gridSamples,
    snapSamplePosition: handlerOptions.snapSamplePosition,
  };
}

describe('timescale snap grid', () => {
  it.each([
    [256, 24000],
    [1024, 48000],
    [2048, 240000],
  ])("at %i samples per pixel snaps to %i samples (the ruler's smallest step)", (spp, grid) => {
    const { modifierGrid, snapSamplePosition } = mount(spp);
    expect(modifierGrid).toBe(grid);
    expect(snapSamplePosition?.(grid * 3 + 1)).toBe(grid * 3);
    expect(snapSamplePosition?.(grid * 3 + grid * 0.6)).toBe(grid * 4);
  });

  it('does not snap where the ruler draws nothing (a null step behaves as off)', () => {
    // No pixels per second at all: the time table has no step for it.
    const { modifierGrid, snapSamplePosition } = mount(Infinity);
    expect(modifierGrid).toBeUndefined();
    expect(snapSamplePosition).toBeUndefined();
  });

  it('does not snap when snap is off', () => {
    const { modifierGrid, snapSamplePosition } = mount(1024, false);
    expect(modifierGrid).toBeUndefined();
    expect(snapSamplePosition).toBeUndefined();
  });
});
