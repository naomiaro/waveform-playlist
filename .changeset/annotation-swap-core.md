---
'@waveform-playlist/core': minor
---

New `annotationIdAfterChange(id, after, renamed)`: the id that whatever holds `id` holds after a change of the annotations, in both editors (the selection, the Tab stop memory and focus, and `<daw-annotation-list>`'s row being edited). It keeps its own id while the annotations after the change still hold it, also when the change renamed it, and otherwise follows the rename (#1172). `annotationFocusAfterChange` follows the same rule: an id that is still there keeps focus when two annotations trade ids.
