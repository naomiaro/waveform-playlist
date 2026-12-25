import { describe, it, expect } from 'vitest';
import type { WaveformDataObject } from '@waveform-playlist/core';
import {
  audioOf,
  ownPeaksOf,
  peaksSourceOf,
  sourceRateOf,
  usableWaveformData,
} from '../workers/peaksSource';

const audio = (sampleRate = 48000) => ({ sampleRate, length: 96000 }) as unknown as AudioBuffer;
const data = (sample_rate = 44100) => ({ sample_rate, scale: 256, duration: 2, channels: 1 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sourceOf = (clip: { audioBuffer?: AudioBuffer; waveformData?: any }) => peaksSourceOf(clip)!;

describe('peaksSourceOf', () => {
  it('is the same object for the same peaks and audio, and another when one changes', () => {
    const waveformData = data();
    const audioBuffer = audio();
    const alone = sourceOf({ waveformData });
    const both = sourceOf({ waveformData, audioBuffer });
    expect(sourceOf({ waveformData })).toBe(alone);
    expect(sourceOf({ waveformData, audioBuffer })).toBe(both);
    expect(both).not.toBe(alone);
    expect(sourceOf({ waveformData, audioBuffer: audio() })).not.toBe(both);
    expect(sourceOf({ waveformData: data(), audioBuffer })).not.toBe(both);
    expect(ownPeaksOf(both)).toBe(waveformData);
    expect(audioOf(both)).toBe(audioBuffer);
  });

  it('is the buffer itself for audio alone, and undefined for neither', () => {
    const audioBuffer = audio();
    expect(sourceOf({ audioBuffer })).toBe(audioBuffer);
    expect(peaksSourceOf({})).toBeUndefined();
  });

  it("counts at the audio's rate, else at the peaks'", () => {
    const waveformData = data();
    expect(sourceRateOf(sourceOf({ waveformData }))).toBe(44100);
    expect(sourceRateOf(sourceOf({ waveformData, audioBuffer: audio(96000) }))).toBe(96000);
    expect(sourceRateOf(sourceOf({ audioBuffer: audio(96000) }))).toBe(96000);
  });
});

describe('usableWaveformData', () => {
  it('is none when its rate or its scale is no finite number above 0', () => {
    const read = (change: object) =>
      usableWaveformData({
        waveformData: { ...data(), ...change } as unknown as WaveformDataObject,
      });
    expect(read({})).toBeDefined();
    for (const bad of [0, -1, NaN, Infinity, undefined]) {
      expect(read({ scale: bad })).toBeUndefined();
      expect(read({ sample_rate: bad })).toBeUndefined();
    }
  });
});
