---
'@dawcore/react': major
---

A track's reorder grip (`<TrackReorderGrip />`, `useTrackReorderHandle()`) carries out its own drag, so it works under any `DragDropProvider`, as the grip of `<daw-editor>` needs nothing around it. Under a provider of an app's own the release left the tracks as they were: `ClipInteractionProvider` did the reorder. Now the handle does all of it under either: the drag selects the track, undo and redo do nothing until it ends, another order of the tracks meanwhile (a track added or removed, a reorder from code) cancels it, and the drop reorders the tracks as one undo step. Under `ClipInteractionProvider` the grip works as it did.

**Breaking, for an app that reorders the tracks in a drag handler of its own** (of its own `DragDropProvider`, or of `useDragDropMonitor`, also below `ClipInteractionProvider`): delete that code. One that reads `source.sortable` throws, since the grip is no dnd-kit sortable any more; in `useDragDropMonitor` that cancels the drag, and dnd-kit starts no other under that provider. One that has changed the order when it returns keeps its order, and the grip adds no reorder. One that leaves the tracks as they were can no longer do so at the drop: refuse the drag before it starts, with `event.preventDefault()` in `onBeforeDragStart`.
