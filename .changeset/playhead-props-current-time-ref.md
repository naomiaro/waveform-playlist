---
'@waveform-playlist/ui-components': major
'@waveform-playlist/browser': major
---

`PlayheadProps.currentTimeRef` is removed (#1032). The built-in playheads do not read it: `Playhead` draws from `position` and `PlayheadWithMarker` from `visualTimeRef`. (In the last release `PlayheadWithMarker` fell back to it when `visualTimeRef` was missing, which was the case under `MediaElementProvider`; `visualTimeRef` is now always passed.)

- `@waveform-playlist/ui-components`: `PlayheadProps` is six props: `position`, `color`, `isPlaying`, `visualTimeRef`, `samplesPerPixel`, `sampleRate`.
- `@waveform-playlist/browser`: `<WaveformPlayhead renderPlayhead={…} />` no longer passes `currentTimeRef` to the app's playhead, under either provider. The props are a plain object: a leftover read of the prop is `undefined`.

A custom playhead reads `visualTimeRef` for the position to draw, or calls `usePlaybackRefs()` from `@waveform-playlist/browser` and reads its `currentTimeRef` for the raw position. Only the prop is removed: `usePlaybackRefs().currentTimeRef` is unchanged.

See "`currentTimeRef` is not a playhead prop" in the upgrade guide.
