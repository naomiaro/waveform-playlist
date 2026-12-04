---
'@waveform-playlist/browser': major
'@waveform-playlist/core': major
'@waveform-playlist/annotations': minor
'@waveform-playlist/ui-components': minor
'@dawcore/components': patch
---

The selected annotation and the playing annotation are two values (#1080). Until now `activeAnnotationId` was both: playback moved it to the annotation under the playhead on every frame, and Stop cleared it.

- `useActiveAnnotation()` returns `{ activeAnnotationId, playingAnnotationId }`, under both providers. `activeAnnotationId` is the selection: the user changes it (a click on a box or a list row, the selection keys) and the app does (`setActiveAnnotationId`). Playback does not write it, and Stop, the end of the audio and `setSelection` leave it as it is. `playingAnnotationId` is the annotation the playhead is in while playing: `null` in a gap, kept on a pause, `null` once playback stops. It has no setter.
- With continuous play off, a play ends at an annotation's end only when it is a play of that annotation: `playAnnotation(annotation)`, which is what a click on a box or a row does, and Enter in `<KeyboardShortcuts annotations>`, which now calls it for the selected annotation. A plain play (the Play button, Space, `play()`) is not cut at an annotation's end, with or without an annotation selected. Before, it stopped at the end of the active annotation, and with none active it made the annotation under the playhead active and stopped at its end.
- A `seekTo` or a `setSelection` during a play of an annotation takes that play's end away, as it does for a played range. Switching continuous play on during it does too, for the rest of that play. Under `WebAudioProvider` a `play(start, duration)` that happens to end where an annotation ends keeps its end when continuous play is switched on.
- Escape in `<KeyboardShortcuts playback annotations>`: the Escape that stops playback keeps the selection, and the next one deselects, as in `<daw-editor>`.
- The boundary keys and Enter act on the selection while playing, not on whichever annotation the playhead is in.
- The box and the list row of the playing annotation are drawn apart from the selected one and carry `aria-current="true"`, in both editors. `AnnotationBox` takes `isPlaying`, `AnnotationText` takes `playingAnnotationId`, and a custom row function (`RenderAnnotationItemProps`) is called with `isPlaying` as well. `AnnotationIntegration` components of your own receive the same two props.
- The annotation list scrolls to the selected row when the selection changes and to the playing row when playback moves to it.
- New optional theme keys: `annotationBoxPlayingBackground` and `annotationTextItemPlayingBackground`.
- `@waveform-playlist/core` exports `createAnnotationLookup` and the type `AnnotationLookup`: the annotation the playhead is in (`start <= time < end`) and an annotation by id, cached for a per-frame caller. Both editors use it.

`RenderAnnotationItemProps` has a new required field, `isPlaying`: code that builds the value itself (an `AnnotationText` of its own) passes it.

The upgrade guide has the entry.
