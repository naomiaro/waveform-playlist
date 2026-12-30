import { describe, expect, it, vi } from 'vitest';
import { beatsAxis } from '../beatsAxis';
import { cutSegmentPeaks, segmentDrawing, takeSegments } from '../segmentPeaks';
import { firstTempoZoom, timeAxis } from '../timelineAxis';

const RATE = 48000;
/** 60 bpm, and 120 from beat 1 (1 s) on. */
const TEMPOS = [
  { beat: 0, bpm: 60 },
  { beat: 1, bpm: 120 },
];
const evenBars = (samplesPerPixel: number, tempos = TEMPOS) =>
  beatsAxis.create({ tempos, sampleRate: RATE, samplesPerPixel });
/** 100 px a beat: 480 samples a pixel at 60 bpm, 240 at 120. */
const AXIS = evenBars(240);
const CLIP = { start: 0, offset: 0, duration: 2 };

const audioOf = (samples: Float32Array) =>
  ({
    length: samples.length,
    duration: samples.length / RATE,
    numberOfChannels: 1,
    sampleRate: RATE,
    getChannelData: () => samples,
  }) as unknown as AudioBuffer;
/** Peaks of `audio`, 128 samples each, 16 bits. */
const peaksOf = (samples: Float32Array, scale = 128) => ({
  scale,
  bits: 16,
  sample_rate: RATE,
  channel: () => {
    const part = (i: number) => [...samples.subarray(i * scale, (i + 1) * scale)];
    return {
      min_sample: (i: number) => Math.floor(32767 * Math.min(...part(i))),
      max_sample: (i: number) => Math.floor(32767 * Math.max(...part(i))),
    };
  },
});
const nothing = () => {
  throw new Error('not asked for');
};

describe('firstTempoZoom', () => {
  it('is the zoom on even time, and that at the first tempo on even bars', () => {
    const time = timeAxis.create({ tempos: TEMPOS, sampleRate: RATE, samplesPerPixel: 240 });
    expect(firstTempoZoom(time, TEMPOS)).toBe(240);
    expect(firstTempoZoom(AXIS, TEMPOS)).toBeCloseTo(480, 9);
    expect(firstTempoZoom(evenBars(240, []), [])).toBeCloseTo(240, 9);
  });

  it('is a whole number where the zoom is one, so that rounding it up adds nothing', () => {
    for (const spp of [600, 700, 1000, 1024, 3000]) {
      for (const bpm of [60, 120, 240]) {
        const tempos = [{ beat: 0, bpm }];
        const axis = beatsAxis.create({ tempos, sampleRate: 48000, samplesPerPixel: spp });
        expect(firstTempoZoom(axis, tempos)).toBe((spp * 120) / bpm);
      }
    }
    const tempos = [{ beat: 0, bpm: 119.99999 }];
    const axis = beatsAxis.create({ tempos, sampleRate: 48000, samplesPerPixel: 700 });
    expect(firstTempoZoom(axis, tempos)).toBeGreaterThan(700);
  });
});

describe('cutSegmentPeaks', () => {
  it('makes a bar for each pixel of audio, from the samples under it', () => {
    // A click at 1.5 s: beat 2, pixel 200.
    const samples = new Float32Array(2 * RATE);
    samples[1.5 * RATE] = 0.5;
    const source = { peaks: peaksOf(samples), audio: audioOf(samples), extract: nothing };
    const cut = cutSegmentPeaks(CLIP, AXIS, source, { samplesPerPixel: 480, mono: false });
    expect(cut.length).toBe(300);
    expect(cut.segments).toBeUndefined();
    const loud = [...cut.data[0]].flatMap((value, i) => (value > 0 ? [(i - 1) / 2] : []));
    expect(loud).toEqual([200]);
  });

  it('gives the samples of audio at the closest zooms, with a line in each stretch', () => {
    const axis = evenBars(1);
    const clip = { start: 0.99, offset: 0, duration: 0.02 };
    const samples = new Float32Array(960).fill(0.25);
    const source = { peaks: peaksOf(samples), audio: audioOf(samples), extract: nothing };
    const cut = cutSegmentPeaks(clip, axis, source, { samplesPerPixel: 2, mono: false });
    expect(cut.lineSamplesPerPixel).toBe(2);
    expect(cut.data[0].length).toBe(2 * 960);
    // 480 samples at 60 bpm, 2 to a pixel, then 480 at 120 bpm.
    expect(cut.length).toBe(720);
    const drawing = segmentDrawing(cut.segments ?? [], true);
    const zooms = drawing.lines(0, 720).map((line) => line.samplesPerPixel);
    expect(zooms.map((zoom) => Math.round(zoom * 1000) / 1000)).toEqual([2, 1]);
    expect(drawing.lines(300, 720)).toHaveLength(1);
    expect(drawing.peaksUnder(10, 11)).toBeUndefined();
  });

  it('gives given peaks as they are, and the stretches to draw them in', () => {
    const extract = vi.fn(() => ({ length: 188, bits: 8 as const, data: [new Int8Array(376)] }));
    const peaks = peaksOf(new Float32Array(0), 512);
    const cut = cutSegmentPeaks(
      CLIP,
      AXIS,
      { peaks, extract },
      { samplesPerPixel: 480, mono: false }
    );
    expect(extract).toHaveBeenCalledWith(0, 2 * RATE);
    expect(cut.length).toBe(300);
    expect(cut.lineSamplesPerPixel).toBeUndefined();
    const { peaksUnder } = segmentDrawing(cut.segments ?? [], false);
    // Pixel 100 is 1 s: peak 93.75. Pixel 200 is 1.5 s: peak 140.6.
    expect(peaksUnder(100, 101)).toEqual({ start: 93, end: 95 });
    expect(peaksUnder(200, 210)).toEqual({ start: 140, end: 146 });
    expect(peaksUnder(300, 301)).toBeUndefined();
  });

  it('is one stretch where the song has one tempo', () => {
    const extract = () => ({ length: 188, bits: 8 as const, data: [new Int8Array(376)] });
    const source = { peaks: peaksOf(new Float32Array(0), 512), extract };
    const axis = evenBars(240, [{ beat: 0, bpm: 120 }]);
    const { segments } = cutSegmentPeaks(CLIP, axis, source, { samplesPerPixel: 240, mono: true });
    expect(segments).toEqual([{ start: 0, end: 187.5, pixelStart: 0, pixelEnd: 400 }]);
  });
});

describe('takeSegments', () => {
  it('lies where the clip will be, and counts in the peaks that are drawn', () => {
    // 1.5 s taken, 0.5 s late: 1 s from beat 0.5 on, to beat 2 at 1.5 s.
    const segments = takeSegments(AXIS, {
      start: 0.5,
      samples: 1.5 * RATE,
      lateSamples: 0.5 * RATE,
      rate: RATE,
      scale: 480,
      skippedPeaks: 50,
    });
    const last = segments[segments.length - 1];
    expect(segments[0]).toMatchObject({ start: 0, pixelStart: 0 });
    expect(last.end).toBeCloseTo(100, 6);
    expect(last.pixelEnd).toBeCloseTo(150, 6);
  });

  it('is empty until something is heard', () => {
    const take = { start: 0, samples: 10, lateSamples: 10, rate: RATE, scale: 1, skippedPeaks: 0 };
    expect(takeSegments(AXIS, take)).toEqual([]);
  });
});
