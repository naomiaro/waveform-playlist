---
'@waveform-playlist/browser': major
---

`ClipInteractionOptions` and `ClipInteractionOptionsProps` are exported by `@waveform-playlist/browser`, no longer by `@waveform-playlist/browser/web-audio`: `snap` and `touchOptimized` work under `MediaElementProvider` too.

A press on the timeline and the start of a drag do the same as in `<daw-editor>`.

- The release of a press selects the pressed track, for a click and a selection drag (#1257). The press selected it at once, so one that ended without a release (the window lost the focus) left it selected.
- A press on the ruler seeks and a drag there draws a selection, under both providers; it names no track (#1257). With a loop region drawn there, its presses stay the loop's.
- A `pointercancel` cancels a selection drag, as the window losing the focus does.
- A drag starts once the pointer has moved more than 3 px, core's `DRAG_THRESHOLD` (#1264): the default of `useDragSensors`' `mouseDistance`, which was 1, and the selection drag, which started at the first move. For a clip, a trim handle and an annotation's edge only the distance along the timeline counts.
- With `touchOptimized`, a swipe that starts on a clip header, a trim handle, an annotation's edge or a track's grip scrolls until the finger has held for 250 ms (#1264). The item then moves once the finger has moved more than 3 px, as with a mouse, also with `useDragSensors({ touchOptimized: true })` of your own; it moved with the first pixel. The parts had `touch-action: none` with the option too, and such a swipe did nothing. `AnnotationBoxIntegrationProps` has `touchOptimized` for it.
- An option of `useDragSensors` that changes while the view is mounted, `touchOptimized` included, applies from the next press. dnd-kit kept a mounted clip, handle or grip on the options it was mounted with.
- `snap` also applies to a drawn selection, a click that seeks and a dragged annotation edge (#1287): the `snap` of `ClipInteractionProvider` or `ClipInteractionOptions` above, with clips that do not drag too, and under `MediaElementProvider` that of `ClipInteractionOptions`. `useAnnotationDragHandlers` reads it by itself, so a row of boxes you draw yourself snaps as the built-in one.
- A `snap` value that cannot work warns once for the page in development, wherever it is given. One given on a `ClipInteractionOptions` inside a clip drag's provider did not warn.
- A clip, a trim handle or an annotation's edge off the snap grid that is picked up and not moved, or dragged out and back to where it was pressed, stays where it is (#1264); a linked neighbour does too.
- The main button's release ends a drag of a clip, a trim handle, an annotation's edge or a grip while the right button is held (#1257). It ended at the right button's release. `useDragSensors` does it, so a drag setup of your own has it too.
- A main button pressed while another is held starts no selection and does not seek (#1257).
- A finger that holds a clip and lifts without moving it does not move the cursor (#1264): the mouse press that the browser sends after the lift landed on the timeline.
