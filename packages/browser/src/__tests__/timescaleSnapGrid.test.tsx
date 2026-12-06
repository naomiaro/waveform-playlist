// @vitest-environment jsdom
//
// React's timescale snap quantizes to the ruler's smallest drawn step, which
// comes from core's time table, and does not snap at all where the ruler
// draws nothing.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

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

type Step = { num: number; den: number };

function ui(snap = true) {
  return (
    <ClipInteractionProvider snap={snap}>
      <div />
    </ClipInteractionProvider>
  );
}

function read() {
  const descriptor = (dndProps.modifiers as Array<{ plugin?: unknown; options?: unknown }>).find(
    (entry) => entry.plugin === SnapToGridModifier
  );
  const options = descriptor?.options as { step?: Step; sampleRate?: number } | undefined;
  return { options, snapSamplePosition: handlerOptions.snapSamplePosition };
}

function mount(samplesPerPixel: number, snap = true, sampleRate = 48000) {
  contextValue = { samplesPerPixel, sampleRate, tracks: [] };
  handlerOptions = {};
  const view = render(ui(snap));
  return { ...read(), view };
}

describe('timescale snap grid', () => {
  it.each([
    [256, 24000],
    [1024, 48000],
    [2048, 240000],
  ])("at %i samples per pixel snaps to %i samples (the ruler's smallest step)", (spp, grid) => {
    const { options, snapSamplePosition } = mount(spp);
    expect(options?.sampleRate).toBe(48000);
    expect(snapSamplePosition?.(grid * 3 + 1)).toBe(grid * 3);
    expect(snapSamplePosition?.(grid * 3 + grid * 0.6)).toBe(grid * 4);
  });

  it('snaps to the exact tick when the step is not a whole number of samples', () => {
    // 1/200 s at 44100 Hz is 220.5 samples. Tick 1000 is sample 220500; a
    // grid rounded to 221 would put it at 221000.
    const { options, snapSamplePosition } = mount(4, true, 44100);
    expect(options?.step).toEqual({ num: 1, den: 200 });
    expect(snapSamplePosition?.(220510)).toBe(Math.round((1000 * 44100) / 200));
    expect(snapSamplePosition?.(220510)).toBe(220500);
    // And the modifier does the same for a clip dropped near that tick.
    const modifier = Object.assign(Object.create(SnapToGridModifier.prototype), {
      options: options && { mode: 'timescale', ...options, samplesPerPixel: 4 },
    });
    const moved = modifier.apply({
      transform: { x: 220510 / 4, y: 0 },
      source: { data: { startSample: 0 } },
    });
    expect(moved.x * 4).toBe(220500);
  });

  it('does not snap where the ruler draws nothing (a null step behaves as off)', () => {
    // No pixels per second at all: the time table has no step for it.
    const { options, snapSamplePosition } = mount(Infinity);
    expect(options).toBeUndefined();
    expect(snapSamplePosition).toBeUndefined();
  });

  it('does not snap when the step is under one sample', () => {
    // At 0.001 samples per pixel the step is 1/200000 s: 0.24 samples.
    const { options, snapSamplePosition } = mount(0.001);
    expect(options).toBeUndefined();
    expect(snapSamplePosition).toBeUndefined();
  });

  it('does not snap when snap is off', () => {
    const { options, snapSamplePosition } = mount(1024, false);
    expect(options).toBeUndefined();
    expect(snapSamplePosition).toBeUndefined();
  });

  it('follows a change of zoom', () => {
    const { view, options } = mount(256);
    expect(options?.step).toEqual({ num: 1, den: 2 });
    contextValue = { samplesPerPixel: 2048, sampleRate: 48000, tracks: [] };
    view.rerender(ui());
    expect(read().options?.step).toEqual({ num: 5, den: 1 });
    expect(read().snapSamplePosition?.(250000)).toBe(240000);
  });
});

describe('SnapToGridModifier timescale mode', () => {
  const apply = (options: object, x: number, startSample?: number) =>
    Object.assign(Object.create(SnapToGridModifier.prototype), {
      options: { mode: 'timescale', samplesPerPixel: 1, ...options },
    }).apply({
      transform: { x, y: 5 },
      source: { data: { startSample } },
    });

  it('snaps the absolute position and, with no start, the delta', () => {
    const options = { step: { num: 1, den: 2 }, sampleRate: 48000 };
    expect(apply(options, 24100, 0).x).toBe(24000);
    expect(apply(options, 24100, 100).x).toBe(23900);
    expect(apply(options, 36000).x).toBe(48000);
  });

  it('leaves a move alone when the step is under one sample', () => {
    const t = apply({ step: { num: 1, den: 200000 }, sampleRate: 48000 }, 12.3, 0);
    expect(t).toEqual({ x: 12.3, y: 5 });
  });
});
