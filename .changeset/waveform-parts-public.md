---
'@waveform-playlist/browser': major
'@waveform-playlist/recording': patch
'@waveform-playlist/core': patch
---

The view is composed from parts. Each thing the view draws is an exported component that is drawn because it is rendered inside a root:

- Roots: `WaveformRoot` (under `WebAudioProvider`), `MediaElementWaveformRoot` (under `MediaElementProvider`).
- Parts: `WaveformTimescale` (`renderTick`), `WaveformLoopRegion`, `WaveformTrackControls` (`width`; its children are the panel of one track: see the track-control pieces entry), `WaveformTracks` (`gainScaled`) with the children `WaveformClipHeaders`, `WaveformFades` and `WaveformRecordingPreview` (`recordingState`), `WaveformAnnotationBoxes`, `WaveformSelection`, `WaveformPlayhead` (`renderPlayhead`).
- Ready-made: `<Waveform />` (timescale, loop region, 200 px track controls, tracks, annotation boxes, selection, playhead, and the annotation list when there are annotations), the new `<WaveformEditor />` (the same with clip headers and fades) and `<MediaElementWaveform />`. They take `className` only.
- New hook `useRecordingSession({ isRecording, trackId })`, and the type `WaveformRecordingState`.

Removed:

- From `<Waveform>`: `showClipHeaders`, `showFades`, `gainScaledWaveforms`, `trackReordering`, `onRemoveTrack`, `recordingState`, `renderTrackControls`, `renderTick`, `renderPlayhead`. From `<MediaElementWaveform>`: `renderPlayhead`, `showFades`. Each is an option of a part, or a part; a track's panel, its remove button and its reorder grip are the children of `<WaveformTrackControls>` (see the track-control pieces entry).
- From both providers: `timescale` and `controls`. The timescale is there when `<WaveformTimescale />` is rendered; the controls column when `<WaveformTrackControls />` is, as wide as its `width`.
- `PlaylistVisualization` and `MediaElementPlaylist`, with their props types: compose the parts inside the root.

Behaviour:

- `<Waveform />` always has a timescale and a 200 px controls column, and `<MediaElementWaveform />` a timescale; a page that had none composes the parts it wants.
- The view no longer tells the provider that a take is being recorded. Without `useRecordingSession` the track a take records onto is not muted during the take.
- A part that is not where it can work (wrapped in another component, a per-clip part outside `<WaveformTracks>`, track controls under the MediaElement root, a second `<WaveformTracks>` or `<WaveformTrackControls>`, a controls `width` that is not a positive number) warns once in the console in development.
- `MediaElementProvider` compares the track's `fadeIn` / `fadeOut` by value. A fade object written inline used to dispose and re-create the player on every render of the provider's parent.

The upgrade guide has the find-and-replace for each removed name.
