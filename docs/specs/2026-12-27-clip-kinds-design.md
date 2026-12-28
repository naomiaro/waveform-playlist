# Audio clips and MIDI clips are two types and two elements (#1126)

Working document: removed from the branch before the merge. "Read" is read in the source at f2565da72; "run" says what ran. Comes before part 1c of #1234 (docs/specs/2026-12-27-midi-notes-in-beats-design.md on feat/midi-notes-in-beats), which builds on `MidiClip`.

## Decided (maintainer, 2026-12-27)

1. One PR splits the elements and the data types, and merges before 1c.
2. The track decides the kind of a clip given to `addClip`. The config is two types, and one with fields of the other kind is refused with an error that names the field.
3. `<daw-midi-clip src>` loads notes from a file, with an attribute that picks the track of the file. See "Notes from a file".
4. A MIDI clip has no `gain`: nothing plays it today (the Tone and SoundFont tracks read the gain of the track, and the adapter hands on a clip's gain for audio clips only; read).
5. A MIDI clip has no fades, although both editors draw them today (read: `_clipFades`, `TrackRows.tsx`); no player applies them.
6. `updateClip` with a field of the other kind changes nothing and warns, naming the field.
7. `editor.tracks` has two clip shapes. `ClipDescriptor.kind` stays `'dom' | 'drop'`; `midiNotes` tells the kinds apart, as for clips.
8. A leftover `<daw-clip>` warns in every build, once per editor, for one stable release.

From the issue: `<daw-clip>` goes with no alias, no general element above the two, `<daw-track kind>` stays, a clip of the other kind is refused with `daw-clip-error`.

## Owners

| State                                         | Stored where today                                                   | Owner after                          | How others change it |
| --------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------ | -------------------- |
| Kind of a declared clip                       | nowhere: read from whether `src` is set (`isMidiDescriptor`)         | the tag                              | not at all           |
| Kind of a clip in the song                    | `midiNotes` there or not, on one type that also allows `audioBuffer` | the same field, on a type of its own | not at all           |
| Kind of a track                               | `track.kind`                                                         | unchanged                            | not at all           |
| Kind of an `addClip` / `addTrack` clip config | read from whether `src` is set                                       | the track                            | not at all           |

No `kind` field is added to a clip: it would be a second place beside `midiNotes`.

## Data types (core)

- `AudioClip` loses `midiNotes`, `midiChannel`, `midiProgram`. `MidiClip` has them, `midiNotes` required, and has no `audioBuffer`, `waveformData`, `src`, `gain`, `fadeIn`, `fadeOut`. What both have is one unexported base.
- `TrackClip = AudioClip | MidiClip` (`Clip` is a React component of ui-components). Each side declares the other's telling field as `?: undefined`, so a mixed clip does not compile and `clip.midiNotes != null` narrows. `clipKind` stays the one rule; `isMidiClip(clip)` is its type guard, and dawcore's private one goes.
- The note check (`validMidiNotes`) and the length rule (`midiSourceSeconds`) move from dawcore to core together: a note time of `NaN` makes the length `NaN`. Clips of `loadMidiTracks()` then have a source as long as their notes, at least 1 s, and not as long as the `duration` asked for.
- `createClipFromSeconds` and `createClipFromTicks` make audio clips. `createMidiClip` makes MIDI clips; its times are optional, and 1c gives them their beats and ticks. `midiNotes` given to the first two throws (`null` is not given), and so does `sourceDuration` given to the last.
- `gain`, `fadeIn` or `fadeOut` on a MIDI clip from plain JavaScript is not stored, and `_ingest` no longer fills `gain` for one.
- The runtime refusal of a clip with both (`validate.ts`, #1125) stays for plain JavaScript.
- `ClipTrack` stays one type with `clips: readonly TrackClip[]`, and `assertTrackKind` stays the check that they are of the track's kind. A union on `kind` was tried in a small file (run, TypeScript 5.9.3): a rename of any track compiles, `{ ...track, clips: track.clips.map(…) }` and `{ ...track, clips }` do not, which is how every edit is written. In the same file a mixed clip is refused and `midiNotes != null` narrows.

## Elements (dawcore)

| `<daw-audio-clip>`                                                                 | both                                           | `<daw-midi-clip>`                                                                               |
| ---------------------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `src`, `peaks-src`, `fade-in`, `fade-out`, `fade-in-type`, `fade-out-type`, `gain` | `start`, `duration`, `offset`, `name`, `color` | `midi-channel`, `midi-program`, the `midiNotes` property; later `src` and the track of the file |

- One base class holds the common properties, the link to the arrangement and the announcement; it is not a tag and not exported.
- The editor finds clip elements with `querySelectorAll('daw-clip')`, `localName` and `tagName` in 14 places, and one more in `element-links.ts` (read). They go through one selector and one test, or a kind is missed in one of them: a removal, a move or a reconnect.
- An element whose tag is not the kind of its track is refused as today, at entry and after a move to another track.
- `<daw-audio-clip>` without a `src` is refused with `daw-clip-error`: today it is read as a MIDI clip and refused for that. `src` removed later leaves the clip as it is.
- `<daw-midi-clip>` without notes is an empty clip, as today.
- `<daw-track src>` stays a shorthand for one audio clip.
- Events keep their names for both. `daw-clip-ready` is sent for a clip that had something to load.
- `<daw-midi-clip src>` warns until files can be loaded.

## Notes from a file

A PR of its own, after 1c. The split is a finished state without it, and before 1c it would have to be written twice: notes in a file are in beats, and 1c decides what happens to the file's tempos. Nothing in this PR stands in its way: `src` on `<daw-midi-clip>` is unknown until then.

What its design has to settle:

- A loading clip of the MIDI kind. `LoadingClip` and the arrangement's sources are for audio (read: `loadSource` gives an `AudioBuffer`), so the source of a clip gets a kind too, with the same rules for a failure, a retry and a timeout.
- What the attribute counts: the file's own tracks, or those with notes as `loadMidi()` does; and what no attribute means for a file with several. A MIDI Clip File (`.midi2`) is one sequence with no tracks, told apart by group and channel, so the attribute must not be required.
- Whether MIDI Clip Files are read. `@tonejs/midi` reads Standard MIDI Files only; until then one gets an error that names the format, and not "invalid or corrupt" as today (read, not run).
- The file's tempos. Rule 4 of 1c takes them only into a song with no tracks, and a declared clip is on a track already.
- `@dawcore/midi` is an optional peer: a page with such an element and without the package gets `daw-clip-error` with the install hint.

## MIDI 2.0

Checked against the skill `midi-development` and the specifications M2-104-UM 1.1.2 (UMP and MIDI 2.0 Protocol), M2-115-U 1.0.2 (scaling) and M2-116-U 1.0 (MIDI Clip File), all read. Most of the skill is about devices, drivers and ports; this library opens none. A clip's notes are a list of our own and not UMP messages: they are what is drawn and edited, and nothing is sent. What has to hold is that MIDI 2.0 data can be put in it later by adding optional fields to `MidiClip` and the note, with none changing its meaning. No field is added before something reads it.

| MIDI 2.0                                                                           | Here                                                                                                                                            |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Velocity is 16 bits                                                                | Fits: `velocity` is a number from 0 to 1, never rounded to 7 bits. A reader of 16-bit data scales by M2-115, not by a formula of its own        |
| A Note On of velocity 0 is a note, not a Note Off                                  | Fits: the note check takes 0. Only the reader of a MIDI 1.0 file may treat it as an end                                                         |
| The note number can be an index, with the pitch beside it (attribute 3, Pitch 7.9) | Room: `midi` stays a whole number from 0 to 127, and a pitch would be a field of its own. Never a fraction in `midi`                            |
| 16 groups of 16 channels                                                           | Room: `channel` stays 0 to 15 and a group would be a field beside it. Never a channel above 15                                                  |
| Program Change can carry a bank                                                    | Room: `midiProgram` stays 0 to 127 and a bank would be a field beside it                                                                        |
| Per-note controllers, per-note pitch bend, 32-bit controllers                      | Not held, as controllers of MIDI 1.0 files are not today. They would be a list of `MidiClip` beside `midiNotes`, which a type of its own allows |

A clip with controllers only has `midiNotes: []`, so `midiNotes != null` stays the rule for the kind.

## Reaches (read)

- Types: 211 lines name `AudioClip` outside tests, most in engine (73), dawcore (70), core (36) and browser (26). The audio-only ones do not change.
- Every writer of a clip that copies fields by name: `splitClip`, `resolveLoadingClip.ts`, `_applyClipUpdate`, `clip-rehome.ts`, `recording-clip.ts`.
- dawcore's tests: 92 files make a `daw-clip`. Examples, e2e pages, README, `COMPONENTS.md`, `llms.txt`, `llm-reference.md`, the guides, the theme's comments, the pending changesets.
- Upgrade entries: React's page for the types, `createMidiClip`, the gain and the fades; dawcore's README for the elements, `addClip`, the gain and the fades. `--daw-clip-*` theme names stay.
