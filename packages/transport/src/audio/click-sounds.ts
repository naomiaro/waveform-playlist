import { isPositiveFinite, shownValue } from '@waveform-playlist/core';

export interface ClickSoundOptions {
  /** Frequency for accent click (beat 1), a finite number above 0. Default: 1000 Hz */
  accentFrequency?: number;
  /** Frequency for normal click (other beats), a finite number above 0. Default: 800 Hz */
  normalFrequency?: number;
}

export const DEFAULT_ACCENT_FREQUENCY = 1000;
export const DEFAULT_NORMAL_FREQUENCY = 800;
const ACCENT_DURATION = 0.04; // 40ms
const NORMAL_DURATION = 0.03; // 30ms

function synthesizeClick(
  audioContext: AudioContext,
  frequency: number,
  duration: number
): AudioBuffer {
  const sampleRate = audioContext.sampleRate;
  const length = Math.ceil(sampleRate * duration);
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const envelope = Math.exp(-t * 50);
    data[i] = Math.sin(2 * Math.PI * frequency * t) * envelope;
  }

  return buffer;
}

/**
 * The frequency a click is made at: the given one when it can be played (a
 * finite number of Hz above 0), else the default with a warning naming what
 * was given. `null` and `undefined` are not given: the default, no warning.
 */
export function clickFrequency(
  given: number | null | undefined,
  fallback: number,
  subject: string
): number {
  if (given == null) return fallback;
  if (isPositiveFinite(given)) return given;
  console.warn(
    '[waveform-playlist] ' +
      subject +
      ' must be a finite number above 0 (Hz), got ' +
      shownValue(given) +
      ' — ' +
      fallback +
      ' Hz is used'
  );
  return fallback;
}

/**
 * The default metronome clicks: a sine with a fast decay, at the accent and
 * the normal frequency. A frequency that cannot be played (not a finite
 * number above 0) makes the default click, with a warning.
 */
export function createDefaultClickSounds(
  audioContext: AudioContext,
  options?: ClickSoundOptions
): { accent: AudioBuffer; normal: AudioBuffer } {
  const accentFreq = clickFrequency(
    options?.accentFrequency,
    DEFAULT_ACCENT_FREQUENCY,
    'createDefaultClickSounds: accentFrequency'
  );
  const normalFreq = clickFrequency(
    options?.normalFrequency,
    DEFAULT_NORMAL_FREQUENCY,
    'createDefaultClickSounds: normalFrequency'
  );

  return {
    accent: synthesizeClick(audioContext, accentFreq, ACCENT_DURATION),
    normal: synthesizeClick(audioContext, normalFreq, NORMAL_DURATION),
  };
}
