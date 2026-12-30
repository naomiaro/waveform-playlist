---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@dawcore/midi': patch
'@dawcore/components': patch
---

A MIDI clip can load its notes from a file, and a page can declare a whole MIDI file.

**`@dawcore/components`:** `<daw-midi-clip src="/song.mid" midi-track="1">` plays one track of a MIDI file. Without `midi-track` it plays the first, with a warning that lists the tracks when there are several. `<daw-track kind="midi" src>`, `addClip(trackId, { src, midiTrack })` and `addTrack({ kind: 'midi', clips: [{ src }] })` do the same. A `src` on a MIDI clip was refused or ignored before.

New element `<daw-midi-file src start musical-time>`: every track of a file, where the element is among the `<daw-track>` elements. Properties `trackIds` and `retry()`, events `daw-midi-file-ready` and `daw-midi-file-error`. Both need `@dawcore/midi`.

An arrangement set on `editor.arrangement` by a listener, while several `<daw-track>` elements entered, was given the tracks that had not entered yet. They now wait until the editor plays its own arrangement again.

**`@waveform-playlist/engine` and `@waveform-playlist/browser`:** `createArrangement()` and `useCreateArrangement()` take `loadMidiSource`, which loads the clips `{ kind: 'midi', id, src, midiTrack }`. New types `LoadMidiSource`, `MidiSource` and `MidiSourceTrack`.

**`@dawcore/midi`:** new `loadMidiSource`, the function for that option.

`addMidiTracks()`, `takeMidiTempos()`, `editor.loadMidi()` and `<daw-midi-file>` warn in the console when the file sets a tempo where a song with tracks has another and no `musicalTime` (`musical-time`) was given. `'region'` takes the file's where it plays, `'replace'` for the whole song; `'ifUnset'` or `'keep'` keeps the song's without the warning.

**Breaking (core):** `LoadingClip` is a union of `LoadingAudioClip`, which it was, and `LoadingMidiClip`. An interface cannot extend it any more. New `isLoadingMidiClip`. `clipKind()` answers `'midi'` for a loading MIDI clip and takes a whole clip, no longer any object with `midiNotes`. A track of an arrangement can hold either kind, so `getTracks()` and `useArrangementTracks()` can return both.

Peer ranges: `@waveform-playlist/engine` asks for `@waveform-playlist/core` `>=15.0.0-next.57`, and `@dawcore/components` for that, `@waveform-playlist/engine` `>=16.0.0-next.31` and `@dawcore/midi` `>=0.0.8-next.58`.
