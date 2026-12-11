---
'@waveform-playlist/ui-components': patch
---

`PianoRollChannel` and `SmartChannel` take `midiNotes` as a `readonly MidiNoteData[]`, so a clip's notes, now read-only in `@waveform-playlist/core` (#846), can be passed to them.
