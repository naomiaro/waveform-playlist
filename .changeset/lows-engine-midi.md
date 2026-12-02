---
'@waveform-playlist/engine': patch
'@waveform-playlist/core': patch
'@dawcore/midi': patch
---

Small fixes from the tracker of minor findings (#934).

- `@waveform-playlist/engine`: `arrangement.removeTrack(id, { undoable: false })` of an id that no state holds changes nothing. Until now it ended an open mixer gesture, so the next change of a fader drag made a second undo step. `removeClip` with the option, and `removeTrack` without it, already left the gesture alone.
- `@waveform-playlist/engine`: `removeClip(…, { undoable: false })` and `removeTrack(…, { undoable: false })` no longer leave an undo or redo step that does nothing after an earlier such removal inside a transaction that was then aborted (the step equalled the state next to it in content, held in another object).
- `@dawcore/midi`: `loadMidiTracks` checks its `signal` after a `File` or `Blob` has been read and before the bytes are parsed. An abort during the read of a file that is not MIDI rejects with the signal's reason, as documented; until now it rejected with the parser's error.
- `@waveform-playlist/core`: a comment was re-wrapped; nothing a consumer can observe changed.
