---
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': major
---

One playhead, one progress overlay, one selection highlight and one custom-playhead wrapper for both providers (#688, part 3). The MediaElement copies are removed; none of these parts was a public export.

- `PlayheadProps` (`@waveform-playlist/ui-components`) is the six props both providers can give: `position`, `color`, `isPlaying`, `visualTimeRef` (now required, and passed under `MediaElementProvider` too, where it is the same ref as `usePlaybackRefs().currentTimeRef`), `samplesPerPixel`, `sampleRate`. Removed: `currentTimeRef` (draw from `visualTimeRef`; the raw position is `usePlaybackRefs().currentTimeRef`), `getPlaybackTime`, `getAudioContextTime`, `playbackStartTimeRef`, `audioStartPositionRef` (a playhead for `WebAudioProvider` that needs one calls `useEngineRefs()`) and `controlsOffset` (always 0). The props are a plain object: a removed name reads `undefined`.
- `PlayheadWithMarker` places itself from `visualTimeRef`.
- `MediaElementProvider`: the resting playhead (default or custom) is hidden while a range is highlighted, as it always was under `WebAudioProvider`; it is shown during playback and when the selection is collapsed.
- `MediaElementProvider`: the progress overlay is as wide as the clip (before: as wide as the peak data, one pixel wider on the example pages).
- `WebAudioProvider`: two visualizations under one provider each animate their default playhead (before: they shared one frame-callback id and only one moved).
- `WebAudioProvider`: the background of a selected channel falls back to the unselected colour when the theme's selected colour is explicitly `undefined` or empty (the canvas colours do not). The default playhead no longer registers its frame callback under the id `'playhead'`, so a consumer callback with that id is no longer replaced by it.
- `PlayheadWithMarker` rendered directly (not through `renderPlayhead`) needs `visualTimeRef`.
- The `usePlaybackRefs()` value is a plain object again: the eight fields that moved to `useEngineRefs()` in part 2 read `undefined` there (they threw in the unreleased part 2).

See "One playhead and one progress overlay for both providers" in the upgrade guide.
