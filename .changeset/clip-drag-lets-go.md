---
'@dawcore/react': patch
---

A move or a trim of a clip lets go of undo and of its preview when dnd-kit ends the drag, also when the end never reaches `onDragEnd` of `useClipDragHandlers()`. Undo and redo stayed off after a drag that a listener of the app cancelled as it started, after a release at which a `useDragDropMonitor` handler of the app threw, and after one that the app's own `onDragEnd` did not hand on; in the last two a trim's preview stayed drawn too. Now such a drag changes nothing and undo works, under `ClipInteractionProvider` and under a `DragDropProvider` of the app's own. A clip whose drag is cancelled as it starts is no longer selected by it.

The edge of an annotation (`<WaveformAnnotationBoxes>`, `useAnnotationDragHandlers()`) goes back when a handler of the app throws at the release, where it stayed at its dragged place, and a drag of it that is cancelled as it starts no longer takes the next Escape.
