---
'@waveform-playlist/ui-components': major
---

`PianoRollChannelProps.midiNotes` and `SmartChannelProps.midiNotes` are `readonly MidiNoteData[]` (#846). Passing a clip's notes, now read-only in `@waveform-playlist/core`, compiles; code that reads the prop from these types and writes to the array (`props.midiNotes.sort(…)`) copies it first.
