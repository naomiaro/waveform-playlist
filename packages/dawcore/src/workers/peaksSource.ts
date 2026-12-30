/**
 * What a clip's waveform is drawn from. One value stands for both of its
 * sources, so every place that keeps, cuts or compares peaks holds one thing:
 * the clip's audio, or its own pre-computed peaks (`clip.waveformData`)
 * together with the audio it may have too (#1262). Which of the two is drawn
 * at a zoom is `PeakPipeline`'s, as `derivePeaks` has it in the React editor.
 */
import type WaveformData from 'waveform-data';
import { isPositiveFinite, waveformDataSeconds } from '@waveform-playlist/core';
import type { AudioClip, LoadingClip } from '@waveform-playlist/core';

/** A clip's own peaks, and its audio when it has that too. */
export interface OwnPeaks {
  readonly waveformData: WaveformData;
  readonly audioBuffer?: AudioBuffer;
}

export type PeaksSource = AudioBuffer | OwnPeaks;

function isOwnPeaks(source: PeaksSource): source is OwnPeaks {
  return 'waveformData' in source;
}

/** The own peaks of a source, undefined for audio alone. */
export function ownPeaksOf(source: PeaksSource): WaveformData | undefined {
  return isOwnPeaks(source) ? source.waveformData : undefined;
}

/** The audio of a source, undefined for a clip that has only peaks. */
export function audioOf(source: PeaksSource): AudioBuffer | undefined {
  return isOwnPeaks(source) ? source.audioBuffer : source;
}

/** The rate a clip's part of its source is counted at: its audio's, else its own peaks'. */
export function sourceRateOf(source: PeaksSource): number {
  return isOwnPeaks(source)
    ? (source.audioBuffer?.sampleRate ?? source.waveformData.sample_rate)
    : source.sampleRate;
}

/** A clip's `waveformData` when its numbers can be used (core's `waveformDataSeconds`). */
export function usableWaveformData(
  clip: Pick<AudioClip | LoadingClip, 'waveformData'>
): WaveformData | undefined {
  const data = clip.waveformData ?? undefined;
  if (waveformDataSeconds(data) === undefined || !isPositiveFinite(data?.scale)) return undefined;
  return data as unknown as WaveformData;
}

/** The source of each `waveformData`, alone and with each audio. */
const alone = new WeakMap<WaveformData, OwnPeaks>();
const withAudio = new WeakMap<WaveformData, WeakMap<AudioBuffer, OwnPeaks>>();

/**
 * A clip's source, undefined when it has nothing to draw from. The same object
 * for the same `waveformData` and audio, so a change of source is a change of
 * identity, as it is for audio alone.
 */
export function peaksSourceOf(
  clip: Pick<AudioClip, 'audioBuffer' | 'waveformData'>
): PeaksSource | undefined {
  const audioBuffer = clip.audioBuffer ?? undefined;
  const waveformData = usableWaveformData(clip);
  if (!waveformData) return audioBuffer;
  if (!audioBuffer) {
    const known = alone.get(waveformData) ?? { waveformData };
    alone.set(waveformData, known);
    return known;
  }
  const byAudio = withAudio.get(waveformData) ?? new WeakMap<AudioBuffer, OwnPeaks>();
  withAudio.set(waveformData, byAudio);
  const known = byAudio.get(audioBuffer) ?? { waveformData, audioBuffer };
  byAudio.set(audioBuffer, known);
  return known;
}
