/** The peaks a clip was given (its `waveformData`): whether they can be used, and a clip with nothing to draw from. */
import { waveformDataSeconds } from './loadingClipSpan';
import { isPositiveFinite } from './positiveFinite';
import { isMidiClip } from './trackKind';
import type { ClipId } from './ids';
import type { AudioClip, ClipTrack, WaveformDataObject } from './types';

declare const process: { env: { NODE_ENV?: string } };

/**
 * A clip's own `waveformData` when it can be drawn from: its sample rate and
 * its scale are finite numbers above 0, and its duration one of 0 or more.
 */
export function usableWaveformData(
  clip: Pick<AudioClip, 'waveformData'>
): WaveformDataObject | undefined {
  const data = clip.waveformData;
  if (waveformDataSeconds(data) === undefined || !isPositiveFinite(data?.scale)) return undefined;
  return data;
}

/**
 * Warns, in development, of each clip that has nothing to draw from: no audio,
 * no usable `waveformData` and no notes, almost always a wiring mistake. A
 * clip is told of once for as long as it has nothing: `told` is what the last
 * call returned. `tracks` are the loaded ones, without the clips still loading.
 * In production it looks at no clip and returns `told`.
 */
export function warnClipsWithNothingToDraw(
  tracks: readonly Pick<ClipTrack, 'clips'>[],
  told: ReadonlySet<ClipId> = new Set()
): ReadonlySet<ClipId> {
  try {
    if (process.env.NODE_ENV === 'production') return told;
  } catch {
    return told; // No `process` (no bundler): a production page.
  }
  const ids = tracks.flatMap((track) =>
    track.clips
      .filter((clip) => !isMidiClip(clip) && !clip.audioBuffer && !usableWaveformData(clip))
      .map((clip) => clip.id)
  );
  for (const id of ids) {
    if (told.has(id)) continue;
    // Tested again here: bundlers drop the text only with a guard around it.
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          `[waveform-playlist] Clip "${id}" has no audio data or waveform data: it is drawn blank`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  return new Set(ids);
}
