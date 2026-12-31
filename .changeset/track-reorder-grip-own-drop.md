---
'@dawcore/react': minor
---

A track's reorder grip (`<TrackReorderGrip />`, `useTrackReorderHandle()`) carries out its own drag, so it works under any `DragDropProvider`, as the grip of `<daw-editor>` needs nothing around it. Under a provider of an app's own the release left the tracks as they were: `ClipInteractionProvider` did the reorder. Now the handle does all of it under either: the drag selects the track, undo and redo do nothing until it ends, another order of the tracks meanwhile (a track added or removed, a reorder from code) cancels it, and the drop reorders the tracks as one undo step. Under `ClipInteractionProvider` nothing changes.

An app that reorders the tracks in an `onDragEnd` of its own can delete that code. Until it does, its reorder stands and is the only one, where it changes the order before it returns.
