// @waveform-playlist/browser/media-element: `MediaElementProvider` and what
// works under it alone. Its default player is `@waveform-playlist/media-element-playout`,
// loaded when the provider needs it. The parts that work under both providers
// are in the package's main entry.

export { MediaElementProvider } from './MediaElementProvider';
export type { MediaElementProviderProps, MediaElementTrackConfig } from './MediaElementProvider';
export { usePlaybackRate, useMediaElementTrack } from './contexts/mediaElementContexts';
export type {
  PlaybackRateContextValue,
  MediaElementTrackContextValue,
} from './contexts/mediaElementContexts';
export { PlaybackRateSelect, MediaElementWaveform, MediaElementWaveformRoot } from './components';
export type { MediaElementWaveformProps } from './components/MediaElementWaveform';
export type { MediaElementWaveformRootProps } from './components/MediaElementWaveformRoot';
