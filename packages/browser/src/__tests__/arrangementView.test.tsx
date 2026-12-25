// @vitest-environment jsdom
//
// The view of an arrangement (#812): what the provider will publish, derived
// from the arrangement and never written back. Loaded tracks, one drawing
// row per track with the placeholder records of the clips still loading,
// `trackStates` from the arrangement's mixer, and its undo state.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach } from 'vitest';

const generate = vi.hoisted(() => vi.fn(() => new Promise(() => {})));
vi.mock('../workers/peaksWorker', () => ({
  // A worker whose jobs never finish: nothing here is drawn from generated peaks.
  createPeaksWorker: vi.fn(() => ({
    generate,
    isTerminated: () => false,
    terminate: () => {},
  })),
}));

import { renderHook, act, cleanup } from '@testing-library/react';
import WaveformData from 'waveform-data';
import { createTrack } from '@waveform-playlist/core';
import { sampleClip } from './helpers/samples';
import type {
  ArrangementTrack,
  AudioClip,
  ClipSource,
  LoadingClip,
  WaveformDataObject,
} from '@waveform-playlist/core';
import { attachDecodeContext, createArrangement } from '@waveform-playlist/engine';
import type { Arrangement, LoadSource } from '@waveform-playlist/engine';
import {
  useArrangementView,
  type ArrangementViewOptions,
} from '../providerInternals/useArrangementView';
import { placeholdersEnd } from '../utils/placeholderPeaks';

const RATE = 48000;
const OPTIONS: ArrangementViewOptions = {
  samplesPerPixel: 1024,
  sampleRate: RATE,
  mono: false,
  regeneratePeaks: false,
  baseScale: 256,
  placeholderSampleRate: RATE,
};

function clip(id: string, startSeconds: number, seconds = 1): AudioClip {
  return {
    ...sampleClip({
      startSample: startSeconds * RATE,
      durationSamples: seconds * RATE,
      offsetSamples: 0,
      sampleRate: RATE,
      sourceDurationSamples: 8 * RATE,
    }),
    id,
  };
}

function loading(id: string, fields: Partial<LoadingClip> = {}): LoadingClip {
  return { id, src: `/${id}.opus`, ...fields } as LoadingClip;
}

function track(id: string, clips: ArrangementTrack['clips']): ArrangementTrack {
  return { ...createTrack({ name: id, clips: [] }), id, clips } as ArrangementTrack;
}

function waveformData(seconds: number): WaveformDataObject {
  const bins = Math.ceil((seconds * RATE) / 256);
  const data: number[] = [];
  for (let i = 0; i < bins; i++) data.push(-(i % 100), i % 100);
  return WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: RATE,
    samples_per_pixel: 256,
    bits: 16,
    length: bins,
    data,
  }) as unknown as WaveformDataObject;
}

function fakeBuffer(seconds: number, rate = RATE): AudioBuffer {
  return {
    sampleRate: rate,
    length: seconds * rate,
    duration: seconds,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(seconds * rate),
  } as unknown as AudioBuffer;
}

/** A `loadSource` that keeps every call pending until the test settles it. */
function fakeLoads() {
  const calls: Array<{ src: ClipSource; resolve(buffer: AudioBuffer): void }> = [];
  const loadSource: LoadSource = (src) =>
    new Promise<AudioBuffer>((resolve) => {
      calls.push({ src, resolve });
    });
  return { calls, loadSource };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function view(arrangement: Arrangement, options: ArrangementViewOptions = OPTIONS) {
  return renderHook((props: ArrangementViewOptions) => useArrangementView(arrangement, props), {
    initialProps: options,
  });
}

const rowIds = (row: { clipId: string }[]) => row.map((record) => record.clipId);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useArrangementView', () => {
  it('a fader move changes `trackStates` and not `tracks` or `peaksDataArray`', () => {
    const arrangement = createArrangement({
      tracks: [
        track('A', [clip('a1', 0)]),
        track('B', [clip('b1', 0), loading('L', { start: 2, duration: 1 })]),
      ],
    });
    const { result } = view(arrangement);
    const before = result.current;
    expect(before.trackStates.map((s) => s.volume)).toEqual([1, 1]);

    act(() => arrangement.setTrackVolume('A', 0.5));

    const after = result.current;
    expect(after.trackStates).not.toBe(before.trackStates);
    expect(after.trackStates[0]).toEqual({
      name: 'A',
      volume: 0.5,
      muted: false,
      soloed: false,
      pan: 0,
      panLaw: 'auto',
    });
    expect(after.trackStates[1]).toBe(before.trackStates[1]);
    expect(after.tracks).toBe(before.tracks);
    expect(after.peaksDataArray).toBe(before.peaksDataArray);
    expect(after.peaksOptions).toBe(before.peaksOptions);
  });

  it('an arrival replaces the placeholder record with the loaded clip’s record at the same position', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [
        track('A', [
          clip('a1', 0),
          loading('L', { start: 2, duration: 1, waveformData: waveformData(4) }),
          clip('a3', 5),
        ]),
      ],
      loadSource: loads.loadSource,
    });
    attachDecodeContext(arrangement, async () => ({}) as BaseAudioContext);
    const { result } = view(arrangement);
    await act(flush);

    const before = result.current;
    expect(rowIds(before.peaksDataArray[0])).toEqual(['a1', 'L', 'a3']);
    expect(before.peaksDataArray[0][1].isPlaceholder).toBe(true);
    expect(before.tracks[0].clips.map((c) => c.id)).toEqual(['a1', 'a3']);
    expect(before.peaksCacheRef.current.clips.has('L')).toBe(false);

    await act(async () => {
      loads.calls[0].resolve(fakeBuffer(4));
      await flush();
    });

    const after = result.current;
    const row = after.peaksDataArray[0];
    expect(rowIds(row)).toEqual(['a1', 'L', 'a3']);
    expect(row[1].isPlaceholder).toBe(false);
    expect(row[1].startSample).toBe(2 * RATE);
    expect(row[1].peaks.length).toBeGreaterThan(0);
    expect(row[0]).toBe(before.peaksDataArray[0][0]);
    expect(row[2]).toBe(before.peaksDataArray[0][2]);
    expect(after.tracks[0].clips.map((c) => c.id)).toEqual(['a1', 'L', 'a3']);
    expect(after.peaksCacheRef.current.clips.get('L')?.clipPeaks).toBe(row[1]);
  });

  it('asks the worker for peaks fine enough for a buffer at another rate than the view (#1263)', () => {
    generate.mockClear();
    const arrangement = createArrangement({
      tracks: [track('A', [{ ...clip('a1', 0, 1), audioBuffer: fakeBuffer(8, 44100) }])],
    });
    view(arrangement);
    // 256 samples at 48 kHz are 235.2 at 44.1 kHz.
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ scale: 235 }));
  });

  it('asks at the buffer’s own rate until the rate of the context is known', () => {
    generate.mockClear();
    const arrangement = createArrangement({
      tracks: [track('A', [{ ...clip('a1', 0, 1), audioBuffer: fakeBuffer(8, 44100) }])],
    });
    view(arrangement, { ...OPTIONS, placeholderSampleRate: null });
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ scale: 256 }));
  });

  it('a loading clip keeps the channels of its peaks file at a zoom the file does not reach', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stereo = WaveformData.create({
      version: 2,
      channels: 2,
      sample_rate: RATE,
      samples_per_pixel: 512,
      bits: 16,
      length: 100,
      data: new Array(400).fill(1),
    }) as unknown as WaveformDataObject;
    const arrangement = createArrangement({
      tracks: [track('A', [loading('L', { waveformData: stereo })])],
    });
    const channels = (samplesPerPixel: number, mono = false) =>
      view(arrangement, { ...OPTIONS, samplesPerPixel, mono }).result.current.peaksDataArray[0][0]
        .peaks.data.length;
    expect([channels(512), channels(256)]).toEqual([2, 2]);
    expect([channels(512, true), channels(256, true)]).toEqual([1, 1]);
  });

  it('`duration` ignores a placeholder that ends later, `placeholdersEnd` of its rows reports it', () => {
    const arrangement = createArrangement({
      tracks: [
        track('A', [clip('a1', 0, 1)]),
        track('B', [loading('L', { start: 3, duration: 2 })]),
      ],
    });
    const { result } = view(arrangement);
    expect(result.current.duration).toBe(1);
    expect(placeholdersEnd(result.current.peaksDataArray)).toBe(5);

    act(() => arrangement.removeTrack('B'));
    expect(placeholdersEnd(result.current.peaksDataArray)).toBe(0);
    expect(result.current.duration).toBe(1);
  });

  it('a track with only a loading clip without duration has a row with no entries and a `trackStates` entry', () => {
    const arrangement = createArrangement({
      tracks: [track('A', [clip('a1', 0)]), track('B', [loading('L')])],
    });
    const { result } = view(arrangement);
    expect(result.current.tracks).toHaveLength(2);
    expect(result.current.tracks[1].clips).toEqual([]);
    expect(result.current.peaksDataArray).toHaveLength(2);
    expect(result.current.peaksDataArray[1]).toEqual([]);
    expect(result.current.trackStates).toHaveLength(2);
    expect(result.current.trackStates[1]).toEqual({
      name: 'B',
      volume: 1,
      muted: false,
      soloed: false,
      pan: 0,
      panLaw: 'auto',
    });
    expect(placeholdersEnd(result.current.peaksDataArray)).toBe(0);
  });

  it('`canUndo` follows `moveClip`, `undo` and `clearHistory`', () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    const { result } = view(arrangement);
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);

    act(() => {
      arrangement.moveClip('a1', 1);
    });
    expect([result.current.canUndo, result.current.canRedo]).toEqual([true, false]);

    act(() => arrangement.undo());
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, true]);

    act(() => arrangement.redo());
    act(() => arrangement.clearHistory());
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);
  });

  it('a clip move keeps `trackStates` and the other rows; a rename gives that track a new entry with its name', () => {
    const arrangement = createArrangement({
      tracks: [
        track('A', [clip('a1', 0)]),
        track('B', [clip('b1', 0), loading('L', { start: 2, duration: 1 })]),
      ],
    });
    const { result } = view(arrangement);
    const states = result.current.trackStates;
    const tracks = result.current.tracks;
    const rows = result.current.peaksDataArray;

    act(() => {
      arrangement.moveClip('a1', 1);
    });
    expect(result.current.tracks).not.toBe(tracks);
    expect(result.current.trackStates).toBe(states);
    expect(result.current.peaksDataArray).not.toBe(rows);
    expect(result.current.peaksDataArray[0]).not.toBe(rows[0]);
    // The row with a placeholder in it is rebuilt from the same records: kept.
    expect(result.current.peaksDataArray[1]).toBe(rows[1]);

    act(() => arrangement.updateTrack('B', (t) => ({ ...t, name: 'Bass' })));
    expect(result.current.trackStates).not.toBe(states);
    expect(result.current.trackStates[0]).toBe(states[0]);
    expect(result.current.trackStates[1].name).toBe('Bass');
  });

  it('own peaks are not called too coarse for the zoom while the rate is not known', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own = { ...clip('a1', 0), waveformData: waveformData(1) };
    const arrangement = createArrangement({ tracks: [track('A', [own])] });
    const finer = { ...OPTIONS, samplesPerPixel: 250, baseScale: 250 };
    const { rerender } = view(arrangement, { ...finer, placeholderSampleRate: null });
    expect(warn).not.toHaveBeenCalled();
    rerender(finer);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a loading clip whose peaks end before the zoom: one warning, when no peaks of its audio are to come', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const waiting = loading('L', { duration: 1, waveformData: waveformData(1) });
    const arrangement = createArrangement({ tracks: [track('A', [waiting])] });
    const finer = { ...OPTIONS, samplesPerPixel: 250, baseScale: 250 };
    const { result, rerender } = view(arrangement, { ...finer, regeneratePeaks: true });
    expect(result.current.peaksDataArray[0][0].peaks.data).toEqual([new Int16Array(0)]);
    expect(warn).not.toHaveBeenCalled();
    rerender(finer);
    expect(warn.mock.calls.map(([text]) => String(text))).toEqual([
      expect.stringContaining('is blank at zooms finer than 256'),
    ]);
  });

  it('no placeholder record while the rate is not known; it appears, at the real rate, when it is', () => {
    const arrangement = createArrangement({
      tracks: [track('A', [clip('a1', 0), loading('L', { start: 2, duration: 1 })])],
    });
    const { result, rerender } = view(arrangement, { ...OPTIONS, placeholderSampleRate: null });
    expect(rowIds(result.current.peaksDataArray[0])).toEqual(['a1']);
    expect(placeholdersEnd(result.current.peaksDataArray)).toBe(0);

    const realRate = 44100;
    rerender({ ...OPTIONS, placeholderSampleRate: realRate });
    const row = result.current.peaksDataArray[0];
    expect(rowIds(row)).toEqual(['a1', 'L']);
    expect(row[1].isPlaceholder).toBe(true);
    expect(row[1].sampleRate).toBe(realRate);
    expect(row[1].startSample).toBe(2 * realRate);
    expect(placeholdersEnd(result.current.peaksDataArray)).toBe(3);
  });
});
