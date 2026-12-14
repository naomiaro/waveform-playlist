---
'@dawcore/components': patch
---

When the page renames a `<daw-annotation>` into an id the track still holds after the change (two elements trading ids, or a framework reusing elements by index), a `<daw-annotation-list>` row being edited stays on its id, and so does focus in the lane or the list, as the selection already does, and the Tab stop memory, new in this release with the widgets (core's `annotationIdAfterChange`, the rule both editors now share; #1172). The edit followed the annotation to its new id, and so did focus in the widgets that are new in this release. A rename whose old id is gone is followed as before. Needs `@waveform-playlist/core` 14.0.0-next.24 or later.
