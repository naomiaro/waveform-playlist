// @vitest-environment jsdom
//
// The zoom limit (#1262): a clip whose peaks are the only thing it can be drawn
// from stops the zoom at the finest level they reach, as in `<daw-editor>`. The
// limit goes when the peaks generated from its audio are there.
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
import { useEditorControls, useTimeline, useZoom } from '../contexts/providerContexts';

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

function buffer(channels = 1): AudioBuffer {
  return {
    length: RATE * 2,
    duration: 2,
    sampleRate: RATE,
    numberOfChannels: channels,
    getChannelData: () => new Float32Array(RATE * 2),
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
}
let renders: View[] = [];
const latest = () => renders[renders.length - 1];
const Probe: React.FC = () => {
  renders.push({ zoom: useZoom(), controls: useEditorControls(), timeline: useTimeline() });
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

const raises = () =>
  warn.mock.calls.filter((args: unknown[]) => String(args[0]).includes('finest zoom'));

async function mount(
  tracks: ArrangementTrack[],
  samplesPerPixel: number,
  options: TestArrangementOptions = {}
) {
  const arrangement = testArrangement(tracks, options);
  const adapter = recordingAdapter();
  const createAdapter = () => adapter;
  const ui = (shown = arrangement) => (
    <TestProvider
      arrangement={shown}
      createAdapter={createAdapter}
      samplesPerPixel={samplesPerPixel}
      zoomLevels={LEVELS}
    >
      <Probe />
    </TestProvider>
  );
  const { rerender } = render(ui());
  await waitFor(() => expect(latest().timeline.isReady).toBe(true));
  return { arrangement, swap: (next: typeof arrangement) => act(async () => rerender(ui(next))) };
}

const zoomIn = () => act(async () => latest().controls.zoomIn());
const zoomOut = () => act(async () => latest().controls.zoomOut());

describe('the zoom limit of peaks that have no audio beside them (#1262)', () => {
  it('stops zooming in at the finest level the peaks reach', async () => {
    await mount([track('t', [clip('a', { waveformData: peaks(512) })])], 1024);
    expect(latest().zoom).toEqual({ samplesPerPixel: 1024, canZoomIn: true, canZoomOut: true });

    await zoomIn();
    expect(latest().zoom).toEqual({ samplesPerPixel: 512, canZoomIn: false, canZoomOut: true });
    await zoomIn();
    expect(latest().zoom.samplesPerPixel).toBe(512);
    expect(latest().timeline.peaksDataArray[0][0].peaks.length).toBeGreaterThan(0);
    expect(raises()).toHaveLength(0);
  });

  it('counts the limit at the rate of the view', async () => {
    // 512 at 44.1 kHz needs a zoom of 558 at 48 kHz.
    await mount([track('t', [clip('a', { waveformData: peaks(512, 44100) })])], 1024);
    expect(latest().zoom.canZoomIn).toBe(false);
  });

  it('moves a start zoom that is finer, and says so once', async () => {
    await mount([track('t', [clip('a', { waveformData: peaks(1024) })])], 256);
    expect(latest().zoom).toEqual({ samplesPerPixel: 1024, canZoomIn: false, canZoomOut: true });
    expect(latest().timeline.peaksDataArray[0][0].peaks.length).toBeGreaterThan(0);
    expect(raises()).toHaveLength(1);
    await zoomOut();
    await zoomIn();
    expect(latest().zoom.samplesPerPixel).toBe(1024);
    expect(raises()).toHaveLength(1);
  });

  it('moves the zoom for a clip added while zoomed in, never drawing it empty, and stays when it goes', async () => {
    const { arrangement } = await mount([track('t', [])], 256);
    expect(latest().zoom.samplesPerPixel).toBe(256);
    await act(async () =>
      arrangement.addTrack(track('u', [clip('a', { waveformData: peaks(1024) })]), {
        undoable: true,
      })
    );
    expect(latest().zoom.samplesPerPixel).toBe(1024);
    const drawn = renders.flatMap((r) => r.timeline.peaksDataArray.flat());
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((record) => record.peaks.length > 0)).toBe(true);

    await act(async () => arrangement.undo());
    expect(latest().zoom).toEqual({ samplesPerPixel: 1024, canZoomIn: true, canZoomOut: true });
    await zoomIn();
    await act(async () => arrangement.redo());
    expect(latest().zoom.samplesPerPixel).toBe(1024);
  });

  it('limits the zoom for a clip still loading, drawn from its own peaks', async () => {
    const loading = {
      id: 'a',
      src: '/a.opus',
      duration: 1,
      waveformData: peaks(1024),
    } as unknown as LoadingClip;
    const { arrangement } = await mount([track('t', [])], 256);
    await act(async () => arrangement.addTrack(track('u', [loading])));
    expect(latest().zoom.samplesPerPixel).toBe(1024);
  });

  it('stays where the limit put it once the audio has loaded and has its peaks', async () => {
    const own = peaks(1024);
    const loading = { id: 'a', src: '/a.opus', duration: 1, waveformData: own };
    let arrives: (audio: AudioBuffer) => void = () => {};
    const { arrangement } = await mount([track('t', [])], 256, {
      loadSource: () => new Promise<AudioBuffer>((resolve) => (arrives = resolve)),
    });
    await act(async () => arrangement.addTrack(track('u', [loading as unknown as LoadingClip])));
    expect(latest().zoom).toMatchObject({ samplesPerPixel: 1024, canZoomIn: false });
    await act(async () => arrives(buffer()));
    expect(jobs).toHaveLength(1);
    expect(latest().zoom).toMatchObject({ samplesPerPixel: 1024, canZoomIn: false });
    await act(async () => jobs[0](peaks(256)));
    expect(latest().zoom).toMatchObject({ samplesPerPixel: 1024, canZoomIn: true });
    expect(raises()).toHaveLength(1);
  });

  it('limits the zoom of a swapped arrangement', async () => {
    const { swap } = await mount([track('t', [])], 256);
    await swap(testArrangement([track('u', [clip('a', { waveformData: peaks(512) })])]));
    expect(latest().zoom.samplesPerPixel).toBe(512);
  });

  it('goes when the peaks generated from the audio are there, and the zoom stays', async () => {
    const own = peaks(1024);
    await mount([track('t', [clip('a', { waveformData: own, audioBuffer: buffer() })])], 256);
    expect(latest().zoom).toMatchObject({ samplesPerPixel: 1024, canZoomIn: false });
    expect(jobs).toHaveLength(1);

    await act(async () => jobs[0](peaks(256)));
    expect(latest().zoom).toMatchObject({ samplesPerPixel: 1024, canZoomIn: true });
    await zoomIn();
    await zoomIn();
    expect(latest().zoom.samplesPerPixel).toBe(256);
    expect(latest().timeline.peaksDataArray[0][0].peaks.length).toBeGreaterThan(0);
  });

  it('sets none for a clip drawn from its audio, or for a MIDI clip', async () => {
    const midi = clip('m', { waveformData: peaks(2048), midiNotes: [] });
    await mount(
      [track('t', [clip('a', { audioBuffer: buffer() })]), { ...track('m', [midi]), kind: 'midi' }],
      256
    );
    expect(latest().zoom.samplesPerPixel).toBe(256);
    await act(async () => jobs[0](peaks(256)));
    expect(latest().zoom.samplesPerPixel).toBe(256);
  });

  it('counts the other clips when the peaks of one cannot be read', async () => {
    const unreadable = {} as unknown as AudioClip['waveformData'];
    const clips = [
      clip('a', { waveformData: unreadable }),
      clip('b', { start: 2, waveformData: peaks(1024) }),
    ];
    await mount([track('t', clips)], 256);
    expect(latest().zoom.samplesPerPixel).toBe(1024);
  });

  it('goes to the coarsest level when no level reaches the peaks', async () => {
    await mount([track('t', [clip('a', { waveformData: peaks(4096) })])], 512);
    expect(latest().zoom).toEqual({ samplesPerPixel: 2048, canZoomIn: false, canZoomOut: false });
    expect(raises()).toHaveLength(1);
  });
});

describe('the lanes of a clip follow its audio at every zoom (#1262)', () => {
  it('keeps the audio its channel count over a file with another', async () => {
    const own = peaks(1024, RATE, 2);
    const six = clip('a', { waveformData: own, audioBuffer: buffer(6) });
    await mount([track('t', [six])], 1024);
    const before = latest().timeline.peaksDataArray[0][0].peaks;
    expect(before.data).toHaveLength(6);
    expect(before.data[1].length).toBeGreaterThan(0);
    expect(before.data[2]).toHaveLength(0);

    await act(async () => jobs[0](peaks(256, RATE, 6)));
    await zoomIn();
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
