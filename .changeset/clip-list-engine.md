---
'@waveform-playlist/engine': minor
---

`createClipEditing(host)` moves and trims a clip by a key, a button or a typed time, with the limits of a drag (#1113). A held key is one undo step, made when it is released; `ClipEditingHost.follow` tells the editor to keep its clip in view. `clipRows(tracks)` and `clipFacts(tracks, clipId, untitled)` give the clips as the list and the panel of both editors read them. The peer range on core starts at 15.0.0-next.42.
