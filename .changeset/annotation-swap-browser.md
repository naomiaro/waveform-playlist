---
'@waveform-playlist/browser': patch
---

When a store of the app's own reports a rename into an id the store still holds after the change, the selection, the Tab stop memory and focus in `<WaveformAnnotationBoxes>` and `<AnnotationList>` stay on their ids, as in `<daw-editor>` (#1172). Two annotations trading ids (`renamed` holding `a → b` and `b → a`) is one such change, and so is a chain (`c → d`, `d → e`, with `d` held). The selection followed the annotation to its new id, and so did the Tab stop memory and focus of the widgets that are new in this release. A rename whose old id is gone is followed as before. Core's `createAnnotationStore` cannot report such a change, since its `rename` refuses an id another annotation holds.
