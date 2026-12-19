---
'@waveform-playlist/playout': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

WAV export renders MIDI tracks (#759).

- React: `useExportWav()` and `ExportWavButton` render MIDI tracks, which they left out before, with the voices that play them: the SoundFont given to `useToneAdapter({ soundFontCache })`, else the built-in synths. The export reads the SoundFont from the provider's adapter, so an export button of your own needs no option for it. A file with MIDI runs on until its last note has faded out.
- `@waveform-playlist/playout`: the Tone adapter has a `soundFontCache` getter; `midiTrackParts` and `midiRingEnd` are exported; `MidiToneTrack` and `SoundFontToneTrack` take `preFaderDestination`. Both keep the audio context they were made on, so SoundFont notes are no longer lost, in the file or in playback, while an export is being built. A note that Tone 15.1 fires twice in an offline render sounds once.
- `<daw-editor>`'s `exportAudio()` still does not render MIDI tracks; it now logs a warning for each audible one with a clip of notes that overlaps the exported range.
