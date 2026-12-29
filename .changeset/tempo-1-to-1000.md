---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@dawcore/transport': patch
'@dawcore/midi': patch
'@dawcore/components': patch
---

**Breaking: a tempo is a number from 1 to 1000 bpm.** It was any finite number above 0, and one near 0 or near the largest number threw errors while an annotation was dragged or a clip was snapped. One rule in core: `isValidTempo(bpm)`, and the new `tempoProblem(bpm)` for the reason. `engine.setTempo()`, `new EditorEngine({ bpm })`, `arrangement.setMusicalTime()` and `createClipFromBeats()` throw a `RangeError` for a tempo out of range, the native transport an `Error`; `<daw-editor bpm>` ignores it with a warning, and `MediaElementProvider`'s `musicalTime` is drawn as 120 bpm in 4/4 with one in development. A tempo out of range in a MIDI file is left out with a warning, and the rest of the file loads.

A snap to a musical line takes the later of two lines that are equally near, however the position was rounded. At some tempos (100 bpm, for one) the React editor went to the earlier one.

Peer range: `@waveform-playlist/engine` asks for `@waveform-playlist/core` `>=15.0.0-next.55`.
