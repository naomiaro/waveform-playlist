---
'@dawcore/components': patch
---

The notes the editor hands out are `readonly MidiNoteData[]`: `<daw-clip>`'s and `<daw-piano-roll>`'s `midiNotes` and the `midiNotes` of a clip in `editor.tracks` (#846). `addTrack({ midi: { notes } })`, `updateClip(…, { midiNotes })` and a `midiNotes` set take read-only arrays. With `@waveform-playlist/core`'s read-only track types, the fields of a `SpectrogramConfig` and of the arrangement's tracks and clips are read-only too. Nothing changes at run time. See "Upgrading" in the README.
