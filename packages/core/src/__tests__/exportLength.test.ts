import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import {
  EXPORT_CUT_FADE_SECONDS,
  EXPORT_QUIET_LEVEL,
  MAX_EXPORT_TAIL_SECONDS,
  cutExport,
  exportDuration,
  exportEndFrame,
  exportFramesPast,
  exportRenderFrames,
  exportTracksWithTail,
} from '../exportLength';
import { shownValue } from '../shownValue';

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

  it('a hum at the quiet level is quiet, whatever sample it ends on', () => {
    for (const phase of [0, 1]) {
      const hum = rendered((i) =>
        i < CONTENT ? 0.5 : (i + phase) % 2 ? EXPORT_QUIET_LEVEL : -EXPORT_QUIET_LEVEL
      );
      expect(exportEndFrame(hum, CONTENT)).toBe(CONTENT);
    }
  });

  it('is never past what was rendered', () => {
    expect(
      exportEndFrame(
        rendered(() => 0, 200),
        CONTENT
      )
    ).toBe(200);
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

  it('an end where only a constant offset is left is not faded', () => {
    // Up and down in the content, then the offset a waveshaper leaves.
    const offset = EXPORT_QUIET_LEVEL * 1.5;
    const buffer = rendered((i) => (i < CONTENT ? (i % 2 ? 0.5 : -0.5) : offset));
    const end = exportEndFrame(buffer, CONTENT);
    expect(end).toBe(CONTENT);
    const data = cutExport(buffer, end).getChannelData(0);
    expect(Array.from(data.slice(-4))).toEqual([-0.5, 0.5, -0.5, 0.5]);
  });

  it('fades out the last frames, to 0, when the output still sounds past the end', () => {
    // Quiet on the first frame past the end, and sounding within the fade.
    const buffer = rendered(
      (i) => (i === 800 ? 0 : i % 2 ? 0.5 : -0.5),
      exportFramesPast(800, RATE)
    );
    const data = cutExport(buffer, 800).getChannelData(1);
    expect(data[800 - FADE - 1]).toBe(0.5);
    expect(data[800 - FADE / 2 - 1]).toBeCloseTo(-0.25, 6);
    expect(data[799]).toBe(0);
    // The render itself is not written to.
    expect(buffer.getChannelData(1)[799]).toBe(0.5);
  });
});

describe('cutExport, the fade (#1305)', () => {
  it('sound below 0 past the end counts too', () => {
    const buffer = rendered((i) => (i < 800 ? 0.5 : i === 805 ? -0.5 : 0), 810);
    expect(cutExport(buffer, 800).getChannelData(0)[799]).toBe(0);
  });

  it('an end nearer than the fade is long is faded from the start', () => {
    const buffer = rendered((i) => (i % 2 ? 0.5 : -0.5), 14);
    const data = cutExport(buffer, 4).getChannelData(0);
    expect(Array.from(data)).toEqual([-0.375, 0.25, -0.125, 0]);
  });
});

describe('exportTracksWithTail (#1305)', () => {
  const track = (plays: boolean, hasEffect: boolean) => ({ plays, hasEffect });

  it('is the tracks that play through an effect, their own or the master', () => {
    const tracks = [track(true, true), track(true, false), track(false, true), track(false, false)];
    expect(exportTracksWithTail(tracks, false)).toEqual([tracks[0]]);
    expect(exportTracksWithTail(tracks, true)).toEqual([tracks[0], tracks[1]]);
  });
});

describe('exportDuration (#1305)', () => {
  it('is the given seconds, and none for undefined and null', () => {
    expect(exportDuration(0.25)).toBe(0.25);
    expect(exportDuration(undefined)).toBeUndefined();
    expect(exportDuration(null)).toBeUndefined();
  });

  it.each([0, -1, NaN, Infinity, '5', {}])('refuses %s', (given) => {
    expect(() => exportDuration(given)).toThrow(TypeError);
    expect(() => exportDuration(given)).toThrow(
      'duration must be a finite number of seconds above 0, got ' + shownValue(given)
    );
  });
});
