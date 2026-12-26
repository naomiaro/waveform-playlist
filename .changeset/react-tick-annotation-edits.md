---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@waveform-playlist/annotations': minor
'@dawcore/components': patch
---

React edits tick-based annotation lists in ticks (#1099). Under `WebAudioProvider`, dragging an edge and the boundary keys move `startTick` and `endTick` at the engine's tempo, tempos set at a tick included, as in `<daw-editor>`. They were refused with a warning. Without a tempo they still are: before the engine is ready, between two engines and under `MediaElementProvider`.

An action button of the annotation list may change `startTick` and `endTick`, or the kind of the list. One that changes only the seconds of a tick-based annotation is refused, with a warning that names the ticks. `AnnotationTextProps` and `AnnotationTextIntegrationProps` have the new optional prop `hasTempo`, which `AnnotationList` passes; an `AnnotationText` without it refuses every change of a tick-based annotation's times, as before.

Seconds that an app writes to the store without their ticks are put back under `WebAudioProvider`, now with one warning for each annotation.

A snapped annotation edge in React is exactly on the grid line, as in `<daw-editor>`. It was on the nearest sample.

`<daw-editor>` warns when the edge of a tick-based annotation is pressed while the editor has no engine. The press did nothing without a word.

New in core: `changedDerivedSeconds`. The `snap.seconds` of `moveAnnotationEdgeDrag` is also asked in a tick-based list, through the tempo, when there is no `snap.tick`. `@dawcore/components` needs core 15.0.0-next.45 for it.
