---
'@waveform-playlist/core': patch
'@waveform-playlist/browser': patch
---

Annotations, link endpoints: a dragged edge that carries its neighbour's edge now stops where the neighbour reaches its minimum duration (0.1 s, or the tick minimum). Before, the neighbour stopped there and the dragged edge went on, so the two annotations overlapped; dragged far enough, one annotation covered its neighbour and the next. A neighbour that is already shorter than the minimum holds the shared edge where it is. The annotations after the neighbour are not moved. A loop meant to carry the change along them never changed a value, except to pull the start of an annotation shorter than the minimum back into the one before it; it is removed. The same holds for the dawcore annotation track, which calls the same function (`updateAnnotationBoundaries`).

core: `updateAnnotationBoundaries` applies the bounds 0 and `duration` after the minimum duration, so an annotation already shorter than the minimum is never given a negative start or an end past `duration`.

browser: the boundary keys (`[`, `]`, `Shift+[`, `Shift+]` of `useAnnotationKeyboardControls` and `<KeyboardShortcuts annotations />`) follow the same rules as an edge drag. With link endpoints on, a key used to move an edge over a squeezed neighbour or over a neighbour it did not touch; it now stops there, as a drag does, and an edge within 10 ms of its neighbour's edge meets it exactly, as a drag has done since the linked-edges fix.
