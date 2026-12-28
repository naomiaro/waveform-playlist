# The notes and the length of a MIDI clip follow the tempo (part 1c of #1234)

Working document: removed from the branch before the merge. "Read" is read in the source at f2565da72; nothing in this document has been run unless it says so.

## Decided (maintainer, 2026-12-26 and 2026-12-27)

1. A note stores beats only: `startBeat` and `durationBeats`, in quarter notes from the start of the clip's notes. `time` and `duration` go.
2. A MIDI clip's window is ticks, whole numbers beside `startTick`: `durationTicks`, `offsetTicks`, `sourceDurationTicks`. Its `duration`, `offset` and `sourceDuration` in seconds stay readable and are worked out from the tempo. One given in seconds alone gets its ticks when it enters the song.
3. Audio clips stay in seconds.
4. A MIDI file gives the song all its tempos and time signatures only when the song has no tracks and no tempo set. Otherwise the file follows the song. `<daw-editor>`'s `loadMidi()` does it itself; in React the list is returned beside the tracks and a shared helper applies the same rule.

## Owners

| State                           | Stored where                                    | Who writes it                                       | Owner                  | How others change it                   |
| ------------------------------- | ----------------------------------------------- | --------------------------------------------------- | ---------------------- | -------------------------------------- |
| Notes, in beats                 | `clip.midiNotes`                                | the app, a loader                                   | the arrangement's clip | `updateTrack`, an edit                 |
| Window of a MIDI clip, in ticks | the three new fields                            | the arrangement: entry, trim, split, another `ppqn` | the arrangement's clip | `trimClip`, `splitClip`, `updateTrack` |
| Its seconds                     | `start`, `duration`, `offset`, `sourceDuration` | the arrangement alone, from the ticks               | none: a projection     | not at all                             |
| A note's seconds                | nowhere                                         | worked out by who plays or draws it                 | none: a projection     | not at all                             |

## Conversions

With `T(tick)` the song's seconds at a tick, on the clip-time grid:

- `start = T(startTick)`, `duration = T(startTick + durationTicks) - T(startTick)`. Two clips that touch in ticks take one `T`, so they touch in seconds at every tempo.
- The notes begin at the tick `startTick - offsetTicks`; a note is at that tick plus its beats times the ppqn, not rounded. That tick can be below 0 for a clip whose left part is trimmed off and that was then moved to the start of the song, so the conversion has to go on below 0 at the first tempo.
- `offset` in seconds is `start` minus the seconds of the tick where the notes begin.
- A move by seconds changes `startTick` alone. The length in seconds can change with it where the tempo differs, and the limits of a move have to be judged with the new length.
- Another `ppqn` rescales all four ticks from the values that were not rounded (`ClipPlaces.placedOn`, today for the start alone). Start and end are rescaled as places and the length is their difference, or clips that touch come apart by a tick.

## Who reads a note's seconds or a MIDI clip's window (read)

- core: `types/clip.ts` (types and both factories), `noteBoxes.ts`, `clipTime.ts`
- engine: `arrangement/Arrangement.ts` (entry, tempo change, attach), `ticks.ts`, `places.ts`, `clipEdits.ts`, `clipEditing.ts`, `validate.ts`, `operations/clipOperations.ts`, `exportMidi.ts`
- playout: `midiTrackParts.ts`, `midiWindow.ts`, `MidiToneTrack.ts`, `SoundFontToneTrack.ts`, `TonePlayoutAdapter.ts`
- browser and ui-components: `derivePeaks.ts`, `ChannelWithProgress`, `SmartChannel`, `PianoRollChannel`
- dawcore: `daw-clip`, `daw-editor`, `daw-piano-roll`, `track-entry.ts`, `clip-rehome.ts`, `element-links.ts`, `midi-loader.ts`, `types.ts`
- `@dawcore/midi`: the parser and `loadMidiTracks`
- `examples/tone-transport/song.ts`, two e2e specs that build notes, the guides and READMEs

## To prove by running, before the code that depends on it

1. `tempoOf(...).ticksToSeconds` below tick 0: run, it goes on at the first tempo (120 then 60 bpm, 960 ppqn: tick -960 is -0.5 s).
2. A tempo change on an arrangement that has had no engine: read: `setMusicalTime` moves no clip until an engine has attached (`isMoving` needs `_timeBase`), and the ppqn is not known before that. A MIDI clip cannot wait for an engine: its notes are in beats, so its length in seconds is wrong at once under another tempo. A loader has the same gap: it knows neither the song's tempo (for seconds) nor its ppqn (for ticks). Proposed: a MIDI clip may leave its length out, and the arrangement works it out from the last note's end in beats when the clip enters; until an engine gives the ppqn, the arrangement keeps the window in beats beside the clip (`ClipPlaces`, as it does the tick of a loading clip) and turns it into ticks when one attaches.
3. A trim and a split at a time between two ticks: the seconds land on the nearest tick, and a trim that rounds to no tick changes nothing and makes no undo step.
4. A move of a MIDI clip across a tempo change, next to another clip.
5. In which ppqn a loader counts the ticks of the tempos it returns, when it knows no song.

## Public shapes still to put to the maintainer

- What the loaders return for the tempos, and whether `bpm` and `timeSignature` of `ParsedMidi` and `MidiLoadResult` go. They name the first of each; in the example file Otherside (173 tempos: 100 at tick 0, 127 at tick 5; run) that is not the speed of the song.
- How React's `loadMidiTracks()` returns the list beside the tracks (it returns an array of tracks today), and the name of the helper.
