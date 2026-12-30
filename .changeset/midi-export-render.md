---
'@waveform-playlist/playout': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

WAV export renders MIDI tracks (#759).

- React: `useExportWav()` and `ExportWavButton` render MIDI tracks, which they left out before, with the voices that play them: the SoundFont given to `useToneAdapter({ soundFontCache })`, else the built-in synths. An export button of your own needs no option for it. A file with MIDI runs on until its last note has faded out.
- `<daw-editor>`'s `exportAudio()` renders them in the same way, on an adapter that renders MIDI.
- `@waveform-playlist/playout`: `MidiToneTrack` and `SoundFontToneTrack` take `preFaderDestination`: the destination is then the input of a mix of the caller's, and the track's own volume, pan and mute are left out. Both keep the audio context they were made on, so SoundFont notes are no longer lost, in the file or in playback, while an export is being built. A note that Tone 15.1 fires twice in an offline render sounds once.
