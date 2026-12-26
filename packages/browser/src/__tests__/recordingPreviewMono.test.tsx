// @vitest-environment jsdom
//
// #1281: under `mono` the live preview of a stereo take draws one row, the
// mix of its channels (core's `mixPeaksToMono`), as the take is drawn once it
// is a clip, and as `<daw-editor mono>` draws its preview.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';

const drawn = vi.hoisted(() => ({
  rows: [] as Int16Array[][],
  last: undefined as { length: number; lineSamplesPerPixel?: number } | undefined,
}));

vi.mock('../components/ChannelWithProgress', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/ChannelWithProgress')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    ChannelWithProgress: (props: React.ComponentProps<typeof actual.ChannelWithProgress>) => {
      drawn.rows.push([props.data as Int16Array]);
      drawn.last = props;
      return createElement(actual.ChannelWithProgress, props);
    },
  };
});

import { TestProvider } from './helpers/arrangementProvider';
import { useTimeline } from '../contexts/providerContexts';
import { ComposedWaveform } from './testCompositions';
import { createValueSource, type ClipTrack, type RecordingProgress } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;
const SAMPLES_PER_PIXEL = 1024;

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

let isReady = false;
const ProbeChild: React.FC = () => {
  isReady = useTimeline().isReady;
  return null;
};

/** Half a second of a stereo take: the left channel at 100, the right at 300. */
function stereoTake(): RecordingProgress {
  const pixels = Math.floor((0.5 * SAMPLE_RATE) / SAMPLES_PER_PIXEL);
  return {
    duration: 0.5,
    peaks: [new Int16Array(pixels * 2).fill(100), new Int16Array(pixels * 2).fill(300)],
  };
}

async function drawTake(mono: boolean, take = stereoTake(), zoom = SAMPLES_PER_PIXEL) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const adapter = createFakeAdapter();
  // The track has no clips: every channel drawn is the preview's.
  const track: ClipTrack = {
    kind: 'audio',
    id: 't1',
    name: 't1',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
  const { source } = createValueSource(take);
  const recordingState = {
    isRecording: true,
    trackId: 't1',
    startSample: 0,
    progress: source,
    bits: 16 as const,
  };
  render(
    <TestProvider
      tracks={[track]}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={zoom}
      zoomLevels={[zoom]}
      createAdapter={() => adapter}
      mono={mono}
    >
      <ProbeChild />
      <ComposedWaveform recordingState={recordingState} />
    </TestProvider>
  );
  await waitFor(() => expect(isReady).toBe(true));
  await act(async () => {});
  await waitFor(() => expect(drawn.rows.length).toBeGreaterThan(0));
  // The rows of the last render: as many calls as rows, at its end.
  return drawn.rows.slice(mono ? -1 : -2).map(([data]) => data);
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  drawn.rows = [];
  vi.restoreAllMocks();
});

describe('live recording preview under mono (#1281)', () => {
  it('a mono view draws a stereo take as one row, the mix of its channels', async () => {
    const rows = await drawTake(true);
    const last = rows[rows.length - 1];
    expect(last.length).toBeGreaterThan(0);
    expect([...new Set(last)]).toEqual([200]);
    // One row: no call drew either channel alone.
    expect(drawn.rows.some(([data]) => data[0] === 100 || data[0] === 300)).toBe(false);
  });

  it('at the closest zooms the mix is drawn as a line through its samples', async () => {
    const samples = [new Int16Array(2000).fill(100), new Int16Array(2000).fill(300)];
    const take = { duration: 1000 / SAMPLE_RATE, peaks: samples, lineSamplesPerPixel: 2 };
    const [row] = await drawTake(true, take, 2);
    expect(row).toHaveLength(2000);
    expect(drawn.last).toMatchObject({ length: 500, lineSamplesPerPixel: 2 });
  });

  it('without mono the take draws both channels', async () => {
    const rows = await drawTake(false);
    expect(rows.map((data) => data[0])).toEqual([100, 300]);
  });
});
