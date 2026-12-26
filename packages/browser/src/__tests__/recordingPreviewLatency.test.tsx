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
import { useArrangement, useEngineRefs, usePlaybackControls } from '../contexts/providerContexts';
import type * as UiComponents from '@waveform-playlist/ui-components';

const drawn = vi.hoisted(() => ({ durations: [] as number[], peaks: 0 }));
vi.mock('../components/ChannelWithProgress', () => ({
  ChannelWithProgress: (props: { data: Int16Array }) => {
    drawn.peaks = props.data.length / 2;
    return null;
  },
}));
vi.mock('@waveform-playlist/ui-components', async (importOriginal) => {
  const original = await importOriginal<typeof UiComponents>();
  return {
    ...original,
    Clip: (props: { durationSamples: number; children?: React.ReactNode }) => {
      drawn.durations.push(props.durationSamples);
      return props.children;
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
let adapter: { outputLatency?: number; roundTripLatency?: number };
const createAdapter = () => {
  const made = { ...recordingAdapter(RATE), lookAhead: 0.1 };
  context = made.audioContext as unknown as typeof context;
  adapter = made;
  return made;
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
let refs: ReturnType<typeof useEngineRefs>;
const Probe: React.FC = () => {
  arrangement = useArrangement();
  controls = usePlaybackControls();
  refs = useEngineRefs();
  return null;
};

const barsAt = (duration: number): RecordingProgress => ({
  duration,
  peaks: [new Int16Array(200)],
});

async function mountTake(progressAt = barsAt, samplesPerPixel = 1024) {
  const { source, publish } = createValueSource(progressAt(1));
  render(
    <TestProvider
      tracks={[track]}
      sampleRate={RATE}
      samplesPerPixel={samplesPerPixel}
      zoomLevels={[samplesPerPixel]}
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

it("the app's round trip takes the place of the output latency, beside the look-ahead", async () => {
  const { skipped } = await mountTake();
  adapter.outputLatency = 0.2;
  adapter.roundTripLatency = 0.05;
  expect(skipped()).toBe(0);
  await act(async () => void (await controls.play()));
  expect(skipped()).toBe(7200);
  // A change during the take is for the next one.
  adapter.roundTripLatency = 0.3;
  expect(skipped()).toBe(7200);
});

it.each([
  ['nothing given', {}, { roundTripLatency: 0.3 }, 4800],
  ['0 given', { outputLatency: 0 }, { roundTripLatency: 0.3 }, 4800],
  ['a round trip taken away', { roundTripLatency: 0.05 }, { roundTripLatency: undefined }, 7200],
])(
  '%s, changed while the browser still says 0: the take keeps what it began with',
  async (_name, given, later, expected) => {
    const { skipped } = await mountTake();
    Object.assign(adapter, given);
    await act(async () => void (await controls.play()));
    Object.assign(adapter, later);
    expect(skipped()).toBe(expected);
  }
);

it('useEngineRefs().getOutputLatency() is the engine’s: the browser’s, then the app’s', async () => {
  await mountTake();
  expect(refs.getOutputLatency()).toBe(0);
  context.outputLatency = 0.02;
  expect(refs.getOutputLatency()).toBe(0.02);
  adapter.outputLatency = 0.2;
  expect(refs.getOutputLatency()).toBe(0.2);
  adapter.outputLatency = undefined;
  context.outputLatency = NaN;
  expect(refs.getOutputLatency()).toBe(0);
});

it("a line skips the samples its clip will, at the take's rate and not the view's", async () => {
  const takeRate = 96000;
  const lineSamplesPerPixel = (0.75 * takeRate) / RATE;
  const samplesAt = (duration: number) => ({
    duration,
    peaks: [new Int16Array(2 * duration * takeRate)],
    lineSamplesPerPixel,
  });
  const { skipped } = await mountTake(samplesAt, 0.75);
  context.outputLatency = 0.000016; // 1.536 samples of the take, 0.768 of the view
  await act(async () => void (await controls.play()));
  skipped();
  expect(2 * takeRate - drawn.peaks).toBe(9601);
});
