// @vitest-environment jsdom
//
// A zoom finer than a clip's own peaks reach (#1262), as in `<daw-editor>`: the
// zoom is the app's, the clip keeps its box and its lanes and is blank there, and
// only `regeneratePeaks` draws it from its audio.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

const jobs = vi.hoisted(() => [] as Array<(data: unknown) => void>);
vi.mock('../workers/peaksWorker', () => ({
  createPeaksWorker: vi.fn(() => ({
    generate: () => new Promise((resolve) => jobs.push(resolve)),
    isTerminated: () => false,
    terminate: () => {},
  })),
}));

import { act, cleanup, render, waitFor } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';
import {
  recordingAdapter,
  TestProvider,
  testArrangement,
  TEST_SAMPLE_RATE as RATE,
  type TestArrangementOptions,
} from './helpers/arrangementProvider';
import {
  useAudioSettings,
  useEditorControls,
  useTimeline,
  useZoom,
} from '../contexts/providerContexts';

const LEVELS = [256, 512, 1024, 2048];

function peaks(scale: number, rate = RATE, channels = 1): WaveformData {
  const length = Math.ceil((2 * rate) / scale);
  return WaveformData.create({
    version: 2,
    channels,
    sample_rate: rate,
    samples_per_pixel: scale,
    bits: 16,
    length,
    data: Array.from({ length: length * 2 * channels }, (_, i) => (i % 2 ? 50 : -50)),
  });
}

function buffer(channels = 1, rate = RATE): AudioBuffer {
  return {
    length: rate * 2,
    duration: 2,
    sampleRate: rate,
    numberOfChannels: channels,
    getChannelData: () => new Float32Array(rate * 2),
  } as unknown as AudioBuffer;
}

function clip(id: string, overrides: Partial<AudioClip> = {}): AudioClip {
  return { id, start: 0, duration: 1, offset: 0, sourceDuration: 2, gain: 1, ...overrides };
}

function track(id: string, clips: ArrangementTrack['clips']): ArrangementTrack {
  return { kind: 'audio', id, name: id, clips, muted: false, soloed: false, volume: 1, pan: 0 };
}

interface View {
  zoom: ReturnType<typeof useZoom>;
  controls: ReturnType<typeof useEditorControls>;
  timeline: ReturnType<typeof useTimeline>;
  settings: ReturnType<typeof useAudioSettings>;
}
let renders: View[] = [];
const latest = () => renders[renders.length - 1];
const Probe: React.FC = () => {
  renders.push({
    zoom: useZoom(),
    controls: useEditorControls(),
    timeline: useTimeline(),
    settings: useAudioSettings(),
  });
  return null;
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  renders = [];
  jobs.length = 0;
});
afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

const blankWarnings = () =>
  warn.mock.calls.filter((args: unknown[]) => String(args[0]).includes('is blank at zooms'));

/** The bins of each lane of the first clip of a track. */
const lanes = (trackIndex = 0) =>
  latest().timeline.peaksDataArray[trackIndex][0].peaks.data.map((row) => row.length / 2);

async function mount(
  tracks: ArrangementTrack[],
  samplesPerPixel: number,
  {
    regeneratePeaks = false,
    ...options
  }: TestArrangementOptions & { regeneratePeaks?: boolean } = {}
) {
  const arrangement = testArrangement(tracks, options);
  const adapter = recordingAdapter();
  const createAdapter = () => adapter;
  const ui = (shown = arrangement, regenerate = regeneratePeaks) => (
    <TestProvider
      arrangement={shown}
      createAdapter={createAdapter}
      samplesPerPixel={samplesPerPixel}
      zoomLevels={LEVELS}
      regeneratePeaks={regenerate}
    >
      <Probe />
    </TestProvider>
  );
  const { rerender } = render(ui());
  await waitFor(() => expect(latest().timeline.isReady).toBe(true));
  return {
    arrangement,
    swap: (next: typeof arrangement) => act(async () => rerender(ui(next))),
    regenerate: (on: boolean) => act(async () => rerender(ui(arrangement, on))),
  };
}

const zoomIn = () => act(async () => latest().controls.zoomIn());
const zoomOut = () => act(async () => latest().controls.zoomOut());

const FREE = { canZoomIn: true, canZoomOut: true };

describe('a zoom finer than own peaks reach (#1262)', () => {
  it.each([
    [RATE, 512],
    [44100, 1024],
  ])('at %i Hz every level can be reached, blank finer than %i', async (rate, finest) => {
    await mount([track('t', [clip('a', { waveformData: peaks(512, rate, 2) })])], 2048);
    for (const zoom of [1024, 512, 256]) {
      expect(latest().zoom.canZoomIn).toBe(true);
      await zoomIn();
      expect(latest().zoom.samplesPerPixel).toBe(zoom);
      if (zoom < finest) expect(lanes()).toEqual([0, 0]);
      else expect(lanes().every((bins) => bins > 0)).toBe(true);
    }
    expect(blankWarnings()).toHaveLength(1);
    expect(jobs).toHaveLength(0);
    await zoomOut();
    await zoomOut();
    expect(lanes().every((bins) => bins > 0)).toBe(true);
  });

  it.each([false, true])(
    'the zoom stays on a mount, for a clip added, its undo, and a swap (regeneratePeaks %s)',
    async (regeneratePeaks) => {
      const own = { waveformData: peaks(4096) };
      const { arrangement, swap } = await mount([track('t', [clip('a', own)])], 512, {
        regeneratePeaks,
      });
      expect(lanes()).toEqual([0]);
      await act(async () =>
        arrangement.addTrack(track('u', [clip('b', { waveformData: peaks(1024) })]), {
          undoable: true,
        })
      );
      expect(lanes(1)).toEqual([0]);
      await act(async () => arrangement.undo());
      await swap(testArrangement([track('v', [clip('c', { waveformData: peaks(1024) })])]));
      expect(lanes()).toEqual([0]);
      expect(renders.every((r) => r.zoom.samplesPerPixel === 512)).toBe(true);
      expect(latest().zoom).toMatchObject(FREE);
      expect(blankWarnings()).toHaveLength(3); // no audio is coming: with the option too
    }
  );

  it.each([false, true])(
    'stays while the audio loads and after it (regeneratePeaks %s)',
    async (regeneratePeaks) => {
      const loading = { id: 'a', src: '/a.opus', duration: 1, waveformData: peaks(1024) };
      let arrives: (audio: AudioBuffer) => void = () => {};
      const { arrangement } = await mount([track('t', [])], 256, {
        regeneratePeaks,
        loadSource: () => new Promise<AudioBuffer>((resolve) => (arrives = resolve)),
      });
      await act(async () => arrangement.addTrack(track('u', [loading as unknown as LoadingClip])));
      expect(lanes(1)).toEqual([0]);
      await act(async () => arrives(buffer()));
      expect(lanes(1)).toEqual([0]);
      expect(jobs).toHaveLength(regeneratePeaks ? 1 : 0);
      if (regeneratePeaks) {
        await act(async () => jobs[0](peaks(256)));
        expect(lanes(1)[0]).toBeGreaterThan(0);
      }
      expect(renders.every((r) => r.zoom.samplesPerPixel === 256)).toBe(true);
      expect(blankWarnings()).toHaveLength(regeneratePeaks ? 0 : 1);
    }
  );
});

describe('jobs for a clip with own peaks and audio (#1262)', () => {
  const both = (rate: number) => [
    track('t', [clip('a', { waveformData: peaks(512, rate), audioBuffer: buffer() })]),
  ];

  it.each([RATE, 44100])('off, at %i Hz: none at any zoom', async (rate) => {
    await mount(both(rate), 1024);
    await zoomIn();
    await zoomIn();
    expect(latest().zoom.samplesPerPixel).toBe(256);
    expect(lanes()).toEqual([0]);
    expect(jobs).toHaveLength(0);
  });

  it('on, at the rate of the view: one, at the first zoom they do not reach', async () => {
    await mount(both(RATE), 1024, { regeneratePeaks: true });
    await zoomIn();
    expect(jobs).toHaveLength(0);
    await zoomIn();
    expect(jobs).toHaveLength(1);
    expect(lanes()).toEqual([0]);
    await act(async () => jobs[0](peaks(256)));
    expect(lanes()[0]).toBeGreaterThan(0);
    await zoomOut();
    await zoomIn();
    expect(jobs).toHaveLength(1);
  });

  it('on, at another rate: one at once, and the own peaks are drawn until it is done', async () => {
    await mount(both(44100), 1024, { regeneratePeaks: true });
    expect(jobs).toHaveLength(1);
    const before = latest().timeline.peaksDataArray[0][0].peaks;
    expect(before.length).toBeGreaterThan(0);
    await act(async () => jobs[0](peaks(256)));
    expect(latest().timeline.peaksDataArray[0][0].peaks).not.toBe(before);
    expect(blankWarnings()).toHaveLength(0);
  });

  it('switched on at such a zoom it is drawn, switched off it is blank again', async () => {
    const { regenerate } = await mount(both(RATE), 256);
    expect(jobs).toHaveLength(0);
    await regenerate(true);
    await act(async () => jobs[0](peaks(256)));
    expect(lanes()[0]).toBeGreaterThan(0);
    await regenerate(false);
    expect(lanes()).toEqual([0]);
  });
});

describe('the lanes of a clip follow its audio at every zoom (#1262)', () => {
  it('keeps the audio its channel count over a file with another', async () => {
    const own = peaks(1024, RATE, 2);
    const six = clip('a', { waveformData: own, audioBuffer: buffer(6) });
    await mount([track('t', [six])], 1024, { regeneratePeaks: true });
    const before = latest().timeline.peaksDataArray[0][0].peaks;
    expect(before.data).toHaveLength(6);
    expect(before.data[1].length).toBeGreaterThan(0);
    expect(before.data[2]).toHaveLength(0);

    await zoomIn();
    expect(lanes()).toEqual([0, 0, 0, 0, 0, 0]);
    await act(async () => jobs[0](peaks(256, RATE, 6)));
    const after = latest().timeline.peaksDataArray[0][0].peaks;
    expect(after.data).toHaveLength(6);
    expect(after.data[2].length).toBeGreaterThan(0);
  });

  it.each([RATE, 44100])(
    'keeps the lanes of a clip past the end of its %i Hz peaks',
    async (rate) => {
      const past = { offset: 5, sourceDuration: 8, waveformData: peaks(512, rate, 2) };
      await mount([track('t', [clip('a', past)])], 1024);
      const [[loaded]] = latest().timeline.peaksDataArray;
      expect(loaded.peaks.data.map((row) => row.length)).toEqual([0, 0]);
    }
  );
});

// Until there is an adapter the view takes the rate of the audio it holds, as
// `<daw-editor>` does (core's `assumedSampleRate`).
describe('the rate assumed before an adapter', () => {
  /** A provider whose adapter comes when the test says so. */
  async function mountWaiting(
    tracks: ArrangementTrack[],
    { sampleRate, regeneratePeaks = false }: { sampleRate?: number; regeneratePeaks?: boolean } = {}
  ) {
    const arrangement = testArrangement(tracks);
    let arrive!: (rate: number) => void;
    const adapter = new Promise<ReturnType<typeof recordingAdapter>>((resolve) => {
      arrive = (rate) => resolve(recordingAdapter(rate));
    });
    const createAdapter = () => adapter;
    render(
      <TestProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        samplesPerPixel={256}
        zoomLevels={LEVELS}
        sampleRate={sampleRate}
        regeneratePeaks={regeneratePeaks}
      >
        <Probe />
      </TestProvider>
    );
    await act(async () => {});
    return {
      arrangement,
      adapterArrives: async (rate: number) => {
        await act(async () => arrive(rate));
        await waitFor(() => expect(latest().timeline.isReady).toBe(true));
      },
    };
  }
  const at44100 = () =>
    clip('a', { audioBuffer: buffer(1, 44100), waveformData: peaks(256, 44100) });
  /** One second at 256 samples per pixel. */
  const WIDTH = { 44100: 173, 48000: 188 };

  it('audio and peaks at 44100 Hz are drawn at a zoom the peaks reach, and an adapter decides', async () => {
    const { adapterArrives } = await mountWaiting([track('t', [at44100()])]);
    expect(latest().settings.sampleRate).toBe(44100);
    expect(lanes()).toEqual([WIDTH[44100]]);
    await adapterArrives(48000);
    expect(latest().settings.sampleRate).toBe(48000);
    expect(lanes()).toEqual([0]); // too coarse at that rate
  });

  it('they stay with an adapter at their rate', async () => {
    const { adapterArrives } = await mountWaiting([track('t', [at44100()])]);
    await adapterArrives(44100);
    expect(latest().settings.sampleRate).toBe(44100);
    expect(lanes()).toEqual([WIDTH[44100]]);
  });

  it('the `sampleRate` prop comes before the audio', async () => {
    const { adapterArrives } = await mountWaiting([track('t', [at44100()])], { sampleRate: 48000 });
    expect(latest().settings.sampleRate).toBe(48000);
    expect(lanes()).toEqual([0]);
    await adapterArrives(44100);
    expect(latest().settings.sampleRate).toBe(44100);
    expect(lanes()).toEqual([WIDTH[44100]]);
  });

  it('48000 without audio, and it follows the tracks until the adapter is there', async () => {
    const { arrangement, adapterArrives } = await mountWaiting([track('t', [])]);
    expect(latest().settings.sampleRate).toBe(48000);
    await act(async () => arrangement.addTrack(track('u', [at44100()])));
    expect(latest().settings.sampleRate).toBe(44100);
    expect(lanes(1)).toEqual([WIDTH[44100]]);
    await act(async () => arrangement.removeTrack('u'));
    expect(latest().settings.sampleRate).toBe(48000);
    await adapterArrives(48000);
    await act(async () => arrangement.addTrack(track('v', [at44100()])));
    expect(latest().settings.sampleRate).toBe(48000);
  });

  it('it stays an assumed one: peaks at another rate wait for the adapter with regeneratePeaks', async () => {
    const mixed = clip('a', { audioBuffer: buffer(), waveformData: peaks(256, 44100) });
    const { adapterArrives } = await mountWaiting([track('t', [mixed])], { regeneratePeaks: true });
    expect(latest().settings.sampleRate).toBe(48000);
    expect(lanes()).toEqual([0]);
    expect(jobs).toHaveLength(0);
    await adapterArrives(48000);
    expect(jobs).toHaveLength(1);
  });
});
