---
'@waveform-playlist/engine': minor
'@waveform-playlist/playout': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

The playout adapter renders the MIDI of an export, for both editors (#759).

- `@waveform-playlist/engine`: `PlayoutAdapter` has an optional `prepareMidiRender(track)`, which returns a `MidiRender`: when the last note has faded out, and the notes of a stretch of the timeline as an `AudioBuffer`. Without it an export leaves MIDI tracks out, with a warning for each. `prepareExportMidi` and `warnMidiLeftOut` are what the two editors' exports call; it mixes one MIDI track at a time, so the memory an export takes does not grow with their number.
- `@waveform-playlist/playout`: the adapter of `createToneAdapter()` has `prepareMidiRender()`: the voices that play the track when the export starts. `createExportOfflineContext` is exported for browser's renderer.
- `@waveform-playlist/browser`: `useExportWav()` and `ExportWavButton` use it. An export started while the engine is being built waits for it. With an adapter that does not render MIDI, or none (outside `WebAudioProvider`), MIDI tracks are left out of the file, with a warning.
- `@dawcore/components`: `editor.exportAudio()` renders MIDI tracks. It needs an engine with `prepareExportMidi`, which its peer range asks for.
