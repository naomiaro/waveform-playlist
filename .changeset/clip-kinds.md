---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/playout': patch
'@dawcore/components': patch
'@dawcore/midi': patch
'@dawcore/transport': patch
---

An audio clip and a MIDI clip are two types, and two elements in `<daw-editor>` (#1126).

**Breaking (core, engine, browser):** `AudioClip` has no `midiNotes`, `midiChannel` or `midiProgram`. A MIDI clip is a `MidiClip`, and a track's clips are `TrackClip`, either of the two (`ClipTrack.clips`, `ArrangementTrack.clips`, the arrangement's `getTracks()` and `addClip()`, `splitClip`, `carveClipRange`). `clip.midiNotes != null` (`isMidiClip`) tells them apart. `createMidiClip` makes a MIDI clip (a `startTick` needs its `start` in seconds beside it, else a `TypeError`); `createClipFromSeconds` and `createClipFromTicks` throw a `TypeError` for `midiNotes`.

**Breaking:** a MIDI clip has no `gain`, `fadeIn` or `fadeOut`. The arrangement does not keep one given from plain JavaScript. Set the track's volume, or the velocity of the notes.

New in core: `createMidiClip`, `CreateMidiClipOptions`, `validMidiNotes` (leaves out notes that cannot be played, with a warning), `midiSourceSeconds`, `isMidiClip`, `MidiClip`, `TrackClip`, `ClipOfKind` (what `splitClip` and `carveClipRange` return: clips of the kind they are given).

`@dawcore/midi`: the clips of `loadMidiTracks` have a source that spans the notes, the clip and at least 1 s, so one loaded with a `duration` can be trimmed out again to its last note.

**`@dawcore/components`, breaking:** `<daw-clip>` is now `<daw-audio-clip>`, or `<daw-midi-clip>` in a `<daw-track kind="midi">` (`DawAudioClipElement`, `DawMidiClipElement`). A `<daw-clip>` left in a page adds no clip and is warned about once per editor, in production builds too. `addTrack` and `addClip` take an `AudioClipConfig` or a `MidiClipConfig`, as the track's kind asks, and refuse a field of the other kind with an error that names it; `updateClip` with one changes nothing and warns. `addClip` takes MIDI clips. `editor.tracks` lists a clip with the fields of its kind only. A clip's messages name its file without the URL's query string.

The peer ranges on `@waveform-playlist/core` are now `>=15.0.0-next.50 <16.0.0-0` (engine, components) and on `@waveform-playlist/engine` `>=16.0.0-next.24 <17.0.0-0` (components).
