import { describe, it, expect } from 'vitest';
import { computePaddedFftRange } from '../src/computation/fftSampleRange';

// MAX_CANVAS_WIDTH === 1000. Expected values are hand-derived from the formula:
//   startPx = min(chunkIndex * 1000)
//   endPx   = max(chunkIndex * 1000 + widthPx)
//   startSample = offset + floor(startPx * spp)
//   endSample   = min(offset + duration, offset + ceil(endPx * spp))
//   paddedStart = max(offset, startSample - fftSize)
//   paddedEnd   = min(offset + duration, endSample + fftSize)

describe('computePaddedFftRange over segments', () => {
  // 10 s over the first 1000 px, then 10 s over 3000.
  const segments = [
    { start: 0, end: 10, pixelStart: 0, pixelEnd: 1000 },
    { start: 10, end: 20, pixelStart: 1000, pixelEnd: 4000 },
  ];
  const clip = {
    fftSize: 100,
    offsetSamples: 5000,
    durationSamples: 20_000,
    samplesPerPixel: 7, // not read
    segments,
  };

  it('covers the seconds its chunks show, at the rate of the audio', () => {
    const chunks = [
      { chunkIndex: 1, widthPx: 1000 },
      { chunkIndex: 2, widthPx: 500 },
    ];
    // 10 s to 15 s, at 1000 samples a second.
    const range = { paddedStart: 14_900, paddedEnd: 20_100 };
    const rates = [
      { bufferSampleRate: 1000, contextSampleRate: 48000 },
      { bufferSampleRate: 1000 },
      { contextSampleRate: 1000 },
    ];
    for (const rate of rates) {
      expect(computePaddedFftRange({ ...clip, chunks, ...rate })).toEqual(range);
    }
  });

  it('stays inside the part the clip plays', () => {
    const chunks = [0, 1, 2, 3].map((chunkIndex) => ({ chunkIndex, widthPx: 1000 }));
    const rate = { bufferSampleRate: 1000 };
    expect(computePaddedFftRange({ ...clip, chunks, ...rate })).toEqual({
      paddedStart: 5000,
      paddedEnd: 25_000,
    });
  });

  it('refuses segments with no rate to count their seconds at', () => {
    const chunks = [{ chunkIndex: 0, widthPx: 1000 }];
    expect(() => computePaddedFftRange({ ...clip, chunks })).toThrow(/bufferSampleRate/);
  });
});

describe('computePaddedFftRange', () => {
  it('single full chunk from clip start, padded both sides', () => {
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 0, widthPx: 1000 }],
        fftSize: 1024,
        offsetSamples: 0,
        durationSamples: 10_000_000,
        samplesPerPixel: 256,
      })
    ).toEqual({ paddedStart: 0, paddedEnd: 257024 });
  });

  it('middle chunk with a clip offset shifts the whole range', () => {
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 2, widthPx: 1000 }],
        fftSize: 1000,
        offsetSamples: 100_000,
        durationSamples: 10_000_000,
        samplesPerPixel: 100,
      })
    ).toEqual({ paddedStart: 299_000, paddedEnd: 401_000 });
  });

  it('multi contiguous chunks with a narrower last chunk use the widest right edge', () => {
    expect(
      computePaddedFftRange({
        chunks: [
          { chunkIndex: 0, widthPx: 1000 },
          { chunkIndex: 1, widthPx: 1000 },
          { chunkIndex: 2, widthPx: 500 },
        ],
        fftSize: 512,
        offsetSamples: 0,
        durationSamples: 10_000_000,
        samplesPerPixel: 200,
      })
    ).toEqual({ paddedStart: 0, paddedEnd: 500_512 });
  });

  it('clamps the end to the clip (offset + duration), including the trailing pad', () => {
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 0, widthPx: 1000 }],
        fftSize: 1000,
        offsetSamples: 0,
        durationSamples: 100_000,
        samplesPerPixel: 256,
      })
    ).toEqual({ paddedStart: 0, paddedEnd: 100_000 });
  });

  it('clamps the padded start to the clip offset', () => {
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 0, widthPx: 1000 }],
        fftSize: 5000,
        offsetSamples: 1000,
        durationSamples: 10_000_000,
        samplesPerPixel: 100,
      })
    ).toEqual({ paddedStart: 1000, paddedEnd: 106_000 });
  });

  it('rounds the end up (ceil) for a fractional samples-per-pixel', () => {
    // endPx = 1999, 1999 * 0.5 = 999.5 → ceil 1000; startPx = 1000, *0.5 = 500 (exact)
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 1, widthPx: 999 }],
        fftSize: 0,
        offsetSamples: 0,
        durationSamples: 10_000_000,
        samplesPerPixel: 0.5,
      })
    ).toEqual({ paddedStart: 500, paddedEnd: 1000 });
  });

  it('scales pixel-derived samples when the buffer rate differs from the context rate', () => {
    // effective samplesPerPixel in buffer space = 480 * 44100/48000 = 441
    // startPx = 1000, endPx = 2000
    // startSample = floor(1000 * 441) = 441000; endSample = ceil(2000 * 441) = 882000
    // paddedStart = max(0, 441000 - 1024) = 439976; paddedEnd = min(10000000, 882000 + 1024) = 883024
    // and note: today's unconverted math returns { paddedStart: 478976, paddedEnd: 961024 } instead
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 1, widthPx: 1000 }],
        fftSize: 1024,
        offsetSamples: 0,
        durationSamples: 10_000_000,
        samplesPerPixel: 480,
        bufferSampleRate: 44100,
        contextSampleRate: 48000,
      })
    ).toEqual({ paddedStart: 439976, paddedEnd: 883024 });
  });

  it('does not scale when the buffer and context rates are equal', () => {
    // effective samplesPerPixel = 480 * 48000/48000 = 480, so the range is the
    // unconverted one:
    // startPx = 1000, endPx = 2000
    // startSample = floor(1000 * 480) = 480000; endSample = ceil(2000 * 480) = 960000
    // paddedStart = max(0, 480000 - 1024) = 478976; paddedEnd = min(10000000, 960000 + 1024) = 961024
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 1, widthPx: 1000 }],
        fftSize: 1024,
        offsetSamples: 0,
        durationSamples: 10_000_000,
        samplesPerPixel: 480,
        bufferSampleRate: 48000,
        contextSampleRate: 48000,
      })
    ).toEqual({ paddedStart: 478976, paddedEnd: 961024 });
  });

  it('does not scale when only the buffer rate is given', () => {
    // contextSampleRate missing → effective samplesPerPixel = 480, the
    // unconverted range:
    // startPx = 1000, endPx = 2000
    // startSample = floor(1000 * 480) = 480000; endSample = ceil(2000 * 480) = 960000
    // paddedStart = max(0, 480000 - 1024) = 478976; paddedEnd = min(10000000, 960000 + 1024) = 961024
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 1, widthPx: 1000 }],
        fftSize: 1024,
        offsetSamples: 0,
        durationSamples: 10_000_000,
        samplesPerPixel: 480,
        bufferSampleRate: 44100,
      })
    ).toEqual({ paddedStart: 478976, paddedEnd: 961024 });
  });

  it('does not scale when only the context rate is given', () => {
    // bufferSampleRate missing → effective samplesPerPixel = 480, the
    // unconverted range:
    // startPx = 1000, endPx = 2000
    // startSample = floor(1000 * 480) = 480000; endSample = ceil(2000 * 480) = 960000
    // paddedStart = max(0, 480000 - 1024) = 478976; paddedEnd = min(10000000, 960000 + 1024) = 961024
    expect(
      computePaddedFftRange({
        chunks: [{ chunkIndex: 1, widthPx: 1000 }],
        fftSize: 1024,
        offsetSamples: 0,
        durationSamples: 10_000_000,
        samplesPerPixel: 480,
        contextSampleRate: 48000,
      })
    ).toEqual({ paddedStart: 478976, paddedEnd: 961024 });
  });
});
