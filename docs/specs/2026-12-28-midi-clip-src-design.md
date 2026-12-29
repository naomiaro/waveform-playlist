# MIDI files in markup: `<daw-midi-clip src>` and `<daw-midi-file>`

Status: corrected after a first review (by reading, nothing run). Nothing is built. Approved (maintainer, 2026-12-28): `midi-track`; the first track with a warning that lists the tracks when none is given; a React app passes `loadMidiSource`; `LoadingClip` covers both kinds; an element for a whole file, in the same PR. The rest is a proposal. For #1234. Everything under "Today" was read in the source at 0a1ba8575; nothing was run.

## Goal

```html
<daw-track kind="midi" name="Bass">
  <daw-midi-clip src="/song.mid" midi-track="1" start="2"></daw-midi-clip>
</daw-track>
```

The page declares a MIDI clip as it declares an audio clip. Both editors get the behaviour, since the arrangement owns it.

A page that does not know what is in the file adds all of it, one track per part:

```html
<daw-editor>
  <daw-midi-file src="/song.mid"></daw-midi-file>
</daw-editor>
```

The first part of this design is the clip. "The whole file" is the second.

## Today

- A `src` on a `<daw-midi-clip>` is ignored with a warning (`_readClipDescriptor` in `daw-editor.ts`).
- An audio clip enters as a `LoadingClip` (`src` and times, no audio). `ArrangementSources` loads it, `resolveLoadingClip` turns it into an `AudioClip` in every state the arrangement holds (current tracks, undo, redo, an open transaction), and `sources` says what is pending or failed. `retry(src)` loads a failed one again. The first ready waits for it.
- `isLoadingClip` is "a `src`, no `audioBuffer`, no `midiNotes`". Such a clip counts as audio, so `assertTrackKind` refuses it on a MIDI track.
- The sources are keyed by `src` and hold an `AudioBuffer`. A load waits for an audio context.
- `@dawcore/midi` parses files. It is an optional peer of dawcore, imported when `loadMidi()` is called. The engine does not depend on it.
- A MIDI clip is held in beats (`startBeat`, `durationBeats`, `offsetBeats`). Its seconds follow from the song's tempo.
- A live `<daw-audio-clip>` whose `src` changes keeps its audio: the change only sends `daw-clip-update`.

## Who owns what

| State                                           | Owner                                                       | Who reads it                                |
| ----------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------- |
| That a clip waits for its notes, and its places | The arrangement: a loading MIDI clip in its tracks          | Both editors, undo, the overlap rules       |
| Pending, failed, loaded, per source             | `arrangement.sources`                                       | Ready events, announcements, `retryTrack()` |
| The parsed file                                 | `ArrangementSources`, for as long as a clip names the file  | The switch from loading to loaded           |
| The notes, once loaded                          | The `MidiClip`, as for any other                            | Everything                                  |
| How a file is parsed                            | `@dawcore/midi`; the arrangement is given a function        | `ArrangementSources`                        |
| `src` and `midi-track` as written               | The element's attributes (the declaration, never rewritten) | The editor, once, when the clip enters      |

Rejected: the element or the editor loads the file and sets `midiNotes`, or adds the clip only once it is parsed. Either way the editor would own pending, failed and retry beside `sources`. The first also holds an empty clip that looks loaded; the second has no placeholder and holds no place on the track. React would have none of it.

## The data

```ts
/** A MIDI clip whose notes are not loaded yet. */
interface LoadingMidiClip {
  readonly kind: 'midi';
  readonly id: ClipId;
  readonly src: ClipSource;
  /** Which track of the file, from 0. */
  readonly midiTrack?: number;
  readonly start?: number;
  readonly duration?: number;
  readonly offset?: number;
  readonly startBeat?: number;
  readonly durationBeats?: number;
  readonly offsetBeats?: number;
  readonly name?: string;
  readonly color?: string;
  readonly midiChannel?: number;
  readonly midiProgram?: number;
}
```

- **The number counts what `loadMidi()` adds, in its order, not the tracks of the file.** The parser splits a track that has several channels or programs and leaves out those with no notes. The documentation and the error say so.
- **One rule for the kind of a clip:** `clipKind` answers `'midi'` for a clip with notes and for a loading one with `kind: 'midi'`. Every branch on the kind of a held clip asks it. `isMidiClip` stays "has notes". The places that take "loading" for "audio" today:
  - core: `clipKind`, `splitTrackByKind`, `assertTrackKind`
  - engine: `_recomputeTimes`, `MidiClips.enter`, `_ingestLoading`, `timesOnBeat`, `fitArrivals`, `resolveLoadingClip`, `places.ts`, the "until its audio has loaded" warning
  - dawcore: `_clipValues`, `_requestClipChange`, `_updateLoadingClip`, `clip-rehome.ts`, `_takeOverMovedClips`, `buildArrangementTrack`, the `editor.tracks` listing, `isMidiDescriptor`, `wrongFieldError`
  - browser: `placeholderPeaks.ts`
- **Its times are written by `clipOnSpan`, like those of a loaded MIDI clip, without the notes.** Its beats count, and `start` and `duration` in seconds are worked out again at each tempo change, in every state held. It does not use `_places`. With no length given it has no `duration`: `spanOfNew` gives every clip an end, so this needs a form that leaves the end open.
- When the file arrives the clip becomes a `MidiClip` with the same id. Without a length it ends with its last note, at least one quarter note long. Notes that run into the next clip are cut where that one starts, in beats, with one warning.
- The loaded clip does not keep `src`.

The whole file, below, has owners of its own:

| State                             | Owner                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------- |
| Waiting, loading, loaded, failed  | The `<daw-midi-file>` element: before the parse there is no track to hold it |
| The tracks                        | The arrangement                                                              |
| Which tracks came from which file | The editor, by id; `trackIds` reads it, also for a track the user removed    |

## Loading

- `createArrangement` and `useCreateArrangement` take `loadMidiSource?: LoadMidiSource`:

  ```ts
  type LoadMidiSource = (
    src: ClipSource,
    context: { signal: AbortSignal; stallTimeout?: number }
  ) => Promise<MidiSource>;
  /** The tracks of a file that have notes, in file order. */
  interface MidiSource {
    readonly tracks: readonly {
      /** For messages. */
      readonly name: string;
      readonly notes: readonly MidiNoteData[];
      readonly channel: number;
      readonly programNumber: number;
    }[];
  }
  ```

- `@dawcore/midi` exports `loadMidiSource`, which fits it.
- `<daw-editor>` gives one to the arrangement it creates itself. It imports `@dawcore/midi` when it is first called, through the import that `loadMidi()` uses. An arrangement that a page hands in brings its own, as in React.
- With no loader the source fails as soon as an engine is attached, with a message that names the option. Waiting would keep the song from ever being ready.
- **MIDI files load from when an engine is attached, and stop when it leaves, like audio,** although they need no audio context. `useCreateArrangement` promises that an arrangement without an engine fetches nothing (StrictMode makes two and drops one).
- One load per file, however many clips name it. A second source loader beside the audio one, with the same limits. `sources` lists both. A file named by an audio clip and by a MIDI clip is pending while either is, and failed when either failed.

## Which track

- Without `midi-track` the clip plays track 0. When the file has several, one warning per clip lists them: `/song.mid has 3 tracks with notes: 0 "Piano", 1 "Bass", 2 "Drums". Set midi-track to choose one, or add them all with <daw-midi-file> or loadMidi().` The engine finds this out and knows no editor, so its text is neutral ("choose one with the clip's midiTrack (midi-track in HTML)…"); one text for both.
- `midi-track="0"` written out gives no warning, nor does a file with one track.
- A number the file does not have fails, with the same list.

## What fails, and how

| Case                                            | Result                                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| The file cannot be fetched or parsed            | The source fails; the clip stays, drawn failed; `daw-clip-error`; `retryTrack()` loads again |
| `@dawcore/midi` is not installed                | The same, with the install hint as the error                                                 |
| `midi-track` names no track of the file         | The clip cannot be made: failed, with the list of the file's tracks                          |
| The file has no notes                           | Failed: "has no notes"                                                                       |
| `midi-track` is not a whole number of 0 or more | Ignored with a warning, as the other data numbers are                                        |
| `src` and `midiNotes` both given                | The notes count and the file is not loaded, as `srcObject` counts before `src`. One warning  |
| `src` with an empty text                        | No `src`: an empty MIDI clip, as today                                                       |

## The element

- `src` and `midi-track` (`midiTrack`) are read when the clip enters. A change on a live clip changes nothing, as for `<daw-audio-clip>`.
- `midi-channel` and `midi-program` count before the file's. Without them the clip takes those of its track of the file.
- While the file loads, `midiNotes` reads `null`. Afterwards it reads the notes and is live.
- `midiNotes` set while the file loads: the clip becomes a loaded one with those notes, in one undo step. An Undo brings back the loading clip, whose file is still wanted. `midiNotes = null` changes nothing while it loads; on a loaded clip it empties the notes, as today.
- A wrong `midi-track` is mended by taking the element out and adding one again: `retryTrack()` only loads a file again.
- `<daw-track kind="midi" src="/song.mid">` makes one loading MIDI clip, as the shorthand does for audio; a changed `src` replaces it, as there. Today it is refused. It has no `midi-track`: a file with several tracks gives the warning, and a `<daw-midi-clip>` child is the way to choose.
- An instrument belongs to the track: its first clip with notes names it. Two clips of one `<daw-track>` play with one instrument, whatever their `midi-track`. The documentation says so.
- Other edits on a loading clip do what they do on an audio one.
- `name` stays empty when the page gives none; the track's name is shown.
- Events, ready and announcements are those of an audio clip that loads.
- `editor.addClip(trackId, { src, midiTrack })` and `addTrack({ kind: 'midi', clips: [{ src }] })` take the same. `src` is therefore no longer an audio-only field in `wrongFieldError`.

## The song's tempo

A clip never gives the song the tempos of its file, also when the song has none. The notes follow the song. A clip is a part of a song, two clips could name files with different tempos, and by the approved rule a file gives its tempos only to a song with no tracks, while a clip is always on one.

## React

- The arrangement does the work, so a loading MIDI clip in a track loads by itself.
- `WebAudioProvider` draws a loading MIDI clip of known length as a loading clip without peaks, as `<daw-editor>` does.

## The whole file: `<daw-midi-file>`

It declares what `editor.loadMidi(src, { undoable: false })` does. Fetch, parse, tempo rule and clean-up are the same code. Its tracks are the page's, though, as those of a `<daw-track>` are. Today "the page's" means "has a `<daw-track>` element" (`_trackElements`); that becomes "declared by an element", which can hold several tracks.

- **Attributes:** `src`; `start`, in seconds (`startTime` of `loadMidi()`); `musical-time`, with the values of the option: `ifUnset` (the default), `replace`, `keep`.
- **Where it may be:** as a `<daw-track>`: anywhere in the editor's own light DOM. In a shadow root or slotted it is ignored with a warning; in a nested editor it is ignored. It draws nothing and is hidden.
- **`trackIds`,** read-only: the tracks it added, empty until then.
- **Events:** `daw-midi-file-ready` with what `loadMidi()` resolves to, and `daw-midi-file-error` with the error. Nothing of a failed file stays.
- **`retry()`** loads a failed one again. Otherwise it does nothing.
- **Place** (question 1): its tracks enter where the element is among the `<daw-track>`s, in the order of the file. `entryIndex` and `_placeMovedTracks` count the tracks of both kinds of element, so a `<daw-track>` added after it later comes after its tracks. Moving the element moves its tracks there together, one undo step, as moving a `<daw-track>` does.
- **Several files load side by side and enter in document order.** Which one gives the song its tempos then does not depend on the network. One that fails lets the next in; one that stalls fails after 30 seconds. A `loadMidi()` call of the page's script is not in this order.
- **Tempo:** the approved rule. A song with no tracks takes what it has not set. A `<daw-track>` in the page is a track of the song, before or after the element: the song then keeps its own tempo (120 if none is set), and `musical-time="replace"` takes the file's. The entry asks `_hasWaitingTracks` too, for a `<daw-track>` that has not announced itself yet.
- **A file that would set another tempo while the song plays** fails, as `loadMidi()` does; `retry()` after a stop loads it.
- **The first ready waits for it,** as for a `loadMidi()` in progress.
- **Taking the element out** takes its tracks out for good, out of the undo states too; while it loads, it cancels the load. Taken out while the editor is out of the page, the same happens at the reconnect. A track the user removed (`editor.removeTrack()`) goes alone, as one undo step, and the element stays.
- **An editor out of the page:** a load goes on, as a `loadMidi()` does, and its tracks enter at the reconnect.
- **An arrangement handed in:** the element waits, as a `<daw-track>` does, also when it is handed in while the file loads.
- **Defined late,** the element or the editor: the editor reads it when both are there, as a `<daw-track>`.
- **React** has no such element, since its tracks are not declared in JSX: `addMidiTracks(arrangement, await loadMidiTracks(src))`.

## Tests

- `<daw-midi-file>`: each point above; two files whose loads settle in the wrong order; removed, moved, moved with `moveBefore()`, disconnected and an arrangement handed in, each while it waits, loads, is loaded and has failed; a failure among several; a later `<daw-track>` before and after it.

- Engine: every state switches (undo, redo, an open transaction); one load for several clips; a tempo change, a neighbour's edit and a split of a neighbour while loading; the cut against the next clip, in beats; each failure and `retry`; no loader; no load before an engine is attached, and none left running when it leaves.
- A seeded random sequence of edits, loads that settle out of order, undos and tempo changes, against a model.
- dawcore: every row of both tables above; a move to another track and a reconnect while loading.
- React: the provider draws it and becomes ready.
- One browser test per editor with a real file: the notes drawn and the audio exported.

## Order of work

One PR: core types, engine, `@dawcore/midi`, dawcore, React, documentation.

## Documentation

`COMPONENTS.md`, dawcore's README (attributes, "Upgrading") and notes, `web-components-migration.md`; `llm-reference.md`, `llms.txt`, the React upgrade guide (`LoadingClip` is in the stable release, so the union is a major for core); the READMEs of core, engine and `@dawcore/midi`; the engine's CLAUDE.md, whose line on the kind check describes an older one.

## Questions for the maintainer

1. **Place.** The tracks go where the element is and move with it, or at the end, as those of `loadMidi()`.
2. **A changed `src`** on a loaded `<daw-midi-file>`: nothing, with a warning (as `<daw-audio-clip>`), or its tracks are replaced (as `<daw-track src>`), which loses the user's edits to them.
3. **The names:** `<daw-midi-file>`, `start`, `musical-time`, `trackIds`, `retry()`, the two events.
