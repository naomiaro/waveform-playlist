---
'@waveform-playlist/engine': patch
---

`Arrangement.removeClip(trackId, clipId, { undoable: false })` takes the clip out of every track of every saved state, by its id (#1233). It stripped the clip only from states where it sat in the named track, so a clip moved to another track before came back through Undo (on the track it came from) or Redo (on the track it went to). In `<daw-editor>` that was a `<daw-clip>` the page removed after it had been moved to another `<daw-track>`. The call still changes nothing when the named track holds the clip in no state, and when the current state holds the clip on another track it goes from there too, announced as an update of that track.
