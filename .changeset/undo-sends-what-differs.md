---
'@waveform-playlist/engine': patch
---

An Undo or Redo that brings a track back or takes one away leaves the other tracks alone.

- The engine calls the adapter's `addTrack` for a track that came back and `removeTrack` for one that went, and `updateTrack` for one that stayed and differs. It sent every track with `setTracks`, which stopped and built all of them again: during a play there was a gap, and what sounded of a track with effects was silent for 20 to 35 ms. An aborted transaction is the same. An adapter without `addTrack` or `removeTrack` still gets one `setTracks`.
- A track that is given a new id (`updateTrack(id, track)`) reaches the adapter the same way: added under the new id, removed under the old one.
- When the solo passes to another track in such an Undo, the tracks that are not soloed are not heard in between.
