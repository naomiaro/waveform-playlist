import { describe, expect, it } from 'vitest';
import { GENERATED_PEAKS_SCALE, audioBars, audioSamples, cutAudioPeaks } from '../audioPeaks';

const RATE = 48000;

function noise(length: number, seed: number): Float32Array {
  let state = seed;
  return Float32Array.from({ length }, (_, i) => {
    state = (state * 16807) % 2147483647;
    return 0.7 * Math.sin(i / 90) + 0.4 * (state / 1073741823 - 1);
  });
}

function audioOf(channels: Float32Array[], sampleRate = RATE): AudioBuffer {
  return {
    length: channels[0].length,
    sampleRate,
    numberOfChannels: channels.length,
    getChannelData: (c: number) => channels[c],
  } as unknown as AudioBuffer;
}

/** What the peaks worker stores of a sample. */
const stored = (v: number) => Math.max(-32768, Math.min(32767, Math.floor(v * 32767)));

function generatedOf(channels: Float32Array[], scale = GENERATED_PEAKS_SCALE, bits = 16) {
  const length = Math.ceil(channels[0].length / scale);
  const extreme = (c: number, peak: number, pick: (...values: number[]) => number) =>
    pick(...Array.from(channels[c].subarray(peak * scale, (peak + 1) * scale), stored));
  return {
    scale,
    bits,
    length,
    channel: (c: number) => ({
      min_sample: (peak: number) => extreme(c, peak, Math.min),
      max_sample: (peak: number) => extreme(c, peak, Math.max),
    }),
  };
}

/** Straight from the samples each pixel touches. */
function barsFrom(samples: Float32Array, start: number, zoom: number, count: number): number[] {
  return Array.from({ length: count }, (_, x) => {
    const from = Math.floor(start + x * zoom + 1e-6);
    const to = Math.ceil(start + (x + 1) * zoom - 1e-6);
    const under = Array.from(samples.subarray(from, to), stored);
    return [Math.min(...under), Math.max(...under)];
  }).flat();
}

const LENGTH = 10007;
const channels = [noise(LENGTH, 1), noise(LENGTH, 2)];
const audio = audioOf(channels);
const generated = generatedOf(channels);

describe('cutAudioPeaks', () => {
  const view = { viewRate: RATE, mono: false };

  it.each([3, 5, 7, 37, 100, 128, 129, 300, 1000, 1024, 20000])(
    'draws the lowest and highest sample under each pixel at %d per pixel',
    (samplesPerPixel) => {
      const cut = cutAudioPeaks(audio, generated, { ...view, samplesPerPixel });
      expect(cut.length).toBe(Math.ceil(LENGTH / samplesPerPixel));
      cut.data.forEach((peaks, c) =>
        expect([...peaks]).toEqual(barsFrom(channels[c], 0, samplesPerPixel, cut.length))
      );
      expect(cut.lineSamplesPerPixel).toBeUndefined();
    }
  );

  it.each([5, 300, 1024])('gives both pieces of a split the bars of the whole at %d', (zoom) => {
    const cut = (offsetSamples: number, durationSamples: number) =>
      cutAudioPeaks(audio, generated, {
        ...view,
        samplesPerPixel: zoom,
        offsetSamples,
        durationSamples,
      });
    const whole = [...cut(0, LENGTH).data[0]];
    const left = cut(0, 4321);
    const right = cut(4321, LENGTH - 4321);
    expect([...left.data[0]]).toEqual(whole.slice(0, left.length * 2));
    expect([...right.data[0]]).toEqual(whole.slice(Math.floor(4321 / zoom) * 2));
  });

  it.each([22.556, 773.196, 1000 / 3])(
    'starts at the clip and fills its box at %d samples per pixel',
    (samplesPerPixel) => {
      const width = Math.round(8000 / samplesPerPixel);
      const cut = cutAudioPeaks(audio, generated, {
        ...view,
        samplesPerPixel,
        offsetSamples: 1000,
        durationSamples: 8000,
        width,
      });
      expect(cut.length).toBe(width);
      expect([...cut.data[0]]).toEqual(barsFrom(channels[0], 1000, samplesPerPixel, width));
    }
  );

  it('counts the zoom in the samples of audio at another rate than the view', () => {
    const cut = cutAudioPeaks(audioOf(channels, 32000), generated, {
      ...view,
      samplesPerPixel: 300,
      width: 40,
    });
    expect([...cut.data[0]]).toEqual(barsFrom(channels[0], 0, 200, 40));
  });

  it('takes in a sample beside the whole peaks under a pixel', () => {
    // Pixel 1 is samples 200 to 600: whole peaks from 256 to 512, and the edges.
    for (const at of [200, 255, 256, 511, 512, 599]) {
      const samples = new Float32Array(1000);
      samples[at] = 0.5;
      const cut = cutAudioPeaks(audioOf([samples]), generatedOf([samples]), {
        ...view,
        samplesPerPixel: 400,
        offsetSamples: 200,
        durationSamples: 400,
      });
      // At a whole zoom the pixels count from the start of the audio.
      expect(Math.max(...cut.data[0])).toBe(stored(0.5));
      const own = audioBars(audioOf([samples]), generatedOf([samples]), {
        length: 1,
        sampleAt: (x) => 200 + x * 400,
        mono: true,
      });
      expect([at, ...own.data[0]]).toEqual([at, 0, stored(0.5)]);
    }
  });

  it('has no pixel more for a part whose length is a whole number of them', () => {
    for (let offsetSamples = 1; offsetSamples < 200; offsetSamples++) {
      const part = { samplesPerPixel: 22.5, offsetSamples, durationSamples: 45 };
      expect(cutAudioPeaks(audio, generated, { ...view, ...part }).length).toBe(2);
    }
  });

  it('stops where the audio does, and draws nothing of a part after it', () => {
    const at = (offsetSamples: number) =>
      cutAudioPeaks(audio, generated, {
        ...view,
        samplesPerPixel: 100,
        offsetSamples,
        durationSamples: 5000,
      });
    expect(at(9000).length).toBe(11);
    expect(at(20000)).toMatchObject({ length: 0, data: [new Int16Array(0), new Int16Array(0)] });
  });

  it('mixes the channels of a mono view, and keeps the bits of the peaks', () => {
    const [left, right] = cutAudioPeaks(audio, generated, { ...view, samplesPerPixel: 300 }).data;
    const mono = cutAudioPeaks(audio, generated, { ...view, samplesPerPixel: 300, mono: true });
    expect(mono.data).toHaveLength(1);
    expect(mono.data[0][7]).toBe(Math.trunc((left[7] + right[7]) / 2));
    const small = cutAudioPeaks(
      audioOf([Float32Array.of(-2, 0.5, 2)]),
      generatedOf(channels, 128, 8),
      {
        ...view,
        samplesPerPixel: 2,
      }
    );
    expect(small.data).toEqual([Int8Array.of(-128, -128, 63, 63, 127, 127)]);
  });

  it('mono: channels that cancel each other are bars, and a flat line (maintainer)', () => {
    const wave = Float32Array.from({ length: 512 }, (_, i) => (i % 2 ? 0.5 : -0.5));
    const pair = [wave, wave.map((v) => -v)];
    const cut = (samplesPerPixel: number) =>
      cutAudioPeaks(audioOf(pair), generatedOf(pair), { ...view, samplesPerPixel, mono: true });
    const [bars] = cut(64).data;
    expect([bars[0], bars[1]]).toEqual([stored(-0.5), stored(0.5)]);
    expect(cut(1).data[0].every((value) => Math.abs(value) <= 1)).toBe(true);
  });

  it('keeps the samples at the closest zooms, with the one after the part', () => {
    const cut = cutAudioPeaks(audio, generated, {
      ...view,
      samplesPerPixel: 1.5,
      offsetSamples: 10,
      durationSamples: 100,
    });
    expect(cut).toMatchObject({ length: 67, lineSamplesPerPixel: 1.5 });
    const expected = Array.from(channels[0].subarray(10, 111), stored).flatMap((v) => [v, v]);
    expect([...cut.data[0]]).toEqual(expected);

    // It is no wider than the clip's box.
    const box = { ...view, samplesPerPixel: 1.5, durationSamples: 100 };
    expect(cutAudioPeaks(audio, generated, { ...box, width: 66 }).length).toBe(66);
    const boxed = { samplesPerPixel: 1.5, viewRate: 44100, durationSamples: 100, mono: true };
    expect(cutAudioPeaks(audio, generated, { ...boxed, width: 61 }).length).toBe(61);
    expect(cutAudioPeaks(audio, generated, { ...boxed, width: 62 }).length).toBe(62);
  });
});

describe('audioBars', () => {
  it('takes pixels of different widths, and leaves one with no audio silent', () => {
    const edges = [0, 150, 1000, 1003, 9000, 12000, 13000];
    const cut = audioBars(audio, generated, { length: 6, sampleAt: (x) => edges[x], mono: false });
    const bars = [0, 1, 2, 3].flatMap((x) =>
      barsFrom(channels[0], edges[x], edges[x + 1] - edges[x], 1)
    );
    const end = barsFrom(channels[0], 9000, LENGTH - 9000, 1);
    expect([...cut.data[0]]).toEqual([...bars, ...end, 0, 0]);
  });
});

describe('audioSamples', () => {
  it('takes a pixel that starts a hair off a sample to start at it', () => {
    const bars = (off: number) => {
      const sampleAt = (x: number) => 40 + x * 4 + off;
      return audioBars(audio, generated, { length: 50, sampleAt, mono: true }).data;
    };
    expect(bars(1e-9)).toEqual(bars(0));
    expect(bars(-1e-9)).toEqual(bars(0));
  });

  it('ends with the audio', () => {
    const { length, data } = audioSamples(audio, generated, { offsetSamples: 10000, mono: false });
    expect([length, data[0].length]).toEqual([7, 14]);
  });
});
