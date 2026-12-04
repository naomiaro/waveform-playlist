---
'@waveform-playlist/ui-components': major
'@waveform-playlist/browser': major
---

`PlayheadProps.currentTimeRef` is removed (#1032). No built-in playhead read it: `Playhead` and `PlayheadWithMarker` draw from `position` and `visualTimeRef`.

- `@waveform-playlist/ui-components`: `PlayheadProps` is six props: `position`, `color`, `isPlaying`, `visualTimeRef`, `samplesPerPixel`, `sampleRate`.
- `@waveform-playlist/browser`: `<WaveformPlayhead renderPlayhead={…} />` no longer passes `currentTimeRef` to the app's playhead, under either provider. The props are a plain object: a leftover read of the prop is `undefined`.

A custom playhead reads `visualTimeRef` for the position to draw, or calls `usePlaybackRefs()` from `@waveform-playlist/browser` and reads its `currentTimeRef` for the raw position. Only the prop is removed: `usePlaybackRefs().currentTimeRef` is unchanged.

See "`currentTimeRef` is not a playhead prop" in the upgrade guide.
