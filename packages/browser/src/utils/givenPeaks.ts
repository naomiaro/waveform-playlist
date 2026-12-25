/**
 * The peaks a clip was given (its `waveformData`): which can be used, and what
 * the page is told where they end (#1262).
 */
import { finestZoomOfPeaks, isPositiveFinite, waveformDataSeconds } from '@waveform-playlist/core';
import type { AudioClip, LoadingClip } from '@waveform-playlist/core';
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
