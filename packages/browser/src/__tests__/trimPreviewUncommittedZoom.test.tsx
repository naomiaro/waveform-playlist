// @vitest-environment jsdom
//
// A zoom is a transition: its render can stay unfinished while the pointer goes on
// trimming. Until it commits, the held clip is drawn and snapped at the zoom that is on
// the screen. The zoom is held open here by a child that suspends in its render.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { giveScrollAreasAWidth } from './helpers/scrollAreaWidth';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React, { startTransition, use } from 'react';
import type { ClipTrack } from '@waveform-playlist/core';

const captured = vi.hoisted(() => ({
  dnd: {} as Record<string, unknown>,
  /** What each clip's channel was last drawn with, on the screen. */
  channel: {} as Record<string, { length: number; pairs: number; renderMode?: string }>,
}));

vi.mock('@waveform-playlist/ui-components', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/ui-components')>();
  const { createElement, useLayoutEffect } = await import('react');
  return {
    ...actual,
    SmartChannel: (props: React.ComponentProps<typeof actual.SmartChannel>) => {
      // On commit: a render of the unfinished zoom draws nothing on the screen.
      useLayoutEffect(() => {
        captured.channel[props.spectrogramClipId ?? '?'] = {
          length: props.length,
          pairs: props.data.length / 2,
          renderMode: props.renderMode,
        };
      });
      return createElement(actual.SmartChannel, props);
    },
  };
});
vi.mock('@dnd-kit/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/react')>();
  const { createElement, useLayoutEffect } = await import('react');
  return {
    ...actual,
    DragDropProvider: (props: React.ComponentProps<typeof actual.DragDropProvider>) => {
      // The committed handlers, as dnd-kit has them: not those of an unfinished render.
      useLayoutEffect(() => {
        captured.dnd = props as unknown as Record<string, unknown>;
      });
      return createElement(actual.DragDropProvider, props);
    },
  };
});
vi.mock('../hooks/useDragSensors', () => ({ useDragSensors: () => [] }));

import { TestProvider } from './helpers/arrangementProvider';
import { TrimPreviewContext, useEditorControls, useZoom } from '../contexts/providerContexts';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import type { TrimPreview } from '../providerInternals/useTrimPreview';
import { ComposedWaveform } from './testCompositions';
import {
  SAMPLE_RATE,
  SPP,
  inSamples,
  makeClip,
  makeTrack,
  singleAdapter,
  trimEvent,
} from './trimPreviewFixtures';

/** The zoom that stays unfinished until `finishZoom()`. */
const NEXT_SPP = 2 * SPP;
/** Where the snap of the unfinished zoom would put every edge. */
const NEXT_SNAP = 2.75 * SAMPLE_RATE;

let hold: Promise<void>;
let finishZoom: () => void;
/** The zooms whose render reached the end of the tree, finished or not. */
let rendered: number[];
let zoomOut: () => void;
let preview: () => TrimPreview | null;

/** Suspends the render it is in until `finishZoom()`. */
const Unfinished: React.FC = () => {
  use(hold);
  return null;
};

const Holder: React.FC = () => {
  const { samplesPerPixel } = useZoom();
  rendered.push(samplesPerPixel);
  return samplesPerPixel === NEXT_SPP ? <Unfinished /> : null;
};

const Probe: React.FC = () => {
  const handle = use(TrimPreviewContext);
  preview = () =>
    handle && typeof handle === 'object' ? (handle.source.getSnapshot() ?? null) : null;
  zoomOut = useEditorControls().zoomOut;
  return null;
};

const SNAPS = {
  none: undefined,
  // A snap of the app's own that depends on the zoom, as the built-in ones do.
  ofZoom: (samplesPerPixel: number) => (position: number) =>
    samplesPerPixel === SPP ? position : NEXT_SNAP,
};

const Clips: React.FC<{ snap: keyof typeof SNAPS }> = ({ snap }) => {
  const { samplesPerPixel } = useZoom();
  return (
    <ClipInteractionProvider snap={SNAPS[snap]?.(samplesPerPixel)}>
      <ComposedWaveform showClipHeaders noControls />
    </ClipInteractionProvider>
  );
};

async function mount(renderMode: ClipTrack['renderMode'], snap: keyof typeof SNAPS = 'none') {
  // Clip b: 2..3 s, from 1 s into its file.
  const tracks: ClipTrack[] = [
    { ...makeTrack('t1', [makeClip('a', 0, 1), makeClip('b', 2, 1)]), renderMode },
  ];
  const adapter = singleAdapter();
  render(
    <TestProvider
      tracks={tracks}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={SPP}
      zoomLevels={[SPP, NEXT_SPP]}
      createAdapter={adapter}
    >
      <Probe />
      <Clips snap={snap} />
      <Holder />
    </TestProvider>
  );
  await waitFor(() => expect(captured.channel.b).toBeDefined());
  await act(async () => {});
}

/** As dnd-kit 0.5.0 calls the handlers: a move inside `startTransition`. */
function dispatch(name: 'onDragStart' | 'onDragMove', event: never) {
  const handler = captured.dnd[name] as (event: never) => void;
  act(() => {
    if (name === 'onDragStart') handler(event);
    else startTransition(() => handler(event));
  });
}

/** Holds clip b's left edge 4 px in, and leaves a zoom out unfinished. */
async function holdAndZoom() {
  dispatch('onDragStart', trimEvent(0));
  dispatch('onDragMove', trimEvent(4));
  rendered = [];
  await act(async () => zoomOut());
  // The zoom has rendered the whole tree and is not on the screen.
  expect(rendered).toContain(NEXT_SPP);
}

beforeEach(() => {
  hold = new Promise((resolve) => (finishZoom = resolve));
  captured.channel = {};
  rendered = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  // jsdom lays nothing out: the scroll area gets the width the viewport starts from.
  giveScrollAreasAWidth();
});

afterEach(async () => {
  await act(async () => {
    finishZoom();
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('a held trim while a zoom has not committed', () => {
  it.each(['waveform', 'spectrogram'] as const)(
    "draws the held clip's %s at the zoom on the screen",
    async (renderMode) => {
      await mount(renderMode);
      dispatch('onDragStart', trimEvent(0));
      dispatch('onDragMove', trimEvent(8));
      const withoutZoom = captured.channel.b;
      expect(withoutZoom).toMatchObject({ pairs: withoutZoom.length, renderMode });

      await holdAndZoom();
      captured.channel = {};
      dispatch('onDragMove', trimEvent(8));

      expect(captured.channel.b).toEqual(withoutZoom);
    }
  );

  it('snaps the held edge with the grid of the zoom on the screen', async () => {
    await mount('waveform', 'ofZoom');
    await holdAndZoom();

    dispatch('onDragMove', trimEvent(8));

    expect(inSamples(preview()).startSample).toBe(2 * SAMPLE_RATE + 8 * SPP);
  });

  it('draws the clip at the new zoom once it commits', async () => {
    await mount('waveform');
    await holdAndZoom();
    const before = captured.channel.b.length;

    await act(async () => finishZoom());

    // Half as wide, give or take a pixel, in the commit of the zoom itself.
    expect(Math.abs(captured.channel.b.length - before / 2)).toBeLessThanOrEqual(1);
  });
});
