/** What the page is told where the peaks a clip was given (its `waveformData`) end (#1262). */
import { finestZoomOfPeaks } from '@waveform-playlist/core';
import type { WaveformDataObject } from '@waveform-playlist/core';

const warned = new WeakSet<WaveformDataObject>();

/**
 * A clip is blank at a zoom finer than its peaks reach: said once per
 * `waveformData`, in development. Without audio, `regeneratePeaks` draws nothing.
 */
export function warnCoarsePeaks(
  data: WaveformDataObject,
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
