import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import {
  EXPORT_CUT_FADE_SECONDS,
  EXPORT_QUIET_LEVEL,
  MAX_EXPORT_TAIL_SECONDS,
  cutExport,
  exportEndFrame,
  exportFramesPast,
  exportRenderFrames,
} from '../exportLength';

class FakeAudioBuffer {
  readonly length: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  private readonly channels: Float32Array[];
  constructor(options: { length: number; sampleRate: number; numberOfChannels: number }) {
    this.length = options.length;
    this.sampleRate = options.sampleRate;
    this.numberOfChannels = options.numberOfChannels;
    this.channels = Array.from(
      { length: options.numberOfChannels },
      () => new Float32Array(options.length)
    );
  }
  getChannelData(channel: number) {
    return this.channels[channel];
  }
  copyToChannel(source: Float32Array, channel: number) {
    this.channels[channel].set(source);
  }
}

// 1000 Hz: a frame is a millisecond, and the cut fade is 10 frames.
const RATE = 1000;
const CONTENT = 500;
const LONGEST = CONTENT + MAX_EXPORT_TAIL_SECONDS * RATE;
const FADE = EXPORT_CUT_FADE_SECONDS * RATE;

/** A rendered export whose sample at a frame is `sample(frame, channel)`. */
function rendered(sample: (frame: number, channel: number) => number, length?: number) {
  const buffer = new FakeAudioBuffer({
    length: length ?? exportRenderFrames(CONTENT, RATE),
    sampleRate: RATE,
    numberOfChannels: 2,
  });
  for (const channel of [0, 1]) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = sample(i, channel);
  }
  return buffer as unknown as AudioBuffer;
}

beforeAll(() => vi.stubGlobal('AudioBuffer', FakeAudioBuffer));
afterAll(() => vi.unstubAllGlobals());

describe('exportEndFrame (#1305)', () => {
  it('is the end of the content when nothing sounds after it', () => {
    expect(
      exportEndFrame(
        rendered((i) => (i < CONTENT ? 0.5 : 0)),
        CONTENT
      )
    ).toBe(CONTENT);
    // Silence at the end of the content is kept.
    expect(
      exportEndFrame(
        rendered((i) => (i < 100 ? 0.5 : 0)),
        CONTENT
      )
    ).toBe(CONTENT);
  });

  it('is after the last sample above the quiet level, on whichever channel', () => {
    const tail = rendered((i, channel) => {
      if (i < 900) return EXPORT_QUIET_LEVEL * 2;
      if (i < 1200 && channel === 1) return -EXPORT_QUIET_LEVEL * 2;
      return i < 3000 ? EXPORT_QUIET_LEVEL : 0;
    });
    expect(exportEndFrame(tail, CONTENT)).toBe(1200);
  });

  it('a silence between two echoes does not end the tail', () => {
    const echoes = rendered((i) => (i < 100 || (i >= 40_000 && i < 40_100) ? 0.1 : 0));
    expect(exportEndFrame(echoes, CONTENT)).toBe(40_100);
  });

  it('is the longest tail for an effect that never gets quiet', () => {
    expect(
      exportEndFrame(
        rendered((i) => Math.sin(i)),
        CONTENT
      )
    ).toBe(LONGEST);
  });

  it('a constant offset is not a tail', () => {
    const offset = rendered((i) => (i < 700 ? 0.5 : 0.25));
    expect(exportEndFrame(offset, CONTENT)).toBe(700);
  });
});

describe('cutExport (#1305)', () => {
  it('returns the same buffer when there is nothing to cut', () => {
    const buffer = rendered(() => 0.5, CONTENT);
    expect(cutExport(buffer, CONTENT)).toBe(buffer);
  });

  it('keeps every sample before an end that is quiet, on each channel', () => {
    const buffer = rendered((i, channel) => (i < CONTENT ? (channel + 1) / 4 : 0));
    const cut = cutExport(buffer, CONTENT);
    expect([cut.length, cut.sampleRate, cut.numberOfChannels]).toEqual([CONTENT, RATE, 2]);
    for (const channel of [0, 1]) {
      expect(cut.getChannelData(channel).every((s) => s === (channel + 1) / 4)).toBe(true);
    }
  });

  it('fades out the last frames, to 0, when the output still sounds past the end', () => {
    // Quiet on the first frame past the end, and sounding within the fade.
    const buffer = rendered((i) => (i === 800 ? 0 : 0.5), exportFramesPast(800, RATE));
    const data = cutExport(buffer, 800).getChannelData(1);
    expect(data[800 - FADE - 1]).toBe(0.5);
    expect(data[800 - FADE / 2 - 1]).toBeCloseTo(0.25, 6);
    expect(data[799]).toBe(0);
    // The render itself is not written to.
    expect(buffer.getChannelData(1)[799]).toBe(0.5);
  });
});
