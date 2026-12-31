/**
 * The peaks a clip was given (its `waveformData`): which can be used, and what
 * the page is told where they end (#1262) or are missing.
 */
import { finestZoomOfPeaks, isPositiveFinite, waveformDataSeconds } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, LoadingClip } from '@waveform-playlist/core';
import type WaveformData from 'waveform-data';

/** A clip's own `waveformData` when its numbers can be used, as in `<daw-editor>`. */
export function usableWaveformData(
  clip: Pick<AudioClip | LoadingClip, 'waveformData'>
): WaveformData | undefined {
  const data = clip.waveformData as WaveformData | null | undefined;
  if (!data || waveformDataSeconds(data) === undefined) return undefined;
  return isPositiveFinite(data.scale) ? data : undefined;
}

const warned = new WeakSet<WaveformData>();

/**
 * A clip is blank at a zoom finer than its peaks reach: said once per
 * `waveformData`, in development. Without audio, `regeneratePeaks` draws nothing.
 */
export function warnCoarsePeaks(
  data: WaveformData,
  viewRate: number,
  clip: { readonly name?: string; readonly id: string },
  hasAudio: boolean
): void {
  try {
    if (process.env.NODE_ENV !== 'production') {
      if (warned.has(data)) return;
      warned.add(data);
      console.warn(
        `[waveform-playlist] Clip "${clip.name ?? clip.id}" is blank at zooms finer than ` +
          `${finestZoomOfPeaks(data.scale, viewRate, data.sample_rate)} samples per pixel, where ` +
          'its pre-computed peaks end. ' +
          (hasAudio
            ? 'Give it finer peaks, or set regeneratePeaks to draw closer zooms from its audio.'
            : 'It has no audio to draw them from: give it finer peaks.')
      );
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
}

/**
 * The loaded clips with nothing to draw from, almost always a wiring mistake:
 * each is said once, in development, for as long as it has nothing. `told` is
 * what the last call returned.
 */
export function warnClipsWithoutSource(
  tracks: readonly ClipTrack[],
  told: ReadonlySet<string>
): ReadonlySet<string> {
  const ids = tracks.flatMap((track) =>
    track.clips
      .filter((clip) => !clip.audioBuffer && !clip.midiNotes && !usableWaveformData(clip))
      .map((clip) => clip.id)
  );
  for (const id of ids) {
    if (told.has(id)) continue;
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(`[waveform-playlist] Clip "${id}" has no audio data or waveform data`);
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  return new Set(ids);
}
