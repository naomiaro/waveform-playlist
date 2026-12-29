// Per-clip peaks cache (#692). The provider derives `peaksDataArray` during
// render; what makes that cheap is that a clip whose inputs did not change
// keeps the SAME typed arrays, the same `ClipPeaks` object and (when nothing
// in its track changed) the same per-track array. Canvas redraws, clip
// re-renders and row re-renders are each keyed on one of those identities.
import { describe, it, expect, vi, afterEach } from 'vitest';
import WaveformData from 'waveform-data';
import {
  clipKind,
  clipPixelWidth,
  createMidiClip,
  timeAxis,
  type AudioClip,
  type ClipTrack,
  type SongTempo,
  type TrackClip,
} from '@waveform-playlist/core';
import { midiClipAt, songTempoOf } from '@waveform-playlist/engine';
import { TEMPO } from './helpers/tempo';
import {
  derivePeaks,
  EMPTY_PEAKS_CACHE,
  extractClipPeaks as cutClipPeaks,
} from '../utils/derivePeaks';
import type { DerivePeaksOptions, PeaksCache } from '../utils/derivePeaks';
import { placeholderPeaks } from '../utils/placeholderPeaks';
import { drawnAt } from './helpers/evenTime';

const SAMPLE_RATE = 48000;
const SCALE = 256;

function makeWaveformData(
  bins: number,
  sampleRate = SAMPLE_RATE,
  samplesPerPeak = SCALE,
  channels = 1
): WaveformData {
  const data: number[] = [];
  for (let i = 0; i < bins * channels; i++) {
    const level = Math.floor(i / channels) % 100;
    data.push(-level, level);
  }
  return WaveformData.create({
    version: 2,
    channels,
    sample_rate: sampleRate,
    samples_per_pixel: samplesPerPeak,
    bits: 16,
    length: bins,
    data,
  });
}

function makeBuffer(channels = 1): AudioBuffer {
  const samples = new Float32Array(SCALE * 400);
  return {
    numberOfChannels: channels,
    sampleRate: SAMPLE_RATE,
    length: samples.length,
    getChannelData: () => samples,
  } as unknown as AudioBuffer;
}

function makeClip(id: string, overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    id,
    start: 0,
    duration: (SCALE * 40) / SAMPLE_RATE,
    offset: 0,
    sourceDuration: (SCALE * 400) / SAMPLE_RATE,
    gain: 1,
    ...overrides,
  } as AudioClip;
}

function makeTrack(id: string, clips: TrackClip[]): ClipTrack {
  return {
    kind: clips[0] ? clipKind(clips[0]) : 'audio',
    id,
    name: id,
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

/** `extractClipPeaks` takes the zoom and the rate alone. */
const extractClipPeaks = (
  clip: Parameters<typeof cutClipPeaks>[0],
  data: Parameters<typeof cutClipPeaks>[1],
  {
    axis,
    zoom,
    ...view
  }: Pick<DerivePeaksOptions, 'axis' | 'zoom' | 'mono'> & { fitWidth?: number }
) => cutClipPeaks(clip, data, { ...view, samplesPerPixel: zoom, sampleRate: axis.sampleRate });
const OPTIONS = { ...drawnAt(1024, SAMPLE_RATE), tempo: TEMPO, mono: false };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('extractClipPeaks (#1279)', () => {
  it.each([
    [140, 102858],
    [1024, 14063],
  ])(
    'covers five minutes at %i samples per pixel, including the last partial pixel',
    (spp, width) => {
      const clip = { start: 0, offset: 0, duration: 300 };
      const data = makeWaveformData(Math.ceil((300 * 44100) / 128), 44100, 128);
      const peaks = extractClipPeaks(clip, data, { ...OPTIONS, ...drawnAt(spp) });
      expect(peaks.length).toBe(width);
      expect(peaks.data[0]).toHaveLength(width * 2);
    }
  );

  it('keeps the original bins of a trim at equal rates, including both partial bins', () => {
    const clip = { start: 0, offset: 384 / SAMPLE_RATE, duration: 512 / SAMPLE_RATE };
    const peaks = extractClipPeaks(clip, makeWaveformData(10), {
      ...OPTIONS,
      ...drawnAt(SCALE),
    });
    expect(peaks.length).toBe(3);
    expect(peaks.data[0]).toEqual(new Int16Array([-1, 1, -2, 2, -3, 3]));
  });
});

describe('extractClipPeaks at the closest zooms: a line through the samples', () => {
  const clip = { start: 0, offset: 10 / SAMPLE_RATE, duration: 101 / SAMPLE_RATE };
  const at = (samplesPerPixel: number, more = {}) => ({
    ...OPTIONS,
    ...drawnAt(samplesPerPixel),
    ...more,
  });

  it.each([
    [2, 51],
    [1.5, 68],
    [1, 101],
    [0.5, 202],
  ])('keeps every sample and the next at %d per pixel, on %i pixels', (zoom, width) => {
    const cut = extractClipPeaks(clip, makeWaveformData(400, SAMPLE_RATE, 1), at(zoom));
    expect(cut.lineSamplesPerPixel).toBe(zoom);
    expect(cut.length).toBe(width);
    expect(cut.data[0]).toHaveLength(2 * 102);
    expect(cut.data[0][1]).toBe(10);
  });

  it('ends the left half of a split on the first sample of the right one', () => {
    const data = makeWaveformData(400, SAMPLE_RATE, 1);
    const half = (offset: number) => ({
      start: offset / SAMPLE_RATE,
      offset: offset / SAMPLE_RATE,
      duration: 200 / SAMPLE_RATE,
    });
    const [left, right] = [0, 200].map((offset) => extractClipPeaks(half(offset), data, at(1)));
    expect([left.length, right.length]).toEqual([200, 200]);
    expect(left.data[0].slice(400)).toEqual(right.data[0].slice(0, 2));
    // The source ends with the right half.
    expect(right.data[0]).toHaveLength(2 * 200);
  });

  it('draws bars farther out, the same ones that coarser peaks give', () => {
    const fine = extractClipPeaks(clip, makeWaveformData(400, SAMPLE_RATE, 1), at(4));
    const coarse = makeWaveformData(400, SAMPLE_RATE, 1).resample({ scale: 2 });
    expect(fine).toEqual(extractClipPeaks(clip, coarse, at(4)));
    expect(fine.lineSamplesPerPixel).toBeUndefined();
  });

  it('draws bars from peaks of 2 samples each', () => {
    const cut = extractClipPeaks(clip, makeWaveformData(400, SAMPLE_RATE, 2), at(2));
    expect(cut.lineSamplesPerPixel).toBeUndefined();
    expect(cut.length).toBe(51);
  });

  it('counts the samples of audio at another rate, inside the box of the clip', () => {
    const second = { start: 0, offset: 0, duration: 1 };
    const cut = extractClipPeaks(
      second,
      makeWaveformData(44100, 44100, 1),
      at(2, { fitWidth: 24000 })
    );
    expect(cut.lineSamplesPerPixel).toBeCloseTo(1.8375, 10);
    expect(cut.length).toBe(24000);
    expect(cut.data[0]).toHaveLength(2 * 44100);
    // A box a pixel narrower than its samples cuts them.
    const narrow = at(2, { fitWidth: 23999 });
    expect(extractClipPeaks(second, makeWaveformData(44100, 44100, 1), narrow).length).toBe(23999);
    // Two samples of 96 kHz audio fill a pixel at 1 sample of a 48 kHz view.
    const high = extractClipPeaks(second, makeWaveformData(96000, 96000, 1), at(1));
    expect(high.lineSamplesPerPixel).toBe(2);
    const farther = extractClipPeaks(second, makeWaveformData(96000, 96000, 1), at(2));
    expect(farther.lineSamplesPerPixel).toBeUndefined();
  });
});

describe('derivePeaks', () => {
  it('extracts peaks from the generated waveform data of the clip buffer', () => {
    const buffer = makeBuffer();
    const generated = makeWaveformData(400);
    const tracks = [makeTrack('t1', [makeClip('a', { audioBuffer: buffer })])];

    const { result } = derivePeaks(
      tracks,
      { ...OPTIONS, getGeneratedWaveformData: (b) => (b === buffer ? generated : undefined) },
      EMPTY_PEAKS_CACHE
    );

    expect(result).toHaveLength(1);
    expect(result[0][0].clipId).toBe('a');
    expect(result[0][0].trackName).toBe('t1');
    expect(result[0][0].peaks.length).toBe(10);
  });

  it.each([5, 300])('draws the exact bars of the audio at %d samples per pixel', (zoom) => {
    // One loud sample in each 1280: its bar, and no neighbour, is tall.
    const samples = Float32Array.from({ length: 12800 }, (_, i) => (i % 1280 === 700 ? 0.5 : 0));
    const audioBuffer = { ...makeBuffer(), length: 12800, getChannelData: () => samples };
    const generated = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: SAMPLE_RATE,
      samples_per_pixel: 128,
      bits: 16,
      length: 100,
      data: Array.from({ length: 200 }, (_, i) => (i % 2 && (i >> 1) % 10 === 5 ? 16383 : 0)),
    });
    const clip = makeClip('a', { audioBuffer, duration: 12800 / SAMPLE_RATE });
    const options = {
      ...OPTIONS,
      ...drawnAt(zoom),
      getGeneratedWaveformData: () => generated,
    };
    const [[{ peaks }]] = derivePeaks([makeTrack('t1', [clip])], options, EMPTY_PEAKS_CACHE).result;
    const tall = Array.from({ length: peaks.length }, (_, x) => x).filter(
      (x) => peaks.data[0][2 * x + 1] > 0
    );
    expect(tall).toEqual(Array.from({ length: 10 }, (_, i) => Math.floor((i * 1280 + 700) / zoom)));
  });

  it('returns everything by identity when nothing changed', () => {
    const buffer = makeBuffer();
    const generated = makeWaveformData(400);
    const getGeneratedWaveformData = () => generated;
    const tracks = [makeTrack('t1', [makeClip('a', { audioBuffer: buffer })])];
    const first = derivePeaks(tracks, { ...OPTIONS, getGeneratedWaveformData }, EMPTY_PEAKS_CACHE);

    // A new tracks array with new track objects, as an engine statechange produces.
    const again = [makeTrack('t1', [...tracks[0].clips])];
    const second = derivePeaks(again, { ...OPTIONS, getGeneratedWaveformData }, first);

    expect(second.result).toBe(first.result);
  });

  it('gives new arrays only to the clip that was trimmed', () => {
    const buffer = makeBuffer();
    const generated = makeWaveformData(400);
    const getGeneratedWaveformData = () => generated;
    const a = makeClip('a', { audioBuffer: buffer });
    const b = makeClip('b', { audioBuffer: buffer, start: (SCALE * 100) / SAMPLE_RATE });
    const c = makeClip('c', { audioBuffer: buffer });
    const first = derivePeaks(
      [makeTrack('t1', [a, b]), makeTrack('t2', [c])],
      { ...OPTIONS, getGeneratedWaveformData },
      EMPTY_PEAKS_CACHE
    );

    const trimmed = { ...a, duration: (SCALE * 20) / SAMPLE_RATE };
    const second = derivePeaks(
      [makeTrack('t1', [trimmed, b]), makeTrack('t2', [c])],
      { ...OPTIONS, getGeneratedWaveformData },
      first
    );

    expect(second.result).not.toBe(first.result);
    // The trimmed clip: new peaks.
    expect(second.result[0][0].peaks).not.toBe(first.result[0][0].peaks);
    expect(second.result[0][0].peaks.length).toBe(5);
    // Its neighbour on the same track: same ClipPeaks object.
    expect(second.result[0][1]).toBe(first.result[0][1]);
    // The other track: same array.
    expect(second.result[1]).toBe(first.result[1]);
  });

  it('keeps the typed arrays when a clip only moves', () => {
    const generated = makeWaveformData(400);
    const getGeneratedWaveformData = () => generated;
    const a = makeClip('a', { audioBuffer: makeBuffer() });
    const first = derivePeaks(
      [makeTrack('t1', [a])],
      { ...OPTIONS, getGeneratedWaveformData },
      EMPTY_PEAKS_CACHE
    );

    const moved = { ...a, start: (SCALE * 8) / SAMPLE_RATE };
    const second = derivePeaks(
      [makeTrack('t1', [moved])],
      { ...OPTIONS, getGeneratedWaveformData },
      first
    );

    expect(second.result[0][0]).not.toBe(first.result[0][0]);
    expect(second.result[0][0].startSample).toBe(SCALE * 8);
    expect(second.result[0][0].peaks).toBe(first.result[0][0].peaks);
  });

  it('recomputes a stereo clip when zoom or mono changes', () => {
    const generated = makeWaveformData(400, SAMPLE_RATE, SCALE, 2);
    const getGeneratedWaveformData = () => generated;
    const tracks = [makeTrack('t1', [makeClip('a', { audioBuffer: makeBuffer(2) })])];
    const first = derivePeaks(tracks, { ...OPTIONS, getGeneratedWaveformData }, EMPTY_PEAKS_CACHE);

    const zoomed = derivePeaks(
      tracks,
      {
        ...drawnAt(2048, SAMPLE_RATE),
        tempo: TEMPO,
        mono: false,
        getGeneratedWaveformData,
      },
      first
    );
    expect(zoomed.result[0][0].peaks).not.toBe(first.result[0][0].peaks);
    expect(zoomed.result[0][0].peaks.length).toBe(5);

    const mono = derivePeaks(
      tracks,
      {
        ...drawnAt(1024, SAMPLE_RATE),
        tempo: TEMPO,
        mono: true,
        getGeneratedWaveformData,
      },
      first
    );
    expect(mono.result[0][0].peaks).not.toBe(first.result[0][0].peaks);
  });

  it('replaces empty peaks once the worker result for the buffer arrives', () => {
    const buffer = makeBuffer(2);
    const tracks = [makeTrack('t1', [makeClip('a', { audioBuffer: buffer })])];
    const first = derivePeaks(
      tracks,
      { ...OPTIONS, getGeneratedWaveformData: () => undefined },
      EMPTY_PEAKS_CACHE
    );
    // Empty, but with the buffer's channel count so the track height does not jump.
    expect(first.result[0][0].peaks.length).toBe(0);
    expect(first.result[0][0].peaks.data).toHaveLength(2);

    const generated = makeWaveformData(400, SAMPLE_RATE, SCALE, 2);
    const second = derivePeaks(
      tracks,
      { ...OPTIONS, getGeneratedWaveformData: () => generated },
      first
    );
    expect(second.result[0][0].peaks.length).toBe(10);
  });

  it('prefers the clip own waveformData and ignores a later worker result', () => {
    const buffer = makeBuffer();
    const own = makeWaveformData(400);
    const tracks = [makeTrack('t1', [makeClip('a', { audioBuffer: buffer, waveformData: own })])];
    const first = derivePeaks(
      tracks,
      { ...OPTIONS, getGeneratedWaveformData: () => undefined },
      EMPTY_PEAKS_CACHE
    );
    expect(first.result[0][0].peaks.length).toBe(10);

    const second = derivePeaks(
      tracks,
      { ...OPTIONS, getGeneratedWaveformData: () => makeWaveformData(400) },
      first
    );
    expect(second.result).toBe(first.result);
  });

  describe('at a zoom finer than own peaks reach (#1262)', () => {
    // At 256 and 44.1 kHz, where the view needs 235.
    const clipOf = (audio?: AudioBuffer) =>
      makeClip('a', { audioBuffer: audio, waveformData: makeWaveformData(400, 44100) });
    const at = (samplesPerPixel: number, regeneratePeaks: boolean, generated?: WaveformData) => ({
      ...OPTIONS,
      ...drawnAt(samplesPerPixel),
      regeneratePeaks,
      getGeneratedWaveformData: () => generated,
    });
    // Another scale than its own, so its peaks differ from the file's.
    const generated = makeWaveformData(800, SAMPLE_RATE, 128);
    const rows = (cache: ReturnType<typeof derivePeaks>) =>
      cache.result[0][0].peaks.data.map((row) => row.length / 2);

    it('off: blank with its lanes, whatever the worker has, and a warning once', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const tracks = [makeTrack('t1', [clipOf(makeBuffer()), { ...clipOf(), id: 'b' }])];
      let cache = EMPTY_PEAKS_CACHE;
      for (const zoom of [256, 128, 256]) {
        cache = derivePeaks(tracks, at(zoom, false, generated), cache);
        expect(rows(cache)).toEqual([0]);
      }
      expect(warn).toHaveBeenCalledTimes(2); // one for each clip's peaks
      const blank = (id: string) =>
        `[waveform-playlist] Clip "${id}" is blank at zooms finer than 279 samples per pixel, ` +
        'where its pre-computed peaks end. ';
      expect(warn.mock.calls.map(([message]) => message)).toEqual([
        blank('a') +
          'Give it finer peaks, or set regeneratePeaks to draw closer zooms from its audio.',
        blank('b') + 'It has no audio to draw them from: give it finer peaks.',
      ]);
      cache = derivePeaks(tracks, at(279, false, generated), cache);
      expect(rows(cache)).toEqual([36]);
    });

    it('on: blank with no warning until the generated ones are there', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const tracks = [makeTrack('t1', [clipOf(makeBuffer())])];
      const waiting = derivePeaks(tracks, at(256, true), EMPTY_PEAKS_CACHE);
      expect(rows(waiting)).toEqual([0]);
      expect(warn).not.toHaveBeenCalled();
      const arrived = derivePeaks(tracks, at(256, true, generated), waiting);
      expect(rows(arrived)).toEqual([40]);
    });

    it('a MIDI clip that carries such peaks is not called blank', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const midi = { ...clipOf(), midiNotes: [] } as unknown as TrackClip;
      derivePeaks([makeTrack('t1', [midi])], at(256, false), EMPTY_PEAKS_CACHE);
      expect(warn.mock.calls.filter(([text]) => String(text).includes('is blank'))).toEqual([]);
    });

    it('on, with no audio: blank, with the warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      derivePeaks([makeTrack('t1', [clipOf()])], at(256, true), EMPTY_PEAKS_CACHE);
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('warns of nothing at a rate that is only assumed, and says it when it is known', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const tracks = [makeTrack('t1', [clipOf()])];
      const before = derivePeaks(
        tracks,
        { ...at(256, false), isRateKnown: false },
        EMPTY_PEAKS_CACHE
      );
      expect(warn).not.toHaveBeenCalled();
      derivePeaks(tracks, { ...at(256, false), isRateKnown: true }, before);
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  it('own data whose numbers cannot be used is none', () => {
    const generated = makeWaveformData(400, SAMPLE_RATE, SCALE, 2);
    for (const broken of [
      { scale: 256, sample_rate: NaN },
      { scale: NaN, sample_rate: SAMPLE_RATE },
    ]) {
      const waveformData = { duration: 2, length: 400, channels: 1, ...broken } as never;
      const clip = makeClip('a', { audioBuffer: makeBuffer(2), waveformData });
      const options = { ...OPTIONS, getGeneratedWaveformData: () => generated };
      const [[drawn]] = derivePeaks([makeTrack('t1', [clip])], options, EMPTY_PEAKS_CACHE).result;
      expect(drawn.peaks.length).toBe(10);
    }
  });

  describe('own peaks at another rate and regeneratePeaks (#1262)', () => {
    const own = makeWaveformData(400, 44100);
    const generated = makeWaveformData(800, SAMPLE_RATE, 128);
    const tracks = [
      makeTrack('t1', [makeClip('a', { audioBuffer: makeBuffer(), waveformData: own })]),
    ];
    const at = (regeneratePeaks: boolean, worker?: WaveformData) => ({
      ...OPTIONS,
      regeneratePeaks,
      getGeneratedWaveformData: () => worker,
    });
    const first = (cache: ReturnType<typeof derivePeaks>) => cache.result[0][0].peaks;

    it('off: they stay when the generated ones are there, by identity', () => {
      const before = derivePeaks(tracks, at(false), EMPTY_PEAKS_CACHE);
      expect(derivePeaks(tracks, at(false, generated), before).result).toBe(before.result);
    });

    it('on: drawn until the generated ones are there, then replaced in the same box', () => {
      const before = derivePeaks(tracks, at(true), EMPTY_PEAKS_CACHE);
      expect(first(before).length).toBe(10);
      expect(derivePeaks(tracks, at(true), before).result).toBe(before.result);

      const after = derivePeaks(tracks, at(true, generated), before);
      const without = [makeTrack('t1', [makeClip('a', { audioBuffer: makeBuffer() })])];
      const exact = derivePeaks(without, at(true, generated), EMPTY_PEAKS_CACHE);
      expect(first(after).data).toEqual(first(exact).data);
      expect(first(after).length).toBe(first(before).length);

      // Switched off again: the given ones are back.
      const off = derivePeaks(tracks, at(false, generated), after);
      expect(first(off).data).toEqual(first(before).data);
    });

    it('on: they stay when the generated ones cannot be cut', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const broken = { scale: 128, sample_rate: SAMPLE_RATE } as unknown as WaveformData;
      const drawn = derivePeaks(tracks, at(true, broken), EMPTY_PEAKS_CACHE);
      expect(first(drawn).length).toBe(10);
    });

    it('on: nothing is drawn when the generated ones cannot be cut where they are needed', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const broken = { scale: 128, sample_rate: SAMPLE_RATE } as unknown as WaveformData;
      const drawn = derivePeaks(
        tracks,
        { ...at(true, broken), ...drawnAt(256) },
        EMPTY_PEAKS_CACHE
      );
      expect(first(drawn).data.map((row) => row.length)).toEqual([0]);
    });

    it("on: own peaks at the view's rate stay, and keep their arrays", () => {
      const same = [
        makeTrack('t1', [
          makeClip('a', { audioBuffer: makeBuffer(), waveformData: makeWaveformData(400) }),
        ]),
      ];
      const before = derivePeaks(same, at(false), EMPTY_PEAKS_CACHE);
      expect(derivePeaks(same, at(true, generated), before).result).toBe(before.result);
    });
  });

  it('own peaks at another rate that end before the clip fill only their part (#1262)', () => {
    // 1 s of peaks on a 2 s clip.
    const cut = (rate: number) =>
      derivePeaks(
        [
          makeTrack('t1', [
            makeClip('a', {
              waveformData: makeWaveformData(Math.ceil(rate / SCALE), rate),
              duration: 2,
              sourceDuration: 2,
            }),
          ]),
        ],
        { ...OPTIONS, getGeneratedWaveformData: () => undefined },
        EMPTY_PEAKS_CACHE
      ).result[0][0].peaks.length;
    expect(cut(SAMPLE_RATE)).toBe(47);
    // The last bin ends at 1.004 s, just past pixel 47.
    expect(cut(44100)).toBe(48);
  });

  it('a mono file of stereo audio has one channel at every zoom, also while the worker runs', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own = makeWaveformData(400, 44100);
    const stereo = WaveformData.create({
      version: 2,
      channels: 2,
      sample_rate: SAMPLE_RATE,
      samples_per_pixel: SCALE,
      bits: 16,
      length: 400,
      data: new Array(1600).fill(1),
    });
    const clips = [makeClip('a', { audioBuffer: makeBuffer(2), waveformData: own })];
    const channels = (samplesPerPixel: number, generated?: WaveformData) =>
      derivePeaks(
        [makeTrack('t1', clips)],
        { ...OPTIONS, ...drawnAt(samplesPerPixel), getGeneratedWaveformData: () => generated },
        EMPTY_PEAKS_CACHE
      ).result[0][0].peaks.data.length;

    expect([channels(1024), channels(256), channels(256, stereo)]).toEqual([1, 1, 1]);
  });

  it('converts offsets when the waveformData sample rate differs from the view', () => {
    const own = makeWaveformData(400, 44100);
    const clip = makeClip('a', { waveformData: own, duration: 1 });
    const { result } = derivePeaks(
      [makeTrack('t1', [clip])],
      {
        ...drawnAt(1024, SAMPLE_RATE),
        tempo: TEMPO,
        mono: false,
        getGeneratedWaveformData: () => undefined,
      },
      EMPTY_PEAKS_CACHE
    );
    expect(result[0][0].peaks.length).toBe(46);
  });

  it('fits a loading clip to the same box as its loaded peaks (#1279)', () => {
    const preview = placeholderPeaks(
      {
        id: 'a',
        src: '/a.wav',
        offset: 0.25,
        duration: 1,
        waveformData: makeWaveformData(400, 44100),
      },
      'track',
      {
        ...drawnAt(1024),
        mono: false,
        regeneratePeaks: false,
      }
    );
    expect(preview?.peaks.length).toBe(46);
  });

  it('gives a MIDI clip empty peaks as wide as the clip', () => {
    const clip = midiClipAt(
      createMidiClip({
        duration: 0.2, // 9.4 px
        midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 0.25, velocity: 1 }],
      }),
      TEMPO
    );
    const { result } = derivePeaks(
      [makeTrack('t1', [clip])],
      { ...OPTIONS, getGeneratedWaveformData: () => undefined },
      EMPTY_PEAKS_CACHE
    );
    expect(result[0][0].peaks.length).toBe(10);
    expect(result[0][0].midiNotes).toBe(clip.midiNotes);
  });

  describe('where the notes of a MIDI clip are drawn', () => {
    const tempoOf = (bpm: number) =>
      songTempoOf({ musicalTime: { tempos: [{ beat: 0, bpm }], meters: [] } });
    // From beat 2, with the first beat of its notes hidden.
    const midi = (tempo: SongTempo) =>
      midiClipAt(
        {
          id: 'm',
          midiNotes: [{ midi: 60, name: 'C4', startBeat: 1, durationBeats: 1, velocity: 1 }],
          startBeat: 2,
          offsetBeats: 1,
          durationBeats: 2,
        },
        tempo
      );
    const none = () => undefined;
    const derived = (clip: TrackClip, options: Partial<DerivePeaksOptions>, cache?: PeaksCache) =>
      derivePeaks(
        [makeTrack('t1', [clip])],
        { ...OPTIONS, getGeneratedWaveformData: none, ...options },
        cache ?? EMPTY_PEAKS_CACHE
      );

    /** The provider's axis has the tempos of the song. */
    const evenTimeAt = (tempo: SongTempo) =>
      timeAxis.create({
        tempos: [{ beat: 0, bpm: tempo.bpmAt(0) }],
        sampleRate: SAMPLE_RATE,
        samplesPerPixel: 1024,
      });

    it("counts from the whole pixel the clip's box begins on, at the tempo there", () => {
      const [slow, fast] = [tempoOf(60), tempoOf(120)];
      const at = (tempo: SongTempo) => {
        const clip = midi(tempo);
        const { pixelAtBeat, startSample } = derived(clip, { tempo, axis: evenTimeAt(tempo) })
          .result[0][0];
        const left = Math.floor(startSample / 1024);
        const beat = clip.start * (tempo === slow ? 1 : 2);
        return { left, start: beat, notes: [0, 1, 2].map((n) => pixelAtBeat!(n) + left) };
      };
      // 46.875 px in a second at 1024 samples per pixel and 48000 Hz; the notes begin a beat
      // before the clip.
      for (const [tempo, beatPx] of [
        [slow, 46.875],
        [fast, 23.4375],
      ] as const) {
        const { start, notes } = at(tempo);
        const expected = [0, 1, 2].map((n) => (start - 1 + n) * beatPx);
        expect(notes).toEqual(expected.map((px) => expect.closeTo(px, 9)));
      }
    });

    it('is the same function, in the same record, until the clip, the tempo or the zoom changes', () => {
      const tempo = tempoOf(120);
      const clip = midi(tempo);
      const first = derived(clip, { tempo });
      const record = first.result[0][0];
      expect(derived(clip, { tempo }, first).result[0][0]).toBe(record);

      const changes: Array<[TrackClip, Partial<DerivePeaksOptions>]> = [
        [{ ...clip }, { tempo }],
        [clip, { tempo: tempoOf(120) }],
        [clip, { tempo, ...drawnAt(512) }],
        [clip, { tempo, ...drawnAt(1024, 44100) }],
      ];
      for (const [changed, options] of changes) {
        const next = derived(changed, options, first).result[0][0];
        expect(next.pixelAtBeat).toBeTypeOf('function');
        expect(next.pixelAtBeat).not.toBe(record.pixelAtBeat);
      }
    });

    it('an audio clip has none, and a tempo change leaves its record as it is', () => {
      const clip = makeClip('a', {});
      const first = derived(clip, { tempo: tempoOf(120) });
      expect(first.result[0][0].pixelAtBeat).toBeUndefined();
      expect(derived(clip, { tempo: tempoOf(60) }, first).result[0][0]).toBe(first.result[0][0]);
    });
  });

  it('forgets clips that are gone', () => {
    const generated = makeWaveformData(400);
    const getGeneratedWaveformData = () => generated;
    const a = makeClip('a', { audioBuffer: makeBuffer() });
    const first = derivePeaks(
      [makeTrack('t1', [a])],
      { ...OPTIONS, getGeneratedWaveformData },
      EMPTY_PEAKS_CACHE
    );
    const empty = derivePeaks([], { ...OPTIONS, getGeneratedWaveformData }, first);
    expect(empty.result).toEqual([]);

    const back = derivePeaks(
      [makeTrack('t1', [a])],
      { ...OPTIONS, getGeneratedWaveformData },
      empty
    );
    expect(back.result[0][0].peaks).not.toBe(first.result[0][0].peaks);
  });

  it('falls back to empty peaks and warns once when extraction throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = Object.assign(Object.create(makeWaveformData(400)), {
      slice: () => {
        throw new Error('corrupt');
      },
      channel: () => {
        throw new Error('corrupt');
      },
    }) as WaveformData;
    const tracks = [makeTrack('t1', [makeClip('a', { waveformData: broken })])];
    const options = { ...OPTIONS, getGeneratedWaveformData: () => undefined };

    const first = derivePeaks(tracks, options, EMPTY_PEAKS_CACHE);
    expect(first.result[0][0].peaks.length).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);

    const second = derivePeaks(tracks, options, first);
    expect(second.result).toBe(first.result);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // #913: a clip holds seconds; the record's samples are derived, the
  // timeline's at the view's rate and the source's at the buffer's.
  it("derives timeline samples at the view's rate and source samples at the buffer's", () => {
    const buffer = { ...makeBuffer(), sampleRate: 44100 };
    const clip = makeClip('a', { audioBuffer: buffer, start: 1, duration: 2, offset: 0.5 });
    const { result } = derivePeaks(
      [makeTrack('t1', [clip])],
      { ...OPTIONS, getGeneratedWaveformData: () => undefined },
      EMPTY_PEAKS_CACHE
    );
    const record = result[0][0];
    expect(record.startSample).toBe(48000);
    expect(record.durationSamples).toBe(96000);
    expect(record.sampleRate).toBe(44100);
    expect(record.offsetSamples).toBe(22050);
    expect(record.sourceSamples).toBe(88200);
  });

  it("cuts a clip's peaks up to its end in the source counted from its parts (#1064)", () => {
    const U = 282_240_000;
    // From a start 0.45 of a unit past 1 s, an offset 0.3 of a unit past
    // 0.5 s (sample 24,000) and a duration 0.1 of a unit past 95,211,899
    // units: counted from the parts the end in the source is 236,331,900
    // units, half a sample past sample 40,192 (5,880 units a sample), so
    // sample 40,193. The unit of offset + duration, and the parts from a
    // start of 0, give 40,192: a multiple of the 256 samples a bin covers,
    // so the slice of the clip's own peaks is one bin shorter.
    const clip = makeClip('a', {
      waveformData: makeWaveformData(400) as unknown as AudioClip['waveformData'],
      start: 1 + 0.45 / U,
      offset: 0.5 + 0.3 / U,
      duration: (95_211_899 + 0.1) / U,
    });
    const { result } = derivePeaks(
      [makeTrack('t1', [clip])],
      { ...OPTIONS, ...drawnAt(SCALE), getGeneratedWaveformData: () => undefined },
      EMPTY_PEAKS_CACHE
    );
    expect(result[0][0].offsetSamples).toBe(24_000);
    expect(result[0][0].sourceSamples).toBe(16_193);
    // Bins 93 (sample 23,808) to 157 (up to sample 40,448).
    expect(result[0][0].peaks.length).toBe(65);
  });

  it('fits mixed-rate peaks to both ends of the box, also after a move (#1279)', () => {
    // 400 bins of 256 samples at 44100: the worker's data for a 44100 buffer.
    const buffer = { ...makeBuffer(), sampleRate: 44100 };
    const generated = makeWaveformData(400, 44100);
    const clip = makeClip('a', { audioBuffer: buffer, start: 0, duration: 1, offset: 0.25 });
    const options = { ...OPTIONS, getGeneratedWaveformData: () => generated };
    const first = derivePeaks([makeTrack('t1', [clip])], options, EMPTY_PEAKS_CACHE);
    const moved = derivePeaks([makeTrack('t1', [{ ...clip, start: 1 }])], options, first);
    // The same second of audio fills pixels [0, 46) and then [46, 93).
    expect(first.result[0][0].peaks.length).toBe(46);
    expect(moved.result[0][0].peaks.length).toBe(47);
  });

  it.each([300.5, 5.3, 2, 1.7])(
    'at %d samples per pixel no clip is drawn wider than its box',
    (samplesPerPixel) => {
      const audioBuffer = { ...makeBuffer(), length: 102400 };
      const generated = makeWaveformData(800, SAMPLE_RATE, 128);
      Object.assign(audioBuffer, { getChannelData: () => new Float32Array(102400) });
      const clips = Array.from({ length: 40 }, (_, i) =>
        makeClip(`c${i}`, {
          audioBuffer,
          start: i + i / 997,
          offset: i / 1009,
          duration: 0.7 + i / 9973,
        })
      );
      const { result } = derivePeaks(
        [makeTrack('t1', clips)],
        { ...OPTIONS, ...drawnAt(samplesPerPixel), getGeneratedWaveformData: () => generated },
        EMPTY_PEAKS_CACHE
      );
      for (const { startSample, durationSamples, peaks } of result[0]) {
        const box = clipPixelWidth(startSample, durationSamples, samplesPerPixel);
        expect([box, box - 1]).toContain(peaks.length);
      }
    }
  );

  it('clips that touch in seconds have boxes that touch, at 44100 and at 48000', () => {
    const a = makeClip('a', { start: 0.1000113, duration: 0.3333333 });
    const b = makeClip('b', { start: 0.1000113 + 0.3333333, duration: 0.7777777 });
    const c = makeClip('c', { start: 0.1000113 + 0.3333333 + 0.7777777, duration: 0.25 });
    for (const sampleRate of [44100, 48000]) {
      const { result } = derivePeaks(
        [makeTrack('t1', [a, b, c])],
        { ...OPTIONS, ...drawnAt(1024, sampleRate), getGeneratedWaveformData: () => undefined },
        EMPTY_PEAKS_CACHE
      );
      const [ra, rb, rc] = result[0];
      expect(ra.startSample + ra.durationSamples).toBe(rb.startSample);
      expect(rb.startSample + rb.durationSamples).toBe(rc.startSample);
    }
  });
});
