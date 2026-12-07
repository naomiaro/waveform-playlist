// @vitest-environment jsdom
//
// The snap function `ClipInteractionProvider` builds and hands to the move
// modifier and to the trim path: the ruler's smallest drawn step (core's time
// table) or the beats grid, an app's own function in place of both, and none
// where the ruler draws no grid (beats mode with `snapTo: 'off'` included).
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
import { ClipInteractionOptions, useClipInteraction } from '../contexts/ClipInteractionContext';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';

afterEach(() => {
  cleanup();
  beatsContext = null;
});

type Snap = (samplePosition: number) => number;

function ui(snap: boolean | Snap | undefined, outer?: boolean | Snap) {
  const provider = (
    <ClipInteractionProvider snap={snap}>
      <div />
    </ClipInteractionProvider>
  );
  return outer === undefined ? (
    provider
  ) : (
    <ClipInteractionOptions snap={outer}>{provider}</ClipInteractionOptions>
  );
}

function read() {
  const descriptor = (dndProps.modifiers as Array<{ plugin?: unknown; options?: unknown }>).find(
    (entry) => entry.plugin === SnapToGridModifier
  );
  const options = descriptor?.options as { snap?: Snap; samplesPerPixel?: number } | undefined;
  return { modifierSnap: options?.snap, trimSnap: handlerOptions.snapSamplePosition };
}

function mount(
  samplesPerPixel: number,
  snap: boolean | Snap | 'omit' = true,
  sampleRate = 48000,
  outer?: boolean | Snap
) {
  contextValue = { samplesPerPixel, sampleRate, tracks: [] };
  handlerOptions = {};
  const view = render(ui(snap === 'omit' ? undefined : snap, outer));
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

  it("zoomed in past one sample a step, snaps to the ruler's finest step of one sample or more", () => {
    // At 0.001 samples per pixel (48000 Hz) the table's row would be 1/200000 s,
    // 0.24 samples; the ruler keeps 1/20000 s, 2.4 samples, and so does the snap.
    const { modifierSnap, trimSnap } = mount(0.001);
    for (const snap of [modifierSnap, trimSnap]) {
      expect(snap?.(13)).toBe(12); // tick 5: 12 samples
      expect(snap?.(15)).toBe(14); // tick 6: 14.4, which rounds to 14
    }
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
    view.rerender(ui(true));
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

  it('does not snap when snapTo is off: the beats ruler draws no time grid', () => {
    beatsContext = beats('off');
    const { modifierSnap, trimSnap } = mount(1024);
    expect(modifierSnap).toBeUndefined();
    expect(trimSnap).toBeUndefined();
    const descriptors = dndProps.modifiers as Array<{ plugin?: unknown }>;
    expect(descriptors.some((entry) => entry.plugin === SnapToGridModifier)).toBe(false);
  });

  it('keeps an app snap function when snapTo is off', () => {
    beatsContext = beats('off');
    const custom: Snap = (pos) => Math.round(pos / 1000) * 1000;
    const { modifierSnap, trimSnap } = mount(1024, custom);
    expect(modifierSnap).toBe(custom);
    expect(trimSnap).toBe(custom);
  });

  it('uses the timescale snap in temporal mode, whatever snapTo is', () => {
    beatsContext = { ...beats('off'), scaleMode: 'temporal' };
    const off = mount(1024);
    expect(off.modifierSnap?.(50001)).toBe(48000);
    expect(off.trimSnap?.(50001)).toBe(48000);
    cleanup();
    beatsContext = { ...beats('bar'), scaleMode: 'temporal' };
    expect(mount(1024).modifierSnap?.(50001)).toBe(48000);
  });
});

describe('an app snap function', () => {
  const custom: Snap = (pos) => Math.round(pos / 1000) * 1000;

  it('is the snap of moves and of trims when the provider is given it', () => {
    const { modifierSnap, trimSnap } = mount(1024, custom);
    expect(modifierSnap).toBe(custom);
    expect(trimSnap).toBe(custom);
    expect(trimSnap?.(12600)).toBe(13000);
  });

  it('replaces the beats snap too', () => {
    beatsContext = { scaleMode: 'beats', snapTo: 'beat', bpm: 120, timeSignature: [4, 4] };
    const { modifierSnap, trimSnap } = mount(1024, custom);
    expect(modifierSnap).toBe(custom);
    expect(trimSnap).toBe(custom);
  });
});

describe('the snap option is inherited like touchOptimized', () => {
  const custom: Snap = (pos) => pos + 1;

  it('is off when nothing sets it', () => {
    const { modifierSnap, trimSnap } = mount(1024, 'omit');
    expect(modifierSnap).toBeUndefined();
    expect(trimSnap).toBeUndefined();
  });

  it('is inherited when the provider leaves it out: true, a function, false', () => {
    expect(mount(1024, 'omit', 48000, true).modifierSnap?.(50001)).toBe(48000);
    cleanup();
    const inheritedFunction = mount(1024, 'omit', 48000, custom);
    expect(inheritedFunction.modifierSnap).toBe(custom);
    expect(inheritedFunction.trimSnap).toBe(custom);
    cleanup();
    expect(mount(1024, 'omit', 48000, false).modifierSnap).toBeUndefined();
  });

  it("is the provider's own value when it is given, whatever is above", () => {
    expect(mount(1024, false, 48000, true).modifierSnap).toBeUndefined();
    cleanup();
    const own = mount(1024, custom, 48000, true);
    expect(own.modifierSnap).toBe(custom);
    cleanup();
    expect(mount(1024, true, 48000, custom).modifierSnap?.(50001)).toBe(48000);
  });

  it('can be changed for part of the tree below the provider', () => {
    let seen: boolean | Snap | undefined;
    const Probe = () => {
      seen = useClipInteraction().snap;
      return null;
    };
    contextValue = { samplesPerPixel: 1024, sampleRate: 48000, tracks: [] };
    render(
      <ClipInteractionProvider snap>
        <Probe />
        <ClipInteractionOptions snap={false}>
          <Probe />
        </ClipInteractionOptions>
      </ClipInteractionProvider>
    );
    // The last probe rendered is the nested one: snapping is off there.
    expect(seen).toBe(false);
    cleanup();
    render(
      <ClipInteractionProvider snap>
        <ClipInteractionOptions snap={custom}>
          <Probe />
        </ClipInteractionOptions>
      </ClipInteractionProvider>
    );
    expect(seen).toBe(custom);
    cleanup();
    render(
      <ClipInteractionProvider snap>
        <ClipInteractionOptions touchOptimized>
          <Probe />
        </ClipInteractionOptions>
      </ClipInteractionProvider>
    );
    expect(seen).toBe(true);
  });
});
