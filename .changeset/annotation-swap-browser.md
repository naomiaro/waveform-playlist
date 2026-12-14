---
'@waveform-playlist/browser': patch
---

When a store of the app's own reports that two annotations traded ids in one change (`renamed` holding `a → b` and `b → a`), the selection, the Tab stop memory and focus in `<WaveformAnnotationBoxes>` and `<AnnotationList>` stay on their ids, as in `<daw-editor>` (#1172). They followed the annotation to its new id. A rename whose old id is gone is followed as before. Core's `createAnnotationStore` cannot report a swap, since its `rename` refuses an id another annotation holds.
