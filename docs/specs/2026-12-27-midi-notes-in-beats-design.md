# The notes and the length of a MIDI clip follow the tempo (part 1c of #1234)

Working document: removed from the branch before the merge. "Read" is read in the source at f2565da72, "run" was run against it with a probe outside the repository. Nothing of the new behaviour exists yet. Reviewed once (2026-12-27); the maintainer answered its questions the same day.

## Decided (maintainer, 2026-12-26 and 2026-12-27)

1. A note stores beats only: `startBeat` and `durationBeats`, in quarter notes from the start of the clip's notes. `time` and `duration` go.
2. A MIDI clip's window is ticks, whole numbers beside `startTick`: `durationTicks` and `offsetTicks`. Its `duration` and `offset` in seconds stay readable and are worked out from the tempo. One given in seconds alone gets its ticks when it enters the song. (`sourceDurationTicks` was in this ruling and went with number 6.)
3. Audio clips stay in seconds.
4. A MIDI file gives the song all its tempos and time signatures only when the song has no tracks and no tempo set. Otherwise the file follows the song. `<daw-editor>`'s `loadMidi()` does it itself; in React the list is returned beside the tracks and a shared helper applies the same rule.
5. Replaced by the timebase of a track (rulings 16 to 18, below).
6. The right edge of a MIDI clip is free up to the next clip, in both editors. The notes are no source that ends: `sourceDuration` is worked out from the notes and the window, and limits nothing.
7. A MIDI clip that enters without a length ends where its last note ends, and is at least one quarter note long.
8. A tempo list says its resolution: `setMusicalTime({ ppqn, tempos, meters })`. Left out, it is the engine's, as now. `arrangement.musicalTime` gives it once it is known.
9. A file's time signatures that the song cannot use are left out, all of them, with a warning that names the first bad one; tracks and tempos load.
10. A load with a start time above 0 into an empty song moves the file's tempos and time signatures with the notes; the first tempo also covers the gap.
11. Undo of a load that set the tempos puts back the tempos and time signatures from before it, and redo sets them again. Such an undo or redo needs the song at rest.
12. The loaders return `musicalTime` (`{ ppqn, tempos, meters }`) and `durationBeats`; `bpm`, `timeSignature` and `duration` in seconds go from `ParsedMidi`, `ParsedMidiTrack` and `MidiLoadResult`.
13. `loadMidiTracks()` returns `{ tracks, musicalTime }`, and `addMidiTracks(arrangement, loaded)` applies rule 4 and adds the tracks as one undo step. `<daw-editor>` uses the same function.
14. What `createMidiClip` and the loaders make is a type of its own, `NewMidiClip`, whose times may be missing.
15. The notes are drawn in ppqn: a drawing part takes beats and the view's mapping of beats to pixels, not seconds.
16. A track has a timebase, `track.timebase: 'seconds' | 'ticks'`. Only that one places its clips. A clip moved to a track with the other timebase keeps its place at that moment and follows the new track from then on.
17. A track with no timebase of its own: MIDI is in ticks. Audio follows what the editor draws evenly: even time gives seconds, even bars give ticks.
18. In ticks only ticks count, for held clips, new clips and copies alike: a `start` changed alone is ignored, with a development warning that says to set `startTick`. `moveClip(id, seconds)` still works.

## Owners

| State                                  | Stored where                                    | Who writes it                                               | Owner                  | How others change it                                                                                                             |
| -------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Notes, in beats                        | `clip.midiNotes`                                | the app, a loader, `<daw-midi-clip>`                        | the arrangement's clip | `updateTrack`, `editor.updateClip()`, the element's `midiNotes`                                                                  |
| Window of a MIDI clip, in three places | the clip's record in `ClipPlaces` (below)       | the arrangement: entry, move, trim, split                   | the arrangement        | `moveClip`, `trimClip`, `splitClip`, `updateTrack`, `<daw-midi-clip>` attributes, `editor.updateClip()`, a typed start or length |
| Its ticks                              | `startTick`, `durationTicks`, `offsetTicks`     | the arrangement, from the record, at the ppqn of now        | none: a projection     | given on a clip that enters, they are what the record is made from                                                               |
| Its seconds                            | `start`, `duration`, `offset`, `sourceDuration` | the arrangement, from the record and the tempo              | none: a projection     | given on a clip that enters without ticks, they are what the record is made from                                                 |
| Length of a MIDI clip's source         | nowhere                                         | worked out from the notes and the window (`sourceDuration`) | none: a projection     | not at all                                                                                                                       |
| Tempos and time signatures             | the arrangement's `KeptTime`                    | `setMusicalTime`, a load, undo and redo of a load           | the arrangement        | `setMusicalTime`, `editor.bpm`, `engine.setTempo()`                                                                              |
| A note's seconds                       | nowhere                                         | worked out by who plays or draws it                         | none: a projection     | not at all                                                                                                                       |

### The record

For every MIDI clip, at all times, the arrangement keeps one record of three places: where the notes begin, the start and the end. Each is a count and the ppqn it is counted in, as `ClipPlaces.placedOn` (`CountedTick`) is today for the start alone, and is never rounded again. This replaces two stores of the first version of this design (`placedOn` for each value, and beats kept only until an engine attaches).

- With an engine, before the first one and between two, an edit works on the record: one path. Today there are three behaviours (read and run): a tempo set before the first engine, or between two, moves no clip (`Arrangement.setMusicalTime`, `isMoving` needs `_timeBase`), and a move without an engine drops the tick (`clipEdits.ts`). Notes in beats stretch at once in those states too, so a MIDI clip's window and start have to follow at once.
- A clip given in ticks before the first engine has a record with no ppqn yet (`null`, as `KeptTime` has for the lists): it is counted in the first engine's. Its tempos are in the same position, so both are read at one guess (960 today, `conversionsOf`) until then.
- Consequence to state in the docs: before the first engine, seconds are provisional when the song has a tempo after tick 0 that was given in ticks of no known ppqn. Run: tempos `[0: 120, 1920: 60]` and a clip at 2 s are beat 3 with an engine at 960 and beat 4 with one at 192. A list that says its ppqn does not have this.
- Tick fields are absent before the first engine unless the clip came with them.
- `ClipPlaces.copy` returns early for a clip whose start changed, and `_placer` returns the same clip when its start did not move (read). Both rules are for a start alone: a move or left trim would lose the record, and a clip at tick 0 would never get its new length. Both change, and with them the stored states of undo and redo, which go through `_placer` too (`_mapStoredTracks`).
- A record is by clip object. A copy an app makes (`{ ...clip, name }`) and gives back with the same ticks keeps the record of the clip with that id.

## Conversions

With `T(tick)` the song's seconds at a tick, on the clip-time grid:

- `start = T(startTick)`, `duration = T(startTick + durationTicks) - T(startTick)`. Two clips that touch in ticks take one `T`, so they touch in seconds at every tempo.
- The notes begin at the tick `startTick - offsetTicks`; a note is at that tick plus its beats times the ppqn, not rounded. That tick can be below 0 for a clip whose left part is trimmed off and that was then moved to the start of the song: the conversion goes on below 0 at the first tempo (run, also with a ramp and a curve first).
- `offset` in seconds is `start` minus the seconds of the tick where the notes begin.
- A move by seconds changes the place of the clip, not its length in ticks. The length in seconds can change with it.
- Another `ppqn` rounds the record's three places, and the fields that are lengths are differences of the rounded places. Never a length rescaled by itself. Run, 960 to 192, two halves of a split whose notes begin on tick 3: with `offsetTicks` rescaled as a length the halves' notes begin on ticks 1 and 0, as places both on 1.
- A window whose two ends round to one tick at a coarser ppqn is one tick long while that engine plays; the record keeps the real length.
- A MIDI clip's seconds can move by less than a tick at a change of ppqn. Today's rule "whatever engines come and go, a clip keeps its seconds" (`ticksOfAnotherPpqn.test.ts`) stays for audio clips and gets a MIDI branch.

## Limits and edits

- **Limits of a MIDI clip are judged in ticks**, against its neighbours' ticks. `T` only rises, so a clip that fits in ticks fits in seconds. Judged in seconds with the old length they are wrong (arithmetic run on today's formula: 120 bpm, 60 from tick 3840; a clip of ticks 0 to 1920 may go to tick 4800 before a neighbour on tick 5760, and then runs 960 ticks into it).
- The previews judge outside the arrangement, so these change too, and preview and release use one rule: `constrainClipDrag`, `constrainBoundaryTrim`, `canSplitAt` and `splitClip` (engine, exported), called by browser's `ClipCollisionModifier.ts`, `boundaryTrim.ts` and `useClipSplitting.ts`, dawcore's `clip-pointer-handler.ts`, and the engine's `clipEditing.ts`.
- A drag preview shows the length the clip will have where it is, in both editors.
- The right limit of a MIDI clip is the next clip and the limit of clip times; `constrainBoundaryTrim` stops at `sourceDuration` today (read), which stays for audio.
- `splitClip` builds both halves from seconds and a fixed list of fields today (read): for a MIDI clip it splits the record, at one place, so the halves share the place where the notes begin.
- A trim, split or move by a pointer lands on the nearest tick; one that rounds to no tick changes nothing and makes no undo step.
- **One keyboard step moves a MIDI clip's edge by at least one tick.** A step without snap is one pixel, which at close zooms is less than half a tick (run at 48 kHz: 192 ppqn, 120 bpm, 16 samples per pixel is 0 ticks a press, as is 960 ppqn, 60 bpm, 8), and the key would do nothing.
- The minimum length, `MIN_CLIP_DURATION_SECONDS` (0.1 s), is judged on the edit, at the tempo there. A later tempo change may make a clip shorter than that: it is kept, and the next edit does not refuse it for its length alone.

## Entry

- One check of the notes in core, for both editors: finite `startBeat` of 0 or more, `durationBeats` above 0, and the pitch and velocity rules dawcore has today (`validMidiNotes`). Today React has none (read), and `NaN` reaches the scheduler. A note of the old shape (`time`, no `startBeat`) gets a message that names the change, once per clip and not once per note.
- Tick fields are whole numbers of 0 or more; `durationTicks` is at least 1.
- An audio clip stores neither window field: `AudioClip` has none (#1390), and one given from plain JavaScript is left out, as a MIDI clip's `gain` is. An audio clip's `startTick` is described under "The timebase of a track".
- A writer that sets seconds on a track in ticks leaves the matching tick field out, as dawcore's `_applyClipUpdate` does for `startTick`: it rebuilds the clip from `...oldClip`, so the old ticks would decide.
- A saved song is given back with its tempos before its tracks. `createArrangement` applies them in that order (read).

## The timebase of a track

The object of a clip carries two places, `start` and `startTick`. For a copy (`{ ...clip, id, start: 5 }`) or a clip built from ticks for another tempo, nothing on it says which is meant. Tried on the engine's tests: "the tick decides" puts a copy on top of its original, where it is refused as an overlap. The timebase says it once, for the whole track.

| Track in | Places a clip                                       | Worked out  | At a tempo change                                            |
| -------- | --------------------------------------------------- | ----------- | ------------------------------------------------------------ |
| seconds  | `start`                                             | `startTick` | the clip stays; its tick is worked out again                 |
| ticks    | `startTick`, or `start` for a clip that has no tick | `start`     | the clip stays on its beat; its seconds are worked out again |

- **Owner:** the arrangement. `timebase` is a field of the track, changed with `updateTrack`, one undo step. The default for audio is the engine's option `audioTimebase` (`'seconds'` when left out; maintainer, 2026-12-27), since an arrangement is played by one engine at a time and the axis is one setting per provider or editor, however many views it has. Between two engines the last default holds.
- **Setting the timebase, or drawing the other axis, moves nothing.** Both places are true at that moment; the next tempo change goes by the new one.
- **Until parts 3 and 4 of #1234** React always draws even time, so its audio is in seconds; `<daw-editor>` draws even bars in `scale-mode="beats"`, so there it is in ticks. Those parts then only change what is handed over.
- **Consequence of ruling 17 for the docs:** the same song can end up different after the same tempo change in two apps that draw differently. An app that wants one answer sets `timebase` on its tracks.
- **A start that already rounds to its tick is kept** as it is: a clip placed by seconds lies up to half a tick from its tick, and moving it there would open a gap to its neighbour.
- **Clips are placed before the overlap rule judges them.** A tick past the limit of clip times is refused.
- **In seconds, a tick that disagrees is no mistake** and gives no warning: it is what a copy or a changed `start` carries.
- **What it does for #1062:** audio in seconds cannot come to overlap by a tempo change. In ticks it still can.

A MIDI track takes no `timebase: 'seconds'`: a `TypeError` (maintainer, 2026-12-27). Its notes are in beats, so its window would stay while the notes in it moved.

## Drawing and playing

- Every tempo change gives every MIDI clip a new object, also one whose start and length stay. Who draws or plays a clip decides "unchanged" by the object, so nobody needs the tempo as an input of a cache. Run: tempos 120 then 60, against 60 then 120, over a clip of two beats: the same start and length, and the note on beat 1 is at 0.5 s in one and 1 s in the other. Places that would miss it with the object kept (read): `_placer`, `adapterSync.ts`, `PianoRollChannel`'s `drawVersion`.
- Tempo changes are refused while something plays (#1384), so a play that runs has no note to move.

## Who reads or writes a note's seconds or a MIDI clip's window (read)

- core: `types/clip.ts` (types and both factories), `noteBoxes.ts`, `clipTime.ts`
- engine: `arrangement/Arrangement.ts` (entry, tempo change, attach), `ticks.ts`, `places.ts`, `clipEdits.ts`, `clipEditing.ts` (also a writer: typed start and length), `validate.ts`, `operations/clipOperations.ts`, `adapterSync.ts`; `exportMidi.ts` reads the clip's seconds only, not its notes' times
- playout: `midiTrackParts.ts`, `midiPart.ts`, `midiRender.ts`, `midiWindow.ts`, `MidiToneTrack.ts`, `SoundFontToneTrack.ts`, `TonePlayoutAdapter.ts`, the exported `MidiClipInfo`
- browser and ui-components: `derivePeaks.ts`, `TrackRows.tsx` (`clipOffsetSeconds` from `offsetSamples`), `ClipPeaks` in `WebAudioProvider.tsx`, `ClipCollisionModifier.ts`, `boundaryTrim.ts`, `useClipSplitting.ts`, `useClipDragHandlers.ts`, `ChannelWithProgress`, `SmartChannel`, `PianoRollChannel`
- dawcore: `daw-midi-clip`, `clip-element`, `daw-editor`, `daw-piano-roll`, `track-entry.ts`, `clip-rehome.ts`, `element-links.ts`, `midi-loader.ts`, `types.ts`, `clip-pointer-handler.ts`, `split-handler.ts`, `export-audio.ts`
- `@dawcore/midi`: the parser and `loadMidiTracks`
- examples and debug: `examples/tone-transport/song.ts`, `examples/dawcore-tone/midi.html`, `midi-load.html` and `soundfont.html` (both write `result.bpm` and `result.timeSignature` back into the editor), `debug/midi-playback-test.html`, `debug/standalone-midi/src/App.tsx`
- website: `MidiExample.tsx`, `midiLoading.ts`, `pages/examples/midi.tsx`
- e2e: `midi-export`, `dawcore-midi-export`, `dawcore-tempo-drawings`, `dawcore-tempos`, `dawcore-track-kind`
- docs: `llm-reference.md`, `llms.txt`, `react/guides/midi.md`, `react/guides/loading-audio.md`, `react/upgrading.md`, `framework-agnostic/engine.md`, the READMEs of core, engine, dawcore and dawcore-midi, `COMPONENTS.md`, `web-components-migration.md`, the package notes, the skills `ppqn` and `tempo-and-clocks`

Not a reader: transport, which skips MIDI clips.

`MidiNoteData.time` and `loadMidiTracks()` are on `main`, so both get upgrade entries (React's page and dawcore's README). dawcore's peer range of `@dawcore/midi` drops 0.0.7, which hands out notes in seconds.

## Still to prove by running, with the code

1. A trim and a split between two ticks, and a trim of less than a tick.
2. A move of a MIDI clip across a tempo change, next to another clip: the preview and the release, in both editors.
3. Tempo, move, trim, split and undo in random order with engines of several ppqn coming and going: clips that touched in ticks touch in seconds, and no state loses its record.
4. The example files' notes sound at the times `@tonejs/midi` gives for them, when the song takes the file's tempos.

Answered: the conversion goes on below tick 0. `@tonejs/midi` gives `header.ppq` and every tempo, time signature and note in the file's own ticks (Otherside 120, ScarTissue 192), so beats are `ticks / ppq`.

## Loading a file

- `@dawcore/midi` holds the rule and `addMidiTracks`, typed against the arrangement's public methods: it depends on core only (read). `<daw-editor>` calls it through the dynamic import it already has.
- What the format itself defines is applied by the parser: of two tempos or time signatures on one tick the later one counts, and a file with none at tick 0 starts at 120 or 4/4.
- With a start time, the shift is a whole number of the file's ticks at the file's first tempo, and the clips start on that same tick, so notes and tempos move by the same amount. The start can be up to half a file tick from the one asked for. A time signature that is then off the bar line falls under rule 9.
- A refused tempo change (something plays, or a take is not saved yet) refuses the whole load before a track is added.
- One undo step: tempos and tracks in one transaction. `beginTransaction` exists and covers the tracks and the mix only (read), so a state in the history can also hold the lists, and `abortTransaction` puts them back. A `setMusicalTime` outside a load stays no undo step.
- When the tempo was changed after the load, an undo of the load leaves it: it takes back only the lists the load set.
- An undo or redo that would change the tempos while something plays changes nothing and warns; the step stays on the stack. Others work while playing, as today.
- `<daw-editor>` adds its tracks one by one and takes them out when one fails (`midi-loader.ts`, read). The lists go with them, also on an abort, and with `undoable: false`.

## MIDI 2.0

Checked against M2-116-U 1.0 (MIDI Clip File) and M2-104-UM 1.1.2, read. What a note and a clip can hold is in the design of #1126 (docs/specs/2026-12-27-clip-kinds-design.md on feat/clip-kinds). For time:

- A clip file has one count of ticks per quarter note for the whole file and any number of tempos and time signatures: `{ ppqn, tempos, meters }` holds that. The resolution always comes from the file, never from a constant.
- A pickup bar is a short time signature followed by the real one at the next bar line, which the song takes as it is.
- A clip file states its length (End of Clip), which can be after the last note. A reader of such a file gives that length, so rule 7 does not apply to it.
- A tempo or time signature in a clip file's header, before Start of Clip, is not at a place in the music: a reader puts tick 0 at Start of Clip.

Reading clip files is not part of 1c.

## A clip with no length

A loader knows no tempo of the song, so it cannot fill `duration` in seconds; the file's own tempos are wrong in a song with others, and `durationTicks` needs the engine's ppqn. #1390 has given MIDI clips a type of their own. Proposed: what `createMidiClip` and the loaders make is a `NewMidiClip`, a `MidiClip` whose times may be missing, as a `LoadingClip`'s may. The arrangement takes one wherever it takes a clip and fills the times in; `getTracks()` always gives a full `MidiClip`. Confirmed (maintainer, 2026-12-27).
