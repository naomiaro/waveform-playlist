/**
 * The value types and hooks of the contexts only `MediaElementProvider`
 * serves. A file of their own: the player's type is named here, and the
 * declarations of `providerContexts.ts` go into the chunk every entry of the
 * package shares, which names no engine (#892). The context objects are in
 * `providerContexts.ts` with the others.
 */
import type React from 'react';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type { TrackClipPeaks } from '../WebAudioProvider';
import {
  MEDIA_ELEMENT,
  MediaElementTrackContext,
  PlaybackRateContext,
  useSlot,
} from './providerContexts';

/** The playback speed and its setter (#688). Changes when the speed does. */
export interface PlaybackRateContextValue {
  /** The speed that plays: the one `setPlaybackRate` set last, or the
   *  provider's `playbackRate` prop (one that is not a finite number plays at
   *  1), as the audio element took it. */
  playbackRate: number;
  /** Any finite number (text by HTML's float rules) goes to the audio element,
   *  which decides which rates it plays (`HTMLMediaElement.playbackRate`): a
   *  rate it refuses keeps the speed that plays, with a warning. What is not a
   *  number (NaN, the infinities, `undefined`) keeps the speed, with a
   *  warning. Stable identity. */
  setPlaybackRate: (rate: number) => void;
}

/**
 * The one track of a MediaElement player (#688). Changes when the track or the
 * zoom level does, and when the player becomes ready.
 */
export interface MediaElementTrackContextValue {
  /** The length of the track's audio, from its waveform data. Never 0 for a real track. */
  duration: number;
  /**
   * True once the media element has loaded its metadata, false again while a
   * replaced player loads. Use this, not `duration`, as "the player can be used".
   */
  isReady: boolean;
  /** One track with one clip (`[]` when the peak data could not be read). The clip carries the track's fadeIn / fadeOut. */
  peaksDataArray: TrackClipPeaks[];
  /** The player. `current` is null until it has been created. */
  playoutRef: React.RefObject<MediaElementPlayout | null>;
}

/** `{ playbackRate, setPlaybackRate }`. MediaElementProvider only. */
export const usePlaybackRate = () => useSlot(PlaybackRateContext, 'usePlaybackRate', MEDIA_ELEMENT);

/**
 * `{ duration, isReady, peaksDataArray, playoutRef }`: the
 * one track of a MediaElement player. MediaElementProvider only.
 */
export const useMediaElementTrack = () =>
  useSlot(MediaElementTrackContext, 'useMediaElementTrack', MEDIA_ELEMENT);
