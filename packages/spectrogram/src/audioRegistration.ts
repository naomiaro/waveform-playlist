import type { ClipTrack } from '@waveform-playlist/core';
import { resolveRenderMode } from './spectrogram-helpers';

/**
 * The key an AudioBuffer's audio is registered under in the worker pool, the
 * same for as long as the buffer lives. Clips that share a buffer share the
 * key (a split keeps one buffer for both halves), so the pool holds the audio
 * once (#821). The worker's FFT cache key also carries each clip's range, so
 * two clips over different parts of one buffer keep separate entries.
 */
export type AudioKeyOf = (buffer: AudioBuffer) => string;

export function createAudioKeyOf(): AudioKeyOf {
  const keys = new WeakMap<AudioBuffer, string>();
  let next = 0;
  return (buffer) => {
    const existing = keys.get(buffer);
    if (existing !== undefined) return existing;
    next += 1;
    const key = `audio-${next}`;
    keys.set(buffer, key);
    return key;
  };
}

/**
 * The audio the pool should hold, by key: each buffer that a clip on a track
 * drawing a spectrogram (`spectrogram` or `both`) uses. A waveform track's
 * audio is never computed, so it is not sent (#821).
 */
export function spectrogramAudio(
  tracks: readonly ClipTrack[],
  audioKeyOf: AudioKeyOf
): Map<string, AudioBuffer> {
  const wanted = new Map<string, AudioBuffer>();
  for (const track of tracks) {
    if (resolveRenderMode(track.renderMode) === 'waveform') continue;
    for (const clip of track.clips) {
      if (clip.audioBuffer) wanted.set(audioKeyOf(clip.audioBuffer), clip.audioBuffer);
    }
  }
  return wanted;
}

/**
 * The audio key of each clip that has audio, by clip id. Compared run to run
 * to find a clip whose buffer was replaced under the same id
 * (`clipsWithNewAudio`); only a clip with spectrogram canvases is drawn again.
 */
export function clipAudioKeys(
  tracks: readonly ClipTrack[],
  audioKeyOf: AudioKeyOf
): Map<string, string> {
  const byClip = new Map<string, string>();
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (clip.audioBuffer) byClip.set(clip.id, audioKeyOf(clip.audioBuffer));
    }
  }
  return byClip;
}

/**
 * The clips that have canvases and audio they were not drawn from before: a
 * buffer replaced under the same clip id, or audio that arrived for a clip
 * whose canvases were registered first. Each is drawn again, as
 * `SpectrogramOrchestrator.registerClip` draws a clip that has canvases.
 */
export function clipsWithNewAudio(
  previous: ReadonlyMap<string, string>,
  current: ReadonlyMap<string, string>,
  hasCanvases: (clipId: string) => boolean
): Set<string> {
  const changed = new Set<string>();
  for (const [clipId, key] of current) {
    if (previous.get(clipId) !== key && hasCanvases(clipId)) changed.add(clipId);
  }
  return changed;
}

/** Every channel of a buffer, as the views `getChannelData` returns (not copies). */
export function channelData(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch));
}
