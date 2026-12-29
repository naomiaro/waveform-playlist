---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': major
'@waveform-playlist/playout': major
'@dawcore/components': patch
'@dawcore/midi': patch
---

MIDI notes are in quarter notes, and a MIDI clip keeps its beats (#1234).

**Breaking (core, engine, browser, playout, `@dawcore/midi`, `@dawcore/components`):** a `MidiNoteData` has `startBeat` and `durationBeats` in place of `time` and `duration`, in quarter notes from where the notes of its clip begin. How long a note sounds follows from the tempos of the song. Notes in seconds from plain JavaScript are left out, with one warning.

**A MIDI clip is held in beats:** `startBeat`, `durationBeats` and `offsetBeats` say where it is, and its seconds are worked out from them. A tempo change, or a move to another tempo, keeps its beats and gives it another length in seconds, also in the undo history. A right trim can go on past the last note. `createMidiClip` takes each time in seconds or in beats, and returns a `NewMidiClip`: the arrangement fills in the times that are missing when the clip enters.

**Breaking (`@dawcore/midi`):** `loadMidiTracks` resolves to `{ tracks, musicalTime, durationBeats, name }`. The new `addMidiTracks(arrangement, loaded, options)` adds the tracks. A song with no tracks takes the tempos and the time signatures of the file that it has not set; `musicalTime: 'replace'` takes both in any song, `'region'` only where the file plays, `'keep'` neither. `takeMidiTempos(arrangement, loaded, options)` is that half alone. `parseMidiFile` and `parseMidiUrl` return `musicalTime` in place of `bpm` and `timeSignature`, and `durationBeats` in place of `duration`.

**Breaking (`@dawcore/components`):** `editor.loadMidi()` gives an editor with no tracks the tempos and time signatures of the file that it has not set (`bpm` 120 and 4/4 count as set), takes the same option `musicalTime`, and resolves to `{ trackIds, musicalTime, durationBeats, name }`. `<daw-piano-roll>` takes `pixelAtBeat` in place of `samplesPerPixel`, `sampleRate` and `clipOffsetSeconds`.

**A tempo change can be an undo step:** `arrangement.setMusicalTime(time, { undoable: true })`. `canUndo` and `canRedo` are `false` while the song plays or records and the next step would bring back another tempo. It is announced as `'tempoChange'`, a new `ArrangementEditKind` (**breaking** for a table of all of them). A MIDI file the user loads makes two steps, the tempos and then the tracks. An undo or an abort that brings back another tempo is one `'recompute'` for `subscribe()`; that of an abort also has the tracks and the mix.

**Breaking (engine):** `constrainClipDrag`, `constrainBoundaryTrim`, `splitClip` and `canSplitAt` take the song's tempo last: `songTempoOf(arrangement)`, which is new.

**Breaking (browser):** `ClipCollisionModifier` takes `arrangement` in place of `tracks`. The move of a MIDI clip is drawn at the length it will have at the drop; an app with its own `DragDropProvider` passes `onDragMove` on with both of its arguments.

**Breaking (ui-components):** `SmartChannel` and `PianoRollChannel` take `pixelAtBeat` in place of `sampleRate` and `clipOffsetSeconds` (and `samplesPerPixel` on the second). `ClipPeaks.pixelAtBeat` has it. New: `<Clip drawsOwnMove>`.

New in browser: `useMusicalTime(arrangement)`. New in core: `NewMidiClip`, `NewTrack`, `CreateNewTrackOptions`, `beatPixels`, `PixelAtBeat`, `NotesPlace`, `timedNotes`, `TimedNote`, `clipAndNotesBeat`, `secondsAtBeat`, `midiNotesEndBeat`, `assertMidiClipBeats`. New in the engine: `midiClipAt`, `timesAfterMove`, `timesAfterTrim`, `ClipTimes`, `playStateChanged`, `SetMusicalTimeOptions`. New in `@dawcore/midi`: `addMidiTracks`, `takeMidiTempos`, `LoadedMidi`, `AddMidiTracksOptions`, `MidiMusicalTimeChoice`, `MidiArrangement`.

Peer ranges: `@waveform-playlist/engine` asks for `@waveform-playlist/core` `>=15.0.0-next.53`, and `@dawcore/components` for core `>=15.0.0-next.53`, engine `>=16.0.0-next.27` and `@dawcore/midi` `>=0.0.8-next.53`; `@waveform-playlist/playout` for engine `>=16.0.0-next.27`.
