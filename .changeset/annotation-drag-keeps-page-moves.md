---
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`<daw-editor>`: a cancelled annotation edge drag (Escape, or a page change that cancels it), and one whose pointer is back where it pressed, leaves a linked neighbour's edge that the page set during the drag where the page set it, as the React editor does. Before, the neighbour went back to its place at the start of the drag.

`useAnnotationDragHandlers`: of a neighbour the app changed on one side only during the drag, the other side stays the drag's. Before, the drag let the whole neighbour go, and a release could then be refused with a warning because the two overlapped. Without `preview`, Escape also puts a neighbour the app had moved before the drag reached it back where the app put it, not where it was at the start of the drag.
