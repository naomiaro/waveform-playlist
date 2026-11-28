---
'@waveform-playlist/core': patch
'@waveform-playlist/browser': patch
---

Annotations, link endpoints: a dragged edge that carries its neighbour's edge now stops where the neighbour reaches its minimum duration (0.1 s, or the tick minimum). Before, the neighbour stopped there and the dragged edge went on, so the two annotations overlapped; dragged far enough, one annotation covered its neighbour and the next. A neighbour that is already shorter than the minimum does not let the shared edge move into it; moved the other way, the edge takes the neighbour's edge along (before, a move smaller than what the neighbour lacked of the minimum set the neighbour's edge to its minimum, past the dragged edge). The annotations after the neighbour are not moved. A loop meant to carry the change along them never changed a value, except to pull back the start of an annotation shorter than the minimum, into the one before it when they touched; it is removed. The same holds for the dawcore annotation track (`<daw-annotation-track link-endpoints>`), whose drag and boundary methods call the same function (`updateAnnotationBoundaries`).

core: `updateAnnotationBoundaries` never gives a start below 0. A dragged start used to be clamped to 0 before the minimum duration, so an annotation shorter than the minimum near 0 got a negative start.

browser: the boundary keys (`[`, `]`, `Shift+[`, `Shift+]` of `useAnnotationKeyboardControls` and `<KeyboardShortcuts annotations />`) follow the rules of an edge drag; their upper limit is still the end of the audio. With link endpoints on, a key used to move an edge over a squeezed neighbour or over a neighbour it did not touch; it now stops there, as a drag does. An edge within 10 ms of its neighbour's edge now meets it exactly, as a drag has done since the linked-edges fix.
