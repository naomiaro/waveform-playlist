---
'@dawcore/midi': patch
'@dawcore/components': patch
---

A MIDI file can give a song its tempo only where it plays: `musicalTime: 'region'` in `addMidiTracks()`, `takeMidiTempos()` and `editor.loadMidi()`, `musical-time="region"` on `<daw-midi-file>`. The song's own tempo comes back at the end of the bar the file's last note ends in. The file's time signatures go along when it starts on a bar line of the song and the song's later ones stay on theirs.

`loadMidiTracks()` and `editor.loadMidi()` give `musicalTime` in quarter notes from the beginning of the file, whatever the start: until now its changes were moved along with the clips, and time signatures that a start took off the bar line were lost. `takeMidiTempos(arrangement, loaded, options)` takes the loaded file in place of its `musicalTime`.

A file with no notes has no clip that says where it starts: its tempos and time signatures count from the beginning of the song, also with a start.

In a song that keeps its own tempo and takes the time signatures of a file, those after the first are on the bars of the notes with a start too.

`@dawcore/components` asks for `@dawcore/midi` `>=0.0.8-next.58`.
