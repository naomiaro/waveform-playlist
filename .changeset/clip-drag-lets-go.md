---
'@dawcore/react': patch
---

A move or a trim of a clip lets go of undo and of its preview when dnd-kit ends the drag, also when the end never reaches `onDragEnd` of `useClipDragHandlers()`. Undo and redo stayed off after a drag that a listener of the app, called before the library's, cancelled as it started, after a release at which a `useDragDropMonitor` handler of the app threw before the library's handler, and after one that the app's own `onDragEnd` did not hand on; in the last two a trim's preview stayed drawn too. Now such a drag changes nothing and undo works, under `ClipInteractionProvider` and under a `DragDropProvider` of the app's own. A clip is no longer selected by a drag that is cancelled as it starts; a press on it still selects it.

The edge of an annotation (`<WaveformAnnotationBoxes>`, `useAnnotationDragHandlers()`) follows the same rule: its preview ends at the release, and it goes back when a handler of the app throws before the library's or the app's own `onDragEnd` does not call it (without a `preview` the moves are in the app's list already, and in that last case the edge stays where it was dragged to). A drag of it that is cancelled as it starts no longer takes the next Escape.

An app may call `onDragEnd` of either hook later, after a dialog for example: it commits the release its event names, once, at whatever zoom there is by then, until the next drag is released; one that is cancelled does not count. It acted on whichever drag was under way, and a move read the pixels of the release at the zoom of the call. A call for any other drag changes nothing now, and warns in development. In a provider of an app's own that hands every event to both hooks, the release of an annotation's edge no longer prints that a move was dropped.
