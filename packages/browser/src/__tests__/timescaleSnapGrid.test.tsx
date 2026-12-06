// @vitest-environment jsdom
//
// The snap function `ClipInteractionProvider` builds and hands to the move
// modifier and to the trim path: the ruler's smallest drawn step (core's time
// table) or the beats grid, an app's own function in place of both, and none
// where the ruler draws no grid.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { snapSampleToStep } from '@waveform-playlist/core';

let contextValue: Record<string, unknown> = {};
// What `useBeatsAndBars` answers; null is no provider.
let beatsContext: Record<string, unknown> | null = null;
vi.mock('@waveform-playlist/ui-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/ui-components')>()),
  useBeatsAndBars: () => beatsContext,
}));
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
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';

afterEach(() => {
  cleanup();
  beatsContext = null;
});

type Snap = (samplePosition: number) => number;

function ui(snap = true, custom?: Snap) {
  const provider = (
    <ClipInteractionProvider snap={snap}>
      <div />
    </ClipInteractionProvider>
  );
  return custom ? (
    <ClipInteractionOptions snap={custom}>{provider}</ClipInteractionOptions>
  ) : (
    provider
  );
}

function read() {
  const descriptor = (dndProps.modifiers as Array<{ plugin?: unknown; options?: unknown }>).find(
    (entry) => entry.plugin === SnapToGridModifier
  );
  const options = descriptor?.options as { snap?: Snap; samplesPerPixel?: number } | undefined;
  return { modifierSnap: options?.snap, trimSnap: handlerOptions.snapSamplePosition };
}

function mount(samplesPerPixel: number, snap = true, sampleRate = 48000, custom?: Snap) {
  contextValue = { samplesPerPixel, sampleRate, tracks: [] };
  handlerOptions = {};
  const view = render(ui(snap, custom));
  return { ...read(), view };
}

describe('timescale snap', () => {
  it.each([
    [256, 24000],
    [1024, 48000],
    [2048, 240000],
  ])("at %i samples per pixel snaps to %i samples (the ruler's smallest step)", (spp, grid) => {
    const { modifierSnap, trimSnap } = mount(spp);
    for (const snap of [modifierSnap, trimSnap]) {
      expect(snap?.(grid * 3 + 1)).toBe(grid * 3);
      expect(snap?.(grid * 3 + grid * 0.6)).toBe(grid * 4);
    }
  });

  it('snaps to the exact tick when the step is not a whole number of samples', () => {
    // 1/200 s at 44100 Hz (4 samples per pixel) is 220.5 samples: tick 1000 is
    // sample 220500, where a grid rounded to 221 would give 221000.
    const { modifierSnap, trimSnap } = mount(4, true, 44100);
    expect(modifierSnap?.(220510)).toBe(220500);
    expect(trimSnap?.(220510)).toBe(220500);
    expect(modifierSnap?.(220510)).toBe(snapSampleToStep(220510, { num: 1, den: 200 }, 44100));
  });

  it('does not snap where the ruler draws nothing (a null step behaves as off)', () => {
    // No pixels per second at all: the time table has no step for it.
    const { modifierSnap, trimSnap } = mount(Infinity);
    expect(modifierSnap).toBeUndefined();
    expect(trimSnap).toBeUndefined();
  });

  it('does not snap when the step is under one sample', () => {
    // At 0.001 samples per pixel the step is 1/200000 s: 0.24 samples.
    const { modifierSnap, trimSnap } = mount(0.001);
    expect(modifierSnap).toBeUndefined();
    expect(trimSnap).toBeUndefined();
  });

  it('does not snap when snap is off', () => {
    const { modifierSnap, trimSnap } = mount(1024, false);
    expect(modifierSnap).toBeUndefined();
    expect(trimSnap).toBeUndefined();
  });

  it('follows a change of zoom', () => {
    const { view, modifierSnap } = mount(256);
    expect(modifierSnap?.(30000)).toBe(24000); // 1/2 s
    contextValue = { samplesPerPixel: 2048, sampleRate: 48000, tracks: [] };
    view.rerender(ui());
    expect(read().modifierSnap?.(250000)).toBe(240000); // 5 s
    expect(read().trimSnap?.(250000)).toBe(240000);
  });
});

describe('beats snap', () => {
  const beats = (snapTo: string) => ({
    scaleMode: 'beats',
    snapTo,
    bpm: 120,
    timeSignature: [4, 4],
  });

  it('snaps moves and trims to the beat or bar line', () => {
    beatsContext = beats('beat');
    const { modifierSnap, trimSnap } = mount(1024);
    for (const snap of [modifierSnap, trimSnap]) {
      expect(snap?.(13000)).toBe(24000); // a beat is 24000 samples at 120 bpm, 48000 Hz
    }
    beatsContext = beats('bar');
    const bar = mount(1024);
    expect(bar.modifierSnap?.(50000)).toBe(96000);
  });

  it('follows the meter', () => {
    beatsContext = { ...beats('bar'), timeSignature: [3, 4] };
    expect(mount(1024).trimSnap?.(80000)).toBe(72000); // a 3/4 bar is 72000 samples
  });

  it('does not use the beats snap when snapTo is off: the timescale one applies', () => {
    beatsContext = beats('off');
    expect(mount(1024).modifierSnap?.(50001)).toBe(48000);
  });
});

describe('an app snap function', () => {
  const custom: Snap = (pos) => Math.round(pos / 1000) * 1000;

  it('replaces the built-in snap for moves and for trims', () => {
    const { modifierSnap, trimSnap } = mount(1024, true, 48000, custom);
    expect(modifierSnap).toBe(custom);
    expect(trimSnap).toBe(custom);
    expect(trimSnap?.(12600)).toBe(13000);
  });

  it('replaces the beats snap too', () => {
    beatsContext = { scaleMode: 'beats', snapTo: 'beat', bpm: 120, timeSignature: [4, 4] };
    const { modifierSnap, trimSnap } = mount(1024, true, 48000, custom);
    expect(modifierSnap).toBe(custom);
    expect(trimSnap).toBe(custom);
  });

  it('applies without the provider flag', () => {
    const { modifierSnap, trimSnap } = mount(1024, false, 48000, custom);
    expect(modifierSnap).toBe(custom);
    expect(trimSnap).toBe(custom);
  });
});
