---
'@waveform-playlist/browser': patch
'@waveform-playlist/ui-components': patch
'@waveform-playlist/recording': patch
'@waveform-playlist/annotations': patch
---

Doc comments corrected (#830). In browser's context types: `usePlaybackControls()` also changes under `MediaElementProvider` when the sample rate of the track's waveform data does; `useEditorControls()` changes when the values of the `zoomLevels` prop do; the annotation options follow the provider's `annotationList` prop; `seekTo` keeps a finite time past the end under `WebAudioProvider` with `indefinitePlayback` or during a recording session; the `playbackRate` prop is not clamped, and `setPlaybackRate` ignores NaN. In ui-components: `PlaybackRateSelect`'s `rates` are sorted when `value` is not among them, and `LoopRegionMarkers`' `minPosition` is a timeline position.

`MediaElementProvider` now blocks the internal drag-guard context of `WebAudioProvider` (#848), as it blocks the other WebAudio-only contexts: inside a MediaElement provider nested in a WebAudio provider, nothing reads the outer provider's drag guard.
