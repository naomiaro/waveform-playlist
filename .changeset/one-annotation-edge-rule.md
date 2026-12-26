---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

An annotation edge drag ends when the app changes the times (`start`, `end`, `startTick` or `endTick`) of the annotation being dragged, in the React editor and in `<daw-editor>`. The app's times stay, and a neighbour the drag had moved goes back to where it was, or stays where the drag had it when the app's times cover that place (in React without a preview; with one the store still has the neighbour there and refuses such times, as before). Before, the drag went on and its next move, its release or its cancel wrote over the app's times. A change to another annotation or to a text does not end a drag, and neither does what a store's `beforeChange` makes of a move.

An edge drag goes on when another annotation gets a new id or is removed, a neighbour it carries included, in both editors. Before, `<daw-editor>` cancelled the drag, and the React editor lost the renamed neighbour: the release with a preview changed nothing, and without one Escape left the neighbour moved. A new id of the dragged annotation cancels the drag in both, and the edges go back; the React editor without a preview left them moved. When the app removes the dragged annotation, a neighbour the drag had moved goes back in both; the React editor without a preview left it moved, and did so when the hook got another store or its component unmounted. In `<daw-editor>` a carried neighbour that moves to another track arrives with its edge from before the drag, as before, and what the page adds or sets during a drag is not refused because of a move that is not released.

`<daw-editor>`: a boundary key, `moveStartBoundary()` and `moveEndBoundary()` move a tick-based edge by at least one tick. Before, a step of less than half a tick did nothing (10 ms at 24 ticks per beat and 120 bpm).

React, under `WebAudioProvider`: an engine that leaves during an edge drag (a new `createAdapter`, the provider unmounting) cancels the drag and the edges go back, as in `<daw-editor>`.

New in core, the rule both editors use for the keys and the drag: `moveAnnotationEdge`, `startAnnotationEdgeDrag`, `moveAnnotationEdgeDrag`, `storedAnnotationEdgeDrag`, `renamedAnnotationEdgeDrag`, `annotationsDuringEdgeDrag` and `annotationsBeforeEdgeDrag`, with the types `AnnotationTempo`, `AnnotationEdge`, `AnnotationEdgeMove`, `AnnotationEdgeDrag` and `AnnotationEdgeDragMove`. `@dawcore/components` needs core 15.0.0-next.41 for it.
