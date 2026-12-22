---
'@waveform-playlist/browser': patch
---

A press on the timeline and the start of a drag do the same as in `<daw-editor>`.

- The release of a press selects the pressed track, for a click and a selection drag (#1257). The press selected it at once, so one that ended without a release (the window lost the focus) left it selected.
- A drag starts once the pointer has moved more than 3 px, core's `DRAG_THRESHOLD` (#1264): the default of `useDragSensors`' `mouseDistance`, which was 1, and the selection drag, which started at the first move. For a clip, a trim handle and an annotation's edge only the distance along the timeline counts.
- The `snap` of `ClipInteractionProvider` and `ClipInteractionOptions` also applies to a drawn selection, a click that seeks (#1287) and a dragged annotation edge, under either provider and with clips that do not drag.
