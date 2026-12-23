// @vitest-environment jsdom
/**
 * The live preview of a take skips what the playback that runs with it is
 * heard late, one value for the whole take, as its clip does (#1294).
 */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import React from 'react';
import { createValueSource, type ClipTrack, type RecordingProgress } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import { ComposedWaveform } from './testCompositions';
import { recordingAdapter, TestProvider } from './helpers/arrangementProvider';
import { addFakeTake } from './helpers/fakeTake';
import { useArrangement, usePlaybackControls } from '../contexts/providerContexts';
import type * as UiComponents from '@waveform-playlist/ui-components';

const drawn = vi.hoisted(() => ({ durations: [] as number[] }));
vi.mock('@waveform-playlist/ui-components', async (importOriginal) => {
  const original = await importOriginal<typeof UiComponents>();
  return {
    ...original,
    Clip: (props: { durationSamples: number }) => {
      drawn.durations.push(props.durationSamples);
      return null;
    },
  };
});

const RATE = 48000;

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

let context: { outputLatency: number };
const createAdapter = () => {
  const adapter = { ...recordingAdapter(RATE), lookAhead: 0.1 };
  context = adapter.audioContext as unknown as typeof context;
  return adapter;
};

const track = {
  kind: 'audio',
  id: 't1',
  name: 't1',
  clips: [],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
} satisfies ClipTrack;

let arrangement: Arrangement;
let controls: ReturnType<typeof usePlaybackControls>;
const Probe: React.FC = () => {
  arrangement = useArrangement();
  controls = usePlaybackControls();
  return null;
};

const progressAt = (duration: number): RecordingProgress => ({
  duration,
  peaks: [new Int16Array(200)],
});

async function mountTake(latencyOffset?: number) {
  const { source, publish } = createValueSource(progressAt(1));
  render(
    <TestProvider
      tracks={[track]}
      sampleRate={RATE}
      samplesPerPixel={1024}
      createAdapter={createAdapter}
    >
      <Probe />
      <ComposedWaveform
        recordingState={{
          isRecording: true,
          trackId: 't1',
          startSample: 0,
          progress: source,
          bits: 16,
          latencyOffset,
        }}
      />
    </TestProvider>
  );
  await waitFor(() => expect(arrangement.canPlay).toBe(true));
  await act(async () => void addFakeTake(arrangement, 't1'));
  let seconds = 1;
  /** The length drawn once the take is a second longer, less than its whole length by this. */
  const skipped = () => {
    seconds += 1;
    act(() => publish(progressAt(seconds)));
    return seconds * RATE - drawn.durations[drawn.durations.length - 1];
  };
  return { skipped };
}

afterEach(async () => {
  await act(async () => cleanup());
  drawn.durations = [];
});

it('a take without playback is drawn whole', async () => {
  const { skipped } = await mountTake();
  context.outputLatency = 0.02;
  expect(skipped()).toBe(0);
});

it("skips the adapter's latency, and keeps it once the browser knows it", async () => {
  const { skipped } = await mountTake();
  await act(async () => void (await controls.play()));
  expect(skipped()).toBe(4800);
  context.outputLatency = 0.02;
  expect(skipped()).toBe(5760);
  context.outputLatency = 0.2;
  expect(skipped()).toBe(5760);
});

it("the app's latencyOffset replaces it", async () => {
  const { skipped } = await mountTake(0.01);
  expect(skipped()).toBe(480);
  await act(async () => void (await controls.play()));
  expect(skipped()).toBe(480);
});
