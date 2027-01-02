---
'@waveform-playlist/engine': patch
'@waveform-playlist/playout': patch
'@dawcore/react': patch
---

An Undo, a Redo and `setTracks()` leave the tracks alone that do not change.

- After an Undo or Redo that brings a track back or takes one away, the engine calls the adapter's `addTrack` for a track that came back and `removeTrack` for one that went, and `updateTrack` for one that stayed and differs. It sent every track with `setTracks`, which stopped and built all of them again: during a play there was a gap, and what sounded of a track with effects was silent for 20 to 35 ms. An aborted transaction is the same. An adapter without `addTrack` or `removeTrack` still gets one `setTracks`.
- A track that is given a new id (`updateTrack(id, track)`) reaches the adapter the same way: added under the new id, removed under the old one.
- `setTracks()` of an arrangement or an engine does the same: `addTrack` for a new track, `updateTrack` for one that differs, `removeTrack` for one that is left out, and nothing for one that plays the same. Tracks are compared by what they say, so copies count as the same, and so does a note list or a fade that was changed in place: give a new one. During a play the tracks that stay play on with their effects, also when an app calls it at every frame. It was one `setTracks` of the adapter, which built every track again. It still is when no track stays, and for an adapter without one of the three methods.
- So `setTracks()` with the same tracks no longer makes the Tone.js adapter ask `trackEffects` again. For other effects on a track that stays, remove it and add it again (it is then no longer selected), or make a new adapter.
- When the solo passes to another track in such a change, the tracks that are not soloed are not heard in between.
