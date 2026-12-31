import { describe, expect, it } from 'vitest';
import { createClipFromSeconds, type MidiClip } from '../types';
import {
  assumedSampleRate,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_ZOOM_LEVELS,
} from '../viewDefaults';

describe('the view defaults both editors start with', () => {
  it('zoom 1024 samples per pixel, among the levels 256 to 8192, at 48000 Hz', () => {
    expect(DEFAULT_SAMPLES_PER_PIXEL).toBe(1024);
    expect(DEFAULT_ZOOM_LEVELS).toEqual([256, 512, 1024, 2048, 4096, 8192]);
    expect(DEFAULT_ZOOM_LEVELS).toContain(DEFAULT_SAMPLES_PER_PIXEL);
    expect(DEFAULT_SAMPLE_RATE).toBe(48000);
  });

  it('the levels cannot be changed by a reader', () => {
    expect(Object.isFrozen(DEFAULT_ZOOM_LEVELS)).toBe(true);
  });
});

describe('assumedSampleRate', () => {
  const audio = (sampleRate: number) =>
    createClipFromSeconds({
      audioBuffer: { sampleRate, duration: 1, length: sampleRate } as AudioBuffer,
      start: 0,
    });
  const loading = { id: 'l', src: '/a.wav', start: 0, offset: 0, gain: 1 };
  const midi = {
    id: 'm',
    midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 }],
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 1,
  } satisfies MidiClip;

  it('is the rate of the first clip that holds audio, on any track', () => {
    expect(assumedSampleRate([{ clips: [audio(44100), audio(96000)] }])).toBe(44100);
    expect(
      assumedSampleRate([
        { clips: [] },
        { clips: [loading, midi, audio(96000)] },
        { clips: [audio(44100)] },
      ])
    ).toBe(96000);
  });

  it('is the default without any audio', () => {
    expect(assumedSampleRate([])).toBe(DEFAULT_SAMPLE_RATE);
    expect(assumedSampleRate([{ clips: [loading, midi] }])).toBe(DEFAULT_SAMPLE_RATE);
  });
});
