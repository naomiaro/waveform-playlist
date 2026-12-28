---
'@waveform-playlist/engine': minor
'@dawcore/components': patch
---

A track whose clips a tempo change made overlap can be edited again (#1343). A tempo change moves the starts of clips on a track placed by beats and not their lengths, so they can come to overlap without an edit, and every `updateTrack()` and `addClip()` of such a track was refused: `removeClip()` threw, and a recorded take was lost. Now an edit is refused only for an overlap it adds. A clip can be removed, changed or added in a free place, a take is saved, and an undo brings back what was there. A track given to `setTracks()` or `addTrack()` with clips that overlap is still refused.

The engine exports the rule as `findAddedClipOverlap(clips, before)`: the first two clips that overlap where the track's clips until now, `before`, did not. `<daw-editor>` uses it for `addClip()`, `updateClip()`, a clip element's properties and a clip element moved into another track.

A move or a trim stops at every earlier clip of the track, also a long one that reaches past the clip next to it; it could be dropped onto that one after a tempo change.
