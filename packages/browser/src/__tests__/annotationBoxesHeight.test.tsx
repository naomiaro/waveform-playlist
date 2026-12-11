// @vitest-environment jsdom
//
// #975, #1162: a height that cannot be drawn (not whole pixels from 1, core's drawnPixels) is
// replaced by the default, with one development warning, as
// `<WaveformViewOptions waveHeight>` is.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import { useTimeline } from '../contexts/providerContexts';
import {
  AnnotationIntegrationContext,
  type AnnotationIntegration,
} from '../AnnotationIntegrationContext';
import { DEFAULT_ANNOTATION_LANE_HEIGHT } from '@waveform-playlist/core';
import { WaveformAnnotationBoxes } from '../components/WaveformAnnotationBoxes';
import { WaveformExtentContext } from '../components/waveformLayoutContext';
import { resetPartWarnings } from '../components/partWarnings';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

const TRACKS: ClipTrack[] = [
  {
    kind: 'audio',
    id: 't1',
    name: 't1',
    clips: [
      {
        id: 'c1',
        start: 0,
        duration: 4,
        offset: 0,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack,
];

function createFakeAdapter(): PlayoutAdapter {
  return {
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    ppqn: 960,
    async init() {},
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play() {},
    pause() {},
    stop() {},
    seek() {},
    getCurrentTime: () => 0,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume() {},
    setTrackMute() {},
    setTrackSolo() {},
    setTrackPan() {},
    setLoop() {},
    dispose() {},
  } as unknown as PlayoutAdapter;
}

/** The height each render of the row's wrapper was given. */
let wrapperHeights: number[] = [];

const INTEGRATION = {
  AnnotationBox: () => null,
  AnnotationBoxesWrapper: ({
    height,
    children,
  }: {
    height: number;
    children?: React.ReactNode;
  }) => {
    wrapperHeights.push(height);
    return <div>{children}</div>;
  },
} as unknown as AnnotationIntegration;

const ANNOTATION_STORE = createAnnotationStore([{ id: 'n1', start: 0, end: 1, lines: ['one'] }]);

// The row takes its width from the root of the view (#685); there is no root here.
const EXTENT = { displayDuration: 60, tracksFullWidth: 2000, annotationEdgeEnd: 60 };

let isReady = false;
const ReadyProbe: React.FC = () => {
  isReady = useTimeline().isReady;
  return null;
};

async function mount(height?: number) {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  wrapperHeights = [];
  isReady = false;
  render(
    <AnnotationIntegrationContext value={INTEGRATION}>
      <TestProvider
        tracks={TRACKS}
        sampleRate={SAMPLE_RATE}
        createAdapter={createFakeAdapter}
        annotationStore={ANNOTATION_STORE}
      >
        <ReadyProbe />
        <WaveformExtentContext value={EXTENT}>
          <WaveformAnnotationBoxes height={height} />
        </WaveformExtentContext>
      </TestProvider>
    </AnnotationIntegrationContext>
  );
  await waitFor(() => expect(isReady).toBe(true));
  await act(async () => {});
  const heightWarnings = warn.mock.calls.filter((c) =>
    String(c[0]).includes('<WaveformAnnotationBoxes height>')
  );
  return { heightWarnings };
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  resetPartWarnings();
});

describe('<WaveformAnnotationBoxes height> (#975)', () => {
  it('draws the default height when none is given, without a warning', async () => {
    const { heightWarnings } = await mount();
    expect(wrapperHeights[wrapperHeights.length - 1]).toBe(DEFAULT_ANNOTATION_LANE_HEIGHT);
    expect(DEFAULT_ANNOTATION_LANE_HEIGHT).toBe(32);
    expect(heightWarnings).toHaveLength(0);
  });

  it('names a height that is not a number as a string (#1156)', async () => {
    const { heightWarnings } = await mount('tall' as unknown as number);
    expect(String(heightWarnings[0]?.[0])).toContain('the string "tall" is replaced by 32');
  });

  it("reads a height given as text by HTML's integer rules, as <daw-annotation-track height> (#1183)", async () => {
    const { heightWarnings } = await mount('48px' as unknown as number);
    expect(wrapperHeights[wrapperHeights.length - 1]).toBe(48);
    expect(heightWarnings).toHaveLength(0);
  });

  it('draws the height given', async () => {
    const { heightWarnings } = await mount(48);
    expect(wrapperHeights[wrapperHeights.length - 1]).toBe(48);
    expect(heightWarnings).toHaveLength(0);
  });

  it('cuts a height to whole pixels, as <daw-annotation-track height> does', async () => {
    const { heightWarnings } = await mount(48.9);
    expect(wrapperHeights[wrapperHeights.length - 1]).toBe(48);
    expect(heightWarnings).toHaveLength(0);
  });

  const INVALID: number[] = [0, 0.5, -4, NaN, Infinity, 2147483648];
  it.each(INVALID)('draws the default and warns once for height=%s', async (height) => {
    const { heightWarnings } = await mount(height);
    expect(wrapperHeights.length).toBeGreaterThan(0);
    expect(new Set(wrapperHeights)).toEqual(new Set([DEFAULT_ANNOTATION_LANE_HEIGHT]));
    expect(heightWarnings).toHaveLength(1);
    expect(String(heightWarnings[0][0])).toContain(String(DEFAULT_ANNOTATION_LANE_HEIGHT));
  });
});
