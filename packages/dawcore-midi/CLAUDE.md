# @dawcore/midi Package

## Purpose

Framework-agnostic MIDI: the pure `parseMidiFile`/`parseMidiUrl` functions, `loadMidiTracks` (a `.mid` file as `kind: 'midi'` tracks with its tempos), `addMidiTracks` (adds them to an arrangement), and the `MidiLoadOptions`/`MidiLoadResult` types used by `editor.loadMidi()` on `@dawcore/components`. No React, no DOM, no Lit, so the web-components layer can use the parser without React in its transitive deps.

**Consumers:**

- `@dawcore/components` — optional peer dep; `editor.loadMidi()` and `<daw-midi-file>` dynamic-import this package, load with `loadMidiTracks` and give the song the tempos with `takeMidiTempos`. The editor adds the tracks itself, as descriptors through `host._addTrack`, not with `addMidiTracks`: they enter in the editor's queue.
- React apps — `addMidiTracks(arrangement, await loadMidiTracks(src))` (the website's MIDI example, `debug/standalone-midi`).

**`@waveform-playlist/midi` is gone from the workspace;** its parser re-export and `loadMidiTracks` are this package's. Its last versions stay on npm (`13.0.4` on `latest`, `14.0.0-next.8` on `next`), every one deprecated with a pointer to this package.

This package does the data pipeline only: `.mid` file → parser → tracks with `midiNotes` in quarter notes, and the file's tempos. Synthesis (PolySynth, SoundFont, Transport scheduling) lives in `@waveform-playlist/playout` (`MidiToneTrack`, `SoundFontToneTrack`).

## Architecture

```
.mid file (URL, File or Blob)
       │
       ├── parseMidiUrl(url, opts) ──────────┐
       └── parseMidiFile(buffer, opts) ──────┴── ParsedMidi { tracks, musicalTime, durationBeats, name }
                                                       │
                                     loadMidiTracks    │  buildMidiTracks → createMidiTrack (not exported)
                                                       ▼
                                          LoadedMidi { tracks (kind: 'midi'), musicalTime, durationBeats, name }
                                                       │
                                                       ▼
                                          addMidiTracks(arrangement, loaded)
```

**`loadMidiTracks` makes core a runtime import of this package.** dawcore's lazy `loadMidi()` chunk (`await import('@dawcore/midi')`) holds its imports of core's `createMidiClip` and `createTrack`. When the app's core and this package's exact-pinned core differ, that chunk evaluates the second copy's clip helpers.

### `loadMidiTracks`

- **Tracks are MIDI tracks:** every track is built with `createTrack({ kind: 'midi', … })`. A track without it is read as an audio track and the engine rejects its MIDI clip.
- **Multi-track expansion:** a `.mid` file with N MIDI tracks gives N tracks; `flatten: true` merges them into one.
- **`name`** renames the track and its clip only when the file yields exactly one track; several tracks keep their own MIDI names (e.g. "Piano", "Drums"), not prefixed, which keeps clip headers short in narrow controls.
- **The tracks are `NewTrack`s:** their clips have no length until an arrangement gives them one (`NewMidiClip`), since how long the notes last depends on the song's tempo. `duration` left out stays left out: the clip then ends with its last note at whatever tempo the song has.
- **`start` is put on core's beat grid** at the file's first tempo (`startOnGrid` in `fileTime.ts`; at most half a unit away). `musicalTime` is not moved: a song that takes the file's tempos moves the later ones by as many beats (`temposFrom`, `metersFrom`), and rounded apart, a tempo change would be off the notes it is for. The first tempo and time signature also cover the time before the clips there.
- **No sample rate:** notes are in quarter notes and a clip's times are seconds or beats, so `LoadMidiTracksOptions` has no `sampleRate` and the options argument is optional. The tracks play at whatever rate the `AudioContext` runs.
- **Numbers:** `assertPlacement` runs first, before the abort check, the fetch and the read, so a bad number REJECTS (the function is async) and nothing is fetched: `start` finite and 0 or more, `duration` finite and above 0 (as `audioTrack()` requires); a `TypeError` for a value `Number.isFinite` refuses (a numeric string included), a `RangeError` out of range; a `start` or `duration` of `undefined` or `null` was not given. `name: ''` is a name (as in `audioTrack()`).
- **Abort and stall:** `parseMidiUrl(url, { flatten, signal, stallTimeout })` fetches with core's `fetchArrayBuffer`: a fetch that receives no data for `stallTimeout` (30 s by default) rejects with an `Error` named `TimeoutError`, a response that is not ok with `Failed to fetch <label>: <status>`. `loadMidiTracks` passes its `stallTimeout` on and checks it first for every source (`assertPlacement`, core's `assertTimeLimit`); a `File` or `Blob` is not timed. A signal passed where the options go rejects with a `TypeError` (core's `refuseSignalAsOptions`, first in `parseMidiUrl` and in `loadMidiTracks`; a duck test, so a signal of another realm is caught too): it would otherwise be read as empty options. A third argument is ignored, never refused or read: every published `@dawcore/components` up to 0.0.39 calls `parseMidiUrl(source, undefined, signal)`, and its peer range admits this package, so a refusal would break each `editor.loadMidi(url)` there (maintainer's ruling on #1074). `null` options are options not given. `signal` is checked before the fetch or the read, passed to `parseMidiUrl`, checked after a Blob's bytes are read and before they are parsed (`parseSource`: bytes that are not MIDI then reject with the signal's reason, not the parser's error), and checked after the parse; an abort rejects with the signal's reason and returns no tracks.

### `loadMidiSource`

The option of the same name of `createArrangement()`, typed structurally (engine's `LoadMidiSource`), so this package does not depend on the engine. It gives the tracks in the order of `loadMidiTracks`, which is what `LoadingMidiClip.midiTrack` counts, and no tempos: a clip never gives the song any. `<daw-editor>` passes a function that imports this package at the first load.

### `addMidiTracks` and `takeMidiTempos`

- **`takeMidiTempos` is the one rule for what a song takes of a file's tempos and time signatures** (`musicalTime`: `'ifUnset'`, `'replace'`, `'keep'`; maintainer, 2026-12-28; `'region'`, 2026-12-29). `addMidiTracks` and dawcore's `loadMidi()` both ask it. `'ifUnset'`, the default, fills in what a song with no tracks has not set, each list on its own (an empty list is "not set"; one tempo of 120 is set).
- **With no choice written, a song with tracks that keeps another tempo than the file's warns** (maintainer, 2026-12-28): the two tempos are compared at each tempo of the file, at the beat of the song where that place of the file plays. A tempo change of the song where the file has none is not reported, nor is a file with no tempo. Writing `'ifUnset'` is a choice, so a caller passes on what the app wrote and never fills in the default: `<daw-midi-file>` keeps it as `_givenMusicalTime`.
- **A file's time counts from its own beginning, whatever the `start` (maintainer, 2026-12-29);** the clips say where the file is (`stretchOf`), and the one rule moves it: the tempos at the file's own first tempo, the time signatures at the tempo the song then has. So `takeMidiTempos` takes the loaded file, not its time alone. A file with no notes has no clip, so its tempos count from the beginning of the song and its `start` is not known here.
- **`'region'` (`withRegion`, `tempoRegion.ts`; maintainer, 2026-12-29)** is worked out once and written as plain tempo changes; no region is kept anywhere. Its end is the bar line after the last note, in the time signature of the stretch. The song's tempo at that beat comes back, not the one before the file. A ramp of the song that crosses an edge is cut there exactly: a part of a curve is a curve (its slope from the part of its rate), and before the file it ends one beat unit early, since a beat has one tempo. The time signatures go along only when the whole new list is valid (`meterChangesProblem`) and the start is on a bar line; one warning otherwise, none when the file counts as the song does. A repeated tempo is left out, and `null` (no undo step) when nothing changes.
- **Two undo steps, the tempos before the tracks** (one transaction; the engine makes two steps of it): an undo that brings back another tempo needs the song at rest, and the tracks can be taken out while it plays. `{ undoable: false }` makes none.
- **All or nothing:** its own transaction is aborted. In one the app has begun, or without steps, the tracks added so far are removed and the tempos put back by hand. The error thrown is the one that stopped the load; one from putting things back is a console warning (`cleanUp`).
- **`MidiArrangement` is structural,** so this package does not depend on the engine; `inTransaction` is optional there.

### `musicalTimeOf` (`fileTime.ts`)

Every tempo and time signature of the file in quarter notes (`ticks / header.ppq`), one per beat (the later of two that share one), with 120 bpm or 4/4 at beat 0 when the file has some but none there. A file with none gives an empty list, so that a song it is added to is not told a tempo nobody wrote. Meters the engine would refuse (core's `meterChangesProblem`) are left out with one warning, also when it is a `start` that takes them off their bar lines.

### Per-note channel

`MidiNoteData.channel` (optional, 0-indexed) is set from `track.channel`. This keeps channel identity when `flatten: true` merges all tracks — percussion notes (channel 9) remain routable to percussion synths in `MidiToneTrack` even in a mixed-channel clip.

### Program number (GM instrument)

`ParsedMidiTrack.programNumber` is set from `track.instrument.number`. Passed through `buildMidiTracks` → `clip.midiProgram` → `SoundFontToneTrack` for the instrument sample lookup. Defaults to 0 (Acoustic Grand Piano). With `flatten`, the merged track has the first parsed track's program.

### Track naming

`@tonejs/midi` defaults `track.instrument.name` to `"acoustic grand piano"` (program 0) even when no program change event exists. Use `track.instrument.number > 0` to detect explicitly-set instruments. Naming priority:

- Channel 9 → "Drums"
- Program > 0 → title-cased GM name (e.g., "Electric Bass (Finger)")
- Program 0 → track name from MIDI file → "Acoustic Grand Piano" → "Channel N"

### `flatten`

`flatten: true` (`ParseMidiOptions`, `LoadMidiTracksOptions`) merges the notes of every parsed track into one track, in the order they start, so `loadMidiTracks` returns one track, which plays all the notes. Each note keeps its own `channel`; the merged track's `channel`, `instrument` and `programNumber` are the first parsed track's and are labels only. A file with no note-bearing track gives zero tracks, with or without `flatten`.

## Testing

`cd packages/dawcore-midi && npx vitest run` (Node environment; tests in `__tests__/` at the package root, not under `src/`).

Test data is synthesized via `@tonejs/midi`'s `Midi` constructor — no binary fixture files. `loadMidiTracks.test.ts` uses Node's own `Blob` (it has `arrayBuffer()`) and `createArrangement` from `@waveform-playlist/engine`, a devDependency for that test only.

### @tonejs/midi gotchas

**Tempo — use `setTempo()` only:**

```typescript
// ✅ CORRECT — uses internal serialization
midi.header.setTempo(140);

// ❌ BROKEN — creates invalid binary data, causes infinite loop on re-parse
midi.header.tempos = [{ bpm: 140, ticks: 0 }];
```

Directly assigning `header.tempos` bypasses internal MIDI header serialization and produces binary data that causes `new Midi(data)` to infinite loop.

**Time signature — push to the array** (there is no `setTimeSignature()`):

```typescript
midi.header.timeSignatures.push({ ticks: 0, timeSignature: [3, 4], measures: 0 });
```

**Precision loss on round-trips:** MIDI stores tempo as integer microseconds-per-beat (`140` → `140.00014000014`) and velocity as a 0–127 integer (`0.9` → `114/127` ≈ `0.8976`). Use `toBeCloseTo()` in tests, not exact equality.

## Parser Facts (verified against @tonejs/midi 2.0.28 source)

- `header.tempos[0]` / `timeSignatures[0]` ARE the earliest events — upstream sorts both by tick during parse (`Header.update()`). The first is not always at tick 0 (`perBeat` in `fileTime.ts` puts the default there).
- The `channel === 9` → "Drums" heuristic is sound: upstream `splitTracks()` guarantees ≤1 [program, channel] pair per parsed track, even for multi-channel format-0 files.
- **Dense-file paths can't be tested through `parseMidiFile`** — `new Midi()` reparse of a 150k-note file takes ~10s. `getEndBeat` is exported from `parseMidiFile.ts` (NOT from index.ts) for direct large-array tests; never spread unbounded arrays into `Math.max` (RangeError at ~130k args).

## Dependencies

- `@waveform-playlist/core` — `MidiNoteData`, `NewTrack`, `MusicalTime`, `createMidiClip`, `createTrack`, `fetchArrayBuffer`, `meterChangesProblem`, `assertTimeLimit`, `refuseSignalAsOptions`, `shownValue`.
- `@tonejs/midi` — the underlying parser.
- `@waveform-playlist/engine` — devDependency, for `loadMidiTracks.test.ts`.

No peer dependencies and no `tone` dependency — this package parses and builds tracks; it does not play.
