---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': patch
'@waveform-playlist/annotations': major
'@dawcore/components': patch
---

React edits tick-based annotation lists in ticks (#1099). Under `WebAudioProvider`, dragging an edge and the boundary keys move `startTick` and `endTick` at the engine's tempo, tempos set at a tick included, as in `<daw-editor>`. They were refused with a warning. Without a tempo they still are: before the engine is ready, between two engines and under `MediaElementProvider`.

An action button of the annotation list may change `startTick` and `endTick`, or the kind of the list. One that changes only the seconds of a tick-based annotation is refused, with a warning that names the ticks. `AnnotationTextProps` and `AnnotationTextIntegrationProps` have the new optional prop `hasTempo`, which `AnnotationList` passes; an `AnnotationText` without it refuses every change of a tick-based annotation's times, as before.

Seconds that an app writes to the store without their ticks are put back under `WebAudioProvider`, now with one warning for each annotation, also for several in one change.

A snapped annotation edge in React is exactly on the grid line, as in `<daw-editor>`. It was on the nearest sample. With a musical `snap`, an edge in a tick-based list goes to the beats of the engine. Clips, the selection and a seek still go to those of the `BeatsAndBarsProvider`'s `bpm`, so the two differ where the engine has another tempo or several.

`useAnnotationDragHandlers` reads the store and the preview that are on the screen. A drag begun while a render with another store was unfinished (in a transition) changed that store, and one that ran was cancelled.

An edit in the annotation list (an action button, a text, an id) changes the annotation its row shows. It went by the row's place, and while a render with another order, fewer annotations or another store was unfinished it changed another annotation, or none. An edge drag begins on the annotation that the drag data names by `annotationId`.

Breaking: the drag data of the edge handles of `AnnotationBox` is `{ annotationId, edge }`, without `annotationIndex`. A drag handler of your own that read it finds the annotation by `annotationId`. `useAnnotationDragHandlers` goes by `annotationId` alone: it does nothing for drag data without one. The `annotationIndex` prop of `AnnotationBox` stays.

A zoom while the edge of an annotation is dragged, `editable` switched off during the drag, and a release while the page hides its box, cancel the drag as with Escape, in React and in `<daw-editor>`, as for a held clip: every edge it moved goes back and nothing is stored. Before, the edge jumped away from the pointer after a zoom, a drag went on in a hidden view and with `editable` off, and all three were stored.

Escape while an annotation's edge is dragged in React takes the drag back and does nothing else, also when the annotation is selected: it deselected it, and the drag went on and was stored. The next Escape deselects.

An edge drag in React that ends before the release (another tempo, other times or a removal by the app, an engine that leaves, and with a `DragDropProvider` of your own also a zoom and `editable` switched off) no longer keeps the grabbing cursor over the page until the release.

A checkbox of the library that is switched with the keyboard during a drag shows its new state (`AutomaticScrollCheckbox`, the annotation checkboxes, ui-components' `BaseCheckbox`): the option changed and the tick did not.

Playback in React reads the annotation store and the continuous-play option that are on the screen, not those of a render that is unfinished.

`<daw-editor>` warns when the edge of a tick-based annotation is pressed while the editor has no engine. The press did nothing without a word.

New in core: `changedDerivedSeconds`. The `snap.seconds` of `moveAnnotationEdgeDrag` is also asked in a tick-based list, through the tempo, when there is no `snap.tick`. `@dawcore/components` needs core 15.0.0-next.47 for it.
