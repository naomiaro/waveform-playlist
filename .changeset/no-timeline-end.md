---
'@waveform-playlist/browser': major
'@waveform-playlist/core': minor
---

**The multitrack timeline has no end (#851).** Under `WebAudioProvider` playback no longer stops at the end of the audio: it rolls on until Stop or Pause, on an empty timeline too. A play with an end (a selection, an annotation with continuous play off, `play(start, length)`) still stops there, and returns the cursor to where it began: before, a `play(start, length)` of the app's left it at its end or at its start, depending on whether the frame loop or the engine noticed the end first.

- **Removed:** the `indefinitePlayback` and `fillViewport` props of `WebAudioProvider` (formerly `WaveformPlaylistProvider`), and both fields of the provider's state hook (`usePlaylistState()`, now split; `useAudioSettings()` is `{ sampleRate, mono }` under both providers). Left in plain JavaScript they are ignored. The upgrade guide has the find-and-replace.
- The multitrack view (`<Waveform />`, `<WaveformEditor />`, `WaveformRoot`) always fills its scroll container and is drawn one to two container widths past the further of the visible right edge and the playhead, in steps of one container width: it grows out of view and shrinks only off screen. It also widens to the end of the furthest annotation. `<MediaElementWaveform />` stays as long as its audio.
- `seekTo` under `WebAudioProvider` keeps a finite time past the end of the audio (never below 0) and ignores a time that is not a finite number, `Infinity` included (under `MediaElementProvider` `Infinity` is still the end of the audio). `FastForwardButton` is never disabled and seeks to the end of the audio.
- An annotation edge, dragged or moved with the keys, has no end under the multitrack view; under `<MediaElementWaveform />` it ends with the audio. `duration: Infinity` gives no end in `useAnnotationDragHandlers` and `useAnnotationKeyboardControls`.
- Automatic scroll follows the playhead on an empty timeline too.
- `MediaElementProvider`: a play with a length that ends by itself returns the cursor to where it began, as under `WebAudioProvider` (in earlier `@next` builds it rested at its end).
- `useEditorControls().setRecordingActive` only marks the take's track (it plays muted during the take); it has nothing to stop any more.
- core: `endlessTimelineEnd(reach, visible)`, the rule both editors draw by.
