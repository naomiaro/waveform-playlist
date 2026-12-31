---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@dawcore/react': major
---

A track that is dragged to another place follows the page: when the page or the editor scrolls during the drag, the place it would be dropped at and the preview change with it, also while the pointer is held still. Both editors use one rule for the place, new in `@waveform-playlist/core`: the dragged track takes the place of the furthest row whose middle the pointer has reached (`trackDropIndex`, and the layout of the preview, `applyTrackOrderPreview` and `computeTrackLayout`). `@dawcore/components` needs that version of core.

In `@dawcore/react` a track can therefore drop at another place than before when the rows are not all of one height: the place was the one dnd-kit's collision of the dragged panel with the others gave. A quick drag reorders the tracks (one made of a single pointer move left them as they were), a track dragged past another in one or two jumps no longer goes back, a track whose panel has no grip is a place like any other, and the panels stay in the order of the tracks in the DOM when a track is removed during the drag. On Escape the other panels slide back together with their waveforms. A reorder handle that leaves the page during its drag cancels it, as in `<daw-editor>`: the release moved the track. The grip keeps the focus after a drop lower down under React's `StrictMode` too. With two views of the tracks under one provider, the grips of both drag: those of the first view started no drag. Two reorder handles in one panel both work too, and no longer warn. A view that React hides during a drag takes no focus when it is shown again. A page that removes `ClipInteractionProvider`, or the annotation boxes, during a drag no longer gets React errors in the console in development (`useInsertionEffect must not schedule updates`, `flushSync was called from inside a lifecycle method`).

**Breaking, under a `DragDropProvider` of an app's own:** the source of a track drag is no longer a dnd-kit sortable. A handler that reads `source.sortable.index` throws. The source has no `type` (it was `'track'`), its id has an ending of its own (find the track by `source.data.trackId`), and a grip is no drop target, so `operation.target` is never another track.

In `<daw-editor>` the dragged row stays under the pointer during a scroll, a row that changes its height during the drag no longer leaves the preview out of step, and under a `zoom` or a `transform: scale` around the editor the dragged row follows the pointer and the preview shows the rows where the drop puts them. The place of a grip outside its row is worked out from the middle of the row, as before (core's `trackDragAnchorOffset`, for `<daw-editor>` only).

`@waveform-playlist/core` also has `drawnScaleY(element)`: how many pixels of the viewport a CSS pixel of an element is, for a box that is not rotated.
