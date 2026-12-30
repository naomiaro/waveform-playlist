// @vitest-environment jsdom
//
// `timelineAxis={beatsAxis}` through both providers: what is drawn where, and what a
// tempo change does to it. 50 px to a beat (480 samples per pixel, 48000 Hz).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import WaveformData from 'waveform-data';
import { beatsAxis, createValueSource, timeAxis } from '@waveform-playlist/core';
import type { RecordingProgress, TempoChange, TimelineAxis } from '@waveform-playlist/core';

vi.mock('../playout/resolveMediaElementPlayout', () => ({
  resolveMediaElementPlayout: () => new Promise(() => {}),
}));

import { MediaElementProvider } from '../MediaElementProvider';
import type { TrackClipPeaks } from '../WebAudioProvider';
import { useMediaElementTrack } from '../contexts/mediaElementContexts';
import { ComposedWaveform } from './testCompositions';
import { useTimeline, useTimelineAxis } from '../contexts/providerContexts';
import { useClipSplitting } from '../hooks/useClipSplitting';
import { resetPartWarnings } from '../components/partWarnings';
import { renderWithArrangement } from './helpers/arrangementProvider';
import { clip, track } from './helpers/engineHarness';

const STEP: TempoChange[] = [
  { beat: 0, bpm: 120 },
  { beat: 4, bpm: 60 },
];
const seen = {} as { axis: TimelineAxis; rows: readonly TrackClipPeaks[] };
let split: ReturnType<typeof useClipSplitting>;
const Probe: React.FC = () => {
  seen.axis = useTimelineAxis();
  seen.rows = useTimeline().peaksDataArray;
  split = useClipSplitting();
  return null;
};
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetPartWarnings();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mount = (
  tracks: Parameters<typeof renderWithArrangement>[0],
  timelineAxis: unknown = beatsAxis
) =>
  renderWithArrangement(tracks, {
    samplesPerPixel: 480,
    zoomLevels: [240, 480],
    timelineAxis: timelineAxis as typeof beatsAxis,
    children: (
      <>
        <Probe />
        <ComposedWaveform />
      </>
    ),
  });
/** The box of the one clip there is. */
const box = () => {
  const { left, width } = document.querySelector<HTMLElement>('[data-clip-container]')!.style;
  return { left, width };
};

describe('the timelineAxis prop', () => {
  it.each([null, timeAxis])('%o draws even time, without a warning', (given) => {
    mount([], given);
    expect(seen.axis.timebase).toBe('seconds');
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns about a value that is no axis, and draws even time', () => {
    mount([], 'beats');
    expect(seen.axis.timebase).toBe('seconds');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('beatsAxis, not the string "beats"');
  });

  it('can change', () => {
    const view = mount([track('A', [clip('a', 1, 2)])]);
    act(() => view.arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] }));
    expect(box().left).toBe('100px');
    view.update({ timelineAxis: timeAxis });
    expect(box()).toEqual({ left: '200px', width: '200px' });
  });
});

describe('WebAudioProvider on even bars', () => {
  it('draws a clip as wide as its beats, in stretches, and follows the tempo', () => {
    const peaks = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: 48000,
      samples_per_pixel: 256,
      bits: 8,
      length: 375,
      data: new Array(750).fill(10),
    });
    const a = { ...clip('a', 1, 2), waveformData: peaks };
    const view = mount([{ ...track('A', [a]), timebase: 'seconds' }]);
    expect(box()).toEqual({ left: '100px', width: '200px' });
    act(() => view.arrangement.setMusicalTime({ tempos: STEP, meters: [] }));
    // Beat 2 to beat 5: a second at 120 bpm, and one at 60.
    expect(box()).toEqual({ left: '100px', width: '150px' });
    const { peaks: drawn } = seen.rows[0][0];
    expect(drawn.length).toBe(150);
    expect(drawn.segments).toMatchObject([
      { pixelStart: 0, pixelEnd: 100 },
      { pixelStart: 100, pixelEnd: 150 },
    ]);
  });

  it.each([
    ['even bars', beatsAxis, 4],
    ['even time', timeAxis, 2],
  ])('audio without a timebase, on %s', async (_name, kind, start) => {
    // Before the first engine, and with it.
    for (const isAttached of [false, true]) {
      const view = mount([track('A', [clip('a', 2, 1)])], kind);
      if (isAttached) await waitFor(() => expect(view.adapters[0]?.count('setTracks')).toBe(1));
      act(() => view.arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] }));
      expect(view.arrangement.getTracks()[0].clips[0].start).toBe(start);
      cleanup();
    }
  });

  it('draws a running take where its clip will be', async () => {
    const view = mount([track('A')]);
    await waitFor(() => expect(view.arrangement.canPlay).toBe(true));
    act(() => view.arrangement.setMusicalTime({ tempos: STEP, meters: [] }));
    const { source } = createValueSource<RecordingProgress>({
      duration: 3,
      peaks: [new Int16Array(600).fill(1)],
    });
    view.update({
      children: (
        <ComposedWaveform
          recordingState={{
            isRecording: true,
            trackId: 'A',
            startSample: 48000,
            progress: source,
            bits: 16,
          }}
        />
      ),
    });
    // From beat 2 to beat 6: a second at 120 bpm, and two at 60.
    expect(box()).toEqual({ left: '100px', width: '200px' });
  });

  it('splits at the exact time, whatever the zoom', () => {
    const view = mount([track('A', [clip('a', 0, 4)])], timeAxis);
    act(() => void split.splitClipAt('a', 1.23456));
    const [left, right] = view.arrangement.getTracks()[0].clips;
    expect(left.duration).toBeCloseTo(1.23456, 8);
    expect(right.start).toBeCloseTo(1.23456, 8);
  });
});

describe('MediaElementProvider on even bars', () => {
  const LENGTH = 800;
  // 8 s at 441 samples per peak.
  const waveformData = WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: 44100,
    samples_per_pixel: 441,
    bits: 8,
    length: LENGTH,
    data: new Array(LENGTH * 2).fill(10),
  });
  const TRACK = { source: 'test.mp3', waveformData, name: 'Test' };
  const shown = {} as { axis: TimelineAxis; rows: readonly TrackClipPeaks[] };
  const MediaProbe: React.FC = () => {
    shown.axis = useTimelineAxis();
    shown.rows = useMediaElementTrack().peaksDataArray;
    return null;
  };
  const draw = (samplesPerPixel: number, tempos: TempoChange[], peaks = waveformData) =>
    render(
      <MediaElementProvider
        track={{ ...TRACK, waveformData: peaks }}
        samplesPerPixel={samplesPerPixel}
        timelineAxis={beatsAxis}
        musicalTime={{ tempos, meters: [] }}
      >
        <MediaProbe />
      </MediaElementProvider>
    );

  it('draws the audio over its beats', () => {
    // 882 samples per pixel: 25 px to a beat. 4 beats in 2 s, then 6 in 6 s.
    draw(882, STEP);
    const { peaks } = shown.rows[0][0];
    expect(peaks.length).toBe(250);
    expect(peaks.segments).toHaveLength(2);
  });

  it('is no finer than the peaks at the first tempo', () => {
    draw(100, [{ beat: 0, bpm: 60 }]);
    // A pixel of 441 samples: at 60 bpm, half as many at 120.
    expect(shown.axis.pixelAtSeconds(1)).toBeCloseTo(100, 6);
    expect(shown.axis.samplesPerPixel).toBeCloseTo(220.5, 6);
    expect(shown.rows[0][0].peaks.length).toBe(LENGTH);
  });

  it('draws peaks of one sample at the zoom of the first tempo', () => {
    const samples = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: 44100,
      samples_per_pixel: 1,
      bits: 8,
      length: LENGTH,
      data: new Array(LENGTH * 2).fill(10),
    });
    draw(2, [{ beat: 0, bpm: 60 }], samples);
    expect(shown.rows[0][0].peaks.lineSamplesPerPixel).toBeCloseTo(4, 6);
  });

  it('draws tempos that cannot be a song at 120 bpm', () => {
    draw(441, [{ beat: 3, bpm: -1 }]);
    expect(shown.axis.pixelAtSeconds(1)).toBeCloseTo(100, 6);
  });
});
