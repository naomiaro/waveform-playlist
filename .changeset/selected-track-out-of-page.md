---
'@waveform-playlist/core': minor
'@dawcore/components': patch
---

A selected track that goes while `<daw-editor>` is out of the page is not selected when the editor is back, as in the React editor (#1039): removed, taken away by an undo, given a new id or dropped by `setTracks()`. It stayed selected until a new adapter built an engine. A track that is back before the editor is stays selected.

An id whose track `setTracks()` dropped while the editor was in the page is kept through a disconnect, a move within the page and a new adapter, for when the track comes back. Each of them cleared it.

When that track comes back through the arrangement's `addTrack()`, as another track given its id or by a Redo, the engine has it selected again, as in the React editor; the engine's `selectedTrackId` stayed `null`.

A use of a control in a custom controls row that selects once its event is over does so also when its handler took the editor out of the page, as in the React editor.

A selected track whose entry ends before it has entered is not selected any more: refused by the arrangement, its `addTrack()` signal aborted, or the engine build failed.

New in core: `selectedTrackAfterAbsence(selected, hadTrack, hasTrack)`, the rule both editors use. `@dawcore/components` needs core 15.0.0-next.38 for it.

The effects chains are connected again after an app's own subscriber answers the removal of one track with a `setTracks()` that leaves out the selected one: the editor connected them too early, before the adapter had rebuilt its tracks, when the app had subscribed to the arrangement before giving it to the editor.
