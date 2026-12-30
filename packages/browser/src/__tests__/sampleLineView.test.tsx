// @vitest-environment jsdom
//
// At 2 samples per pixel the view hands each channel the samples, to be drawn
// as a line: a clip's, and a running take's without those heard late.
import './jsdom-polyfills'; // must be first: sets globals the import graph needs
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import {
  createClipFromSeconds,
  createTrack,
  createValueSource,
  type RecordingProgress,
} from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

type Drawn = { data: Int16Array; length: number; lineSamplesPerPixel?: number };
const drawn = vi.hoisted(() => ({ rows: [] as Drawn[] }));
vi.mock('../components/ChannelWithProgress', () => ({
  ChannelWithProgress: (props: Drawn) => {
    drawn.rows.push(props);
    return null;
  },
}));

import { TestProvider, recordingAdapter } from './helpers/arrangementProvider';
import { addFakeTake } from './helpers/fakeTake';
import { useArrangement, usePlaybackControls } from '../contexts/providerContexts';
import { ComposedWaveform } from './testCompositions';

const RATE = 48000;
const LENGTH = 1000;

let arrangement: Arrangement;
let controls: ReturnType<typeof usePlaybackControls>;
const Probe: React.FC = () => {
  arrangement = useArrangement();
  controls = usePlaybackControls();
  return null;
};

beforeEach(() => {
  drawn.rows = [];
});
afterEach(async () => {
  await act(async () => cleanup());
});

const samples = () =>
  WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: RATE,
    samples_per_pixel: 1,
    bits: 16,
    length: LENGTH,
    data: new Array(2 * LENGTH).fill(100),
  });

/** The view at 2 samples per pixel; `recordingState` for a take on the track. */
async function mount(clips: Parameters<typeof createTrack>[0]['clips'], progress?: Progress) {
  const track = createTrack({ name: 't', clips });
  const recordingState = progress && {
    isRecording: true,
    trackId: track.id,
    startSample: 0,
    progress: progress.source,
    bits: 16 as const,
  };
  render(
    <TestProvider
      tracks={[track]}
      sampleRate={RATE}
      samplesPerPixel={2}
      zoomLevels={[2, 1024]}
      createAdapter={() => ({ ...recordingAdapter(RATE), lookAhead: 0.1 })}
    >
      <Probe />
      <ComposedWaveform recordingState={recordingState} />
    </TestProvider>
  );
  await waitFor(() => expect(arrangement.canPlay).toBe(true));
  return track;
}
type Progress = ReturnType<typeof createValueSource<RecordingProgress>>;
const last = () => drawn.rows[drawn.rows.length - 1];

it('a clip', async () => {
  await mount([createClipFromSeconds({ waveformData: samples(), start: 0 })]);
  expect(last()).toMatchObject({ length: LENGTH / 2, lineSamplesPerPixel: 2 });
  expect(last().data).toHaveLength(2 * LENGTH);
});

it('a take, without the samples of the latency', async () => {
  const take = (seconds: number): RecordingProgress => ({
    duration: seconds,
    peaks: [new Int16Array(2 * RATE * seconds)],
    lineSamplesPerPixel: 2,
  });
  const progress = createValueSource(take(1));
  const track = await mount([], progress);
  await act(async () => void addFakeTake(arrangement, track.id));
  await act(async () => void (await controls.play()));
  act(() => progress.publish(take(2)));
  // The adapter's lookAhead of 0.1 s.
  const heard = 1.9 * RATE;
  expect(last()).toMatchObject({ length: heard / 2, lineSamplesPerPixel: 2 });
  expect(last().data).toHaveLength(2 * heard);
});
