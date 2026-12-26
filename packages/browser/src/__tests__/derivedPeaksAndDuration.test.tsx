// @vitest-environment jsdom
//
// #692: `peaksDataArray` and `duration` are derived from `tracks` during
// render instead of being written by effects. So they are correct in the same
// render that sees the new tracks, and an edit to one clip leaves the other
// clips' peak arrays alone.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../workers/peaksWorker', () => ({
  createPeaksWorker: vi.fn(),
}));

import { createPeaksWorker } from '../workers/peaksWorker';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import { TestProvider, testArrangement } from './helpers/arrangementProvider';
import { useTimeline } from '../contexts/providerContexts';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeWaveformData(bins: number, sampleRate = SAMPLE_RATE): WaveformData {
  const data: number[] = [];
  for (let i = 0; i < bins; i++) {
    data.push(-(i % 100), i % 100);
  }
  return WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: sampleRate,
    samples_per_pixel: 256,
    bits: 16,
    length: bins,
    data,
  });
}

function makeClip(id: string, overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    id,
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 2,
    gain: 1,
    waveformData: makeWaveformData(400),
    ...overrides,
  } as AudioClip;
}

function makeTrack(id: string, clips: AudioClip[]): ClipTrack {
  return {
    kind: 'audio',
    id,
    name: id,
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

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
    play: vi.fn(),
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

type Data = ReturnType<typeof useTimeline>;

// Every render of the timeline consumer, in order. A render in which the peaks or
// the duration disagree with the tracks it was given is a stale render.
let renders: Data[] = [];

const ProbeChild: React.FC = () => {
  renders.push(useTimeline());
  return null;
};

function latest(): Data {
  return renders[renders.length - 1];
}

function mount(initialTracks: ClipTrack[], regeneratePeaks?: boolean) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  renders = [];
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter;
  // The arrangement owns the tracks (#812): a change is one of its calls.
  const arrangement = testArrangement(initialTracks);
  let regenerate = regeneratePeaks;
  const ui = () => (
    <TestProvider
      arrangement={arrangement}
      sampleRate={SAMPLE_RATE}
      createAdapter={createAdapter}
      regeneratePeaks={regenerate}
    >
      <ProbeChild />
    </TestProvider>
  );
  const utils = render(ui());
  return {
    arrangement,
    rerender: () => utils.rerender(ui()),
    setRegeneratePeaks: (value: boolean) => {
      regenerate = value;
      utils.rerender(ui());
    },
  };
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('peaks and duration are derived from tracks (#692)', () => {
  it('has peaks and duration in the very first render', () => {
    mount([makeTrack('t1', [makeClip('a'), makeClip('b', { start: 2 })])]);

    const first = renders[0];
    expect(first.peaksDataArray).toHaveLength(1);
    expect(first.peaksDataArray[0]).toHaveLength(2);
    expect(first.peaksDataArray[0][0].peaks.length).toBeGreaterThan(0);
    expect(first.duration).toBe(3);
  });

  it('never renders peaks or duration that lag the tracks', async () => {
    const a = makeClip('a');
    const { arrangement } = mount([makeTrack('t1', [a])]);
    await waitFor(() => expect(latest().isReady).toBe(true));

    await act(async () => {
      arrangement.addTrack(makeTrack('t2', [makeClip('c', { start: 4 })]));
    });
    await waitFor(() => expect(latest().isReady).toBe(true));

    for (const data of renders) {
      expect(data.peaksDataArray).toHaveLength(data.tracks.length);
      const end = Math.max(
        0,
        ...data.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration))
      );
      expect(data.duration).toBe(end);
    }
  });

  it('keeps the other clips peak arrays when one clip is trimmed', async () => {
    const a = makeClip('a');
    const b = makeClip('b', { start: 2 });
    const c = makeClip('c');
    const { arrangement } = mount([makeTrack('t1', [a, b]), makeTrack('t2', [c])]);
    await waitFor(() => expect(latest().isReady).toBe(true));
    const before = latest().peaksDataArray;

    await act(async () => {
      arrangement.trimClip('a', 'right', 0.5 - a.duration);
    });
    await waitFor(() => expect(latest().isReady).toBe(true));
    const after = latest().peaksDataArray;

    expect(after[0][0].peaks).not.toBe(before[0][0].peaks);
    expect(after[0][0].durationSamples).toBe(SAMPLE_RATE / 2);
    expect(after[0][1]).toBe(before[0][1]);
    expect(after[1]).toBe(before[1]);
  });

  it('keeps the whole peaks array through a parent re-render and a track replaced with the same clips', async () => {
    const a = makeClip('a');
    const { arrangement, rerender } = mount([makeTrack('t1', [a])]);
    await waitFor(() => expect(latest().isReady).toBe(true));
    const before = latest().peaksDataArray;

    await act(async () => {
      rerender();
      arrangement.updateTrack('t1', (track) => ({ ...track }));
    });
    await waitFor(() => expect(latest().isReady).toBe(true));

    expect(latest().peaksDataArray).toBe(before);
  });

  it('clears peaks and duration when the tracks are removed', async () => {
    const { arrangement } = mount([makeTrack('t1', [makeClip('a')])]);
    await waitFor(() => expect(latest().isReady).toBe(true));

    await act(async () => {
      arrangement.removeTrack('t1');
    });

    expect(latest().peaksDataArray).toEqual([]);
    expect(latest().duration).toBe(0);
  });

  it('fills in a decoded clip when its worker job finishes, with no tracks change', async () => {
    let finishJob: (waveformData: WaveformData) => void = () => {};
    vi.mocked(createPeaksWorker).mockImplementation(() => ({
      generate: () =>
        new Promise<WaveformData>((resolve) => {
          finishJob = resolve;
        }),
      isTerminated: () => false,
      terminate: () => {},
    }));
    const audioBuffer = {
      length: SAMPLE_RATE * 2,
      duration: 2,
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(SAMPLE_RATE * 2),
    } as unknown as AudioBuffer;
    mount([makeTrack('t1', [makeClip('a', { waveformData: undefined, audioBuffer })])]);
    await waitFor(() => expect(latest().isReady).toBe(true));
    expect(latest().peaksDataArray[0][0].peaks.length).toBe(0);
    const tracksBefore = latest().tracks;

    await act(async () => {
      finishJob(makeWaveformData(400));
    });

    expect(latest().tracks).toBe(tracksBefore);
    expect(latest().peaksDataArray[0][0].peaks.length).toBeGreaterThan(0);
  });

  it('regeneratePeaks replaces scaled own peaks when the job finishes, with no blank render (#1262)', async () => {
    let finishJob: (waveformData: WaveformData) => void = () => {};
    const generate = vi.fn(() => new Promise<WaveformData>((resolve) => (finishJob = resolve)));
    vi.mocked(createPeaksWorker).mockImplementation(() => ({
      generate,
      isTerminated: () => false,
      terminate: () => {},
    }));
    const audioBuffer = {
      length: SAMPLE_RATE * 2,
      duration: 2,
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(SAMPLE_RATE * 2),
    } as unknown as AudioBuffer;
    const own = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: 44100,
      samples_per_pixel: 64,
      bits: 16,
      length: 1400,
      data: new Array(2800).fill(5),
    });
    const { setRegeneratePeaks } = mount([
      makeTrack('t1', [makeClip('a', { waveformData: own, audioBuffer })]),
    ]);
    await waitFor(() => expect(latest().isReady).toBe(true));
    expect(generate).not.toHaveBeenCalled();
    const scaled = latest().peaksDataArray[0][0].peaks;

    await act(async () => setRegeneratePeaks(true));
    expect(generate).toHaveBeenCalledTimes(1);
    await act(async () => finishJob(makeWaveformData(400)));

    const exact = latest().peaksDataArray[0][0].peaks;
    expect(exact.data[0]).not.toEqual(scaled.data[0]);
    const drawn = renders.flatMap((r) => r.peaksDataArray.flat());
    expect(drawn.every((record) => record.peaks.length > 0)).toBe(true);
    expect(new Set(drawn.map((record) => record.durationSamples)).size).toBe(1);
  });

  it('no longer exposes audioBuffers', async () => {
    mount([makeTrack('t1', [makeClip('a')])]);
    await waitFor(() => expect(latest().isReady).toBe(true));
    expect('audioBuffers' in latest()).toBe(false);
  });
});
