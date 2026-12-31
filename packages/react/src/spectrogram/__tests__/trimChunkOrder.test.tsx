// #1031: the left edge of a long spectrogram clip is dragged far. The view
// draws the clip from the trim preview before the tracks have it, and the
// chunks on screen are drawn first.
//
// The real WebAudioProvider, view, SpectrogramChannel and SpectrogramProvider;
// only the worker pool and the audio adapter are fakes. The drag handlers are
// captured from the real DragDropProvider and called as dnd-kit calls them.
import '../../__tests__/jsdom-polyfills'; // must be first: sets globals the import graph needs
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import React, { startTransition, useState } from 'react';
import type { ClipTrack } from '@waveform-playlist/core';

const captured = vi.hoisted(() => ({
  dnd: {} as Record<string, (event: never) => void>,
  /** The canvases of each draw the worker was asked for. */
  draws: [] as string[][],
}));

vi.mock('@dnd-kit/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/react')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    DragDropProvider: (props: React.ComponentProps<typeof actual.DragDropProvider>) => {
      captured.dnd = props as unknown as typeof captured.dnd;
      return createElement(actual.DragDropProvider, props);
    },
  };
});
vi.mock('../../hooks/useDragSensors', () => ({ useDragSensors: () => [] }));
vi.mock('@dawcore/spectrogram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dawcore/spectrogram')>()),
  createSpectrogramWorkerPool: () => {
    const audio = new Set<string>();
    return {
      registerAudioData: (key: string) => void audio.add(key),
      unregisterAudioData: (key: string) => void audio.delete(key),
      registeredAudioClipIds: () => [...audio],
      abortGeneration() {},
      registerCanvas() {},
      unregisterCanvas() {},
      computeFFT: async () => ({ cacheKey: 'k' }),
      renderChunks: async ({ canvasIds }: { canvasIds: string[] }) => {
        captured.draws.push(canvasIds.map((id) => id.replace(/@\d+$/, '')));
      },
      terminate() {},
    };
  },
}));

import { TestProvider } from '../../__tests__/helpers/arrangementProvider';
import { giveScrollAreasAWidth } from '../../__tests__/helpers/scrollAreaWidth';
import { ComposedWaveform } from '../../__tests__/testCompositions';
import {
  SAMPLE_RATE,
  SPP,
  makeClip,
  makeTrack,
  makeWaveformData,
  singleAdapter,
  trimEvent,
} from '../../__tests__/trimPreviewFixtures';
import { ClipInteractionProvider } from '../../components/ClipInteractionProvider';
import { SpectrogramProvider } from '../SpectrogramProvider';

const PIXELS_A_SECOND = SAMPLE_RATE / SPP;
/** Where clip `b` begins in the tracks, and what the screen shows of the timeline. */
const LEFT = 7200;
const SCREEN_WIDTH = 900;

const SOURCE = 300;
const audioBuffer = {
  sampleRate: SAMPLE_RATE,
  length: SOURCE * SAMPLE_RATE,
  duration: SOURCE,
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(0),
} as unknown as AudioBuffer;

function tracksWithALongClip(): ClipTrack[] {
  const b = makeClip('b', LEFT / PIXELS_A_SECOND, 100, 150);
  const long = {
    ...b,
    audioBuffer,
    waveformData: makeWaveformData(SOURCE),
    sourceDuration: SOURCE,
  };
  return [
    { ...makeTrack('t1', [makeClip('a', 0, 1), long as typeof b]), renderMode: 'spectrogram' },
  ];
}

const App: React.FC = () => {
  const [tracks] = useState(tracksWithALongClip);
  return (
    <TestProvider
      tracks={tracks}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={SPP}
      zoomLevels={[SPP]}
      createAdapter={singleAdapter()}
    >
      <SpectrogramProvider>
        <ClipInteractionProvider>
          <ComposedWaveform showClipHeaders noControls />
        </ClipInteractionProvider>
      </SpectrogramProvider>
    </TestProvider>
  );
};

/** Until nothing more is drawn: a view hears of a draw two frames later. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 12; i++) await new Promise((next) => setTimeout(next, 10));
  });

function dispatch(name: 'onDragStart' | 'onDragMove', event: never) {
  act(() => {
    if (name === 'onDragStart') captured.dnd[name](event);
    else startTransition(() => captured.dnd[name](event));
  });
}

type Prototype = { transferControlToOffscreen?: () => unknown };

beforeEach(() => {
  (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen = () => ({});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  giveScrollAreasAWidth(SCREEN_WIDTH);
});

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
  delete (HTMLCanvasElement.prototype as unknown as Prototype).transferControlToOffscreen;
});

describe('a spectrogram clip whose left edge is dragged far (#1031)', () => {
  it.each([
    ['to the left', -5000],
    ['to the right', 1000],
  ])('%s: the chunk on screen is drawn first', async (_, dx) => {
    const { container } = render(<App />);
    const scrollArea = container.querySelector<HTMLElement>('[data-scroll-container]')!;
    await act(async () => {
      // Chunk 0 of the trimmed clip is on screen, and chunk 1 just past it.
      scrollArea.scrollLeft = LEFT + dx + 50;
      scrollArea.dispatchEvent(new Event('scroll'));
    });
    await settle();
    captured.draws = [];

    dispatch('onDragStart', trimEvent(0));
    dispatch('onDragMove', trimEvent(dx));
    await settle();

    expect(captured.draws[0]).toEqual(['b-ch0-chunk0']);
    // The others follow: each chunk is drawn once.
    const rest = captured.draws.slice(1).flat();
    expect(rest.sort()).toEqual(['b-ch0-chunk1', 'b-ch0-chunk2']);
  });
});
