---
'@waveform-playlist/core': minor
'@dawcore/components': patch
---

A selected track that goes while `<daw-editor>` is out of the page is not selected when the editor is back, as in the React editor (#1039): removed, taken away by an undo, given a new id or dropped by `setTracks()`. It stayed selected until a new adapter built an engine. A track that is back before the editor is stays selected.

An id whose track `setTracks()` dropped while the editor was in the page is kept through a disconnect, a move within the page and a new adapter, for when the track comes back. Each of them cleared it.

A selected track that the arrangement refuses at its entry is not selected any more, with an engine as without one.

New in core: `selectedTrackAfterAbsence(selected, hadTrack, hasTrack)`, the rule both editors use. `@dawcore/components` needs core 15.0.0-next.37 for it.
