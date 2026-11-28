---
'@waveform-playlist/core': patch
'@waveform-playlist/browser': patch
---

Annotations: a neighbour is a hard stop for an annotation edge dragged into it. Without link endpoints, the dragged edge stops at the neighbour's edge and the neighbour does not move. Before, the neighbour's edge was set to the dragged edge with no limit, so it could be left with its start after its end, and the dragged annotation could cover the annotations after it. With link endpoints on, a neighbour it does not touch stops it the same way, as before; in the React drag, the keys and dawcore's boundary methods, the next move then carries the neighbour, since the two edges touch (as the React drag has done since #747).

Link endpoints: a dragged edge that carries its touching neighbour's edge now stops where the neighbour reaches its minimum duration (0.1 s, or the tick minimum). Before, the neighbour stopped there and the dragged edge went on, so the two annotations overlapped; dragged far enough, one annotation covered its neighbour and the next. A neighbour that is already shorter than the minimum does not let the shared edge move into it; moved the other way, the edge takes the neighbour's edge along (before, a move smaller than what the neighbour lacked of the minimum set the neighbour's edge to its minimum, past the dragged edge).

The annotations after the neighbour are never moved. Two loops meant to carry a change along them are removed: the unlinked one never changed a value on a list without overlaps, and the linked one only pulled back the start of an annotation shorter than the minimum, into the one before it when they touched. A list whose annotations overlap, or are out of time order, is invalid data, and the function makes no promise about it.

The same holds for the dawcore annotation track (`<daw-annotation-track>`, with or without `link-endpoints`), whose drag and boundary methods call the same function (`updateAnnotationBoundaries`).

core: `updateAnnotationBoundaries` never gives a start below 0. A dragged start used to be clamped to 0 before the minimum duration, so an annotation shorter than the minimum near 0 got a negative start.

browser: the boundary keys (`[`, `]`, `Shift+[`, `Shift+]` of `useAnnotationKeyboardControls` and `<KeyboardShortcuts annotations />`) follow the rules of an edge drag; their upper limit is still the end of the audio. A key used to move an edge over a neighbour: with link endpoints on, over a squeezed neighbour or one it did not touch; without, it pushed the neighbour's edge. It now stops there, as a drag does. An edge within 10 ms of its neighbour's edge now meets it exactly with link endpoints on, as a drag has done since the linked-edges fix.
