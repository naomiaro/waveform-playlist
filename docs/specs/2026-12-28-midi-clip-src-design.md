# `<daw-midi-clip src>`: a clip that loads its notes from a MIDI file

Status: draft for review. Nothing is built. The names are proposals until the maintainer has approved them. For #1234. Everything under "Today" was read in the source at 0a1ba8575; nothing was run.

## Goal

```html
<daw-track kind="midi" name="Bass">
  <daw-midi-clip src="/song.mid" midi-track="1" start="2"></daw-midi-clip>
</daw-track>
```

The page declares a MIDI clip as it declares an audio clip. Both editors get the behaviour, since the arrangement owns it.

Not the goal: adding a whole song. `editor.loadMidi()` and `loadMidiTracks()` with `addMidiTracks()` stay for that: they make a track per track of the file and can give the song its tempos.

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

Rejected: the element or the editor loads the file and then sets `midiNotes`. The arrangement would hold an empty clip that looks loaded. An Undo during the load could bring back the empty one, the length would be wrong until the notes came, and pending, failed and retry would need a second owner. React would have none of it.

## The data

```ts
/** A MIDI clip whose notes are not loaded yet. */
interface LoadingMidiClip {
  readonly kind: 'midi';
  readonly id: ClipId;
  readonly src: ClipSource;
  /** Which track of the file, from 0, counting those that have notes. Left out: see question 1. */
  readonly midiTrack?: number;
  // As on NewMidiClip, all optional; beats count before seconds
  readonly start?;
  duration?;
  offset?: number;
  readonly startBeat?;
  durationBeats?;
  offsetBeats?: number;
  readonly name?;
  color?: string;
  readonly midiChannel?;
  midiProgram?: number;
}
```

- The type of today's `LoadingClip` becomes `LoadingAudioClip`, and `LoadingClip` the union of both. `isLoadingClip` stays true for either; a new `isLoadingMidiClip` tells them apart by `kind: 'midi'`. `isMidiClip` stays "has notes".
- `kind` is needed: a loading clip has neither notes nor audio, and its file name proves nothing.
- `assertTrackKind` takes a loading MIDI clip on a MIDI track only.
- On entry its given times become beats at the song's tempo, by the rules of `spanOfNew`. A later tempo change before the notes arrive keeps its beats. This makes `startBeat` a field here, while an audio loading clip's beat stays in `_places`.
- When the file arrives, the clip becomes a `MidiClip` with the same id and the notes. `midiClipAt` works out its times. Without a length it ends with its last note, at least one quarter note long.
- A clip with no known length holds only its start until then, as an audio one does. Notes that run into the next clip are cut where that one starts, with one warning. This cut is counted in beats.
- The loaded clip does not keep `src`. Nothing reads it, and no state asks for the file again.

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
      readonly name: string;
      readonly notes: readonly MidiNoteData[];
      readonly channel: number;
      readonly programNumber: number;
    }[];
  }
  ```

- `@dawcore/midi` exports `loadMidiSource`, which fits it. A React app writes `useCreateArrangement({ loadMidiSource })`.
- `<daw-editor>` supplies one that imports `@dawcore/midi` when it is first called, with the install hint of `loadMidi()` when the package is missing. An arrangement that a page hands in may have none. The editor attaches its own for as long as it follows that arrangement, as an engine attaches its decode context: `arrangement.attachMidiLoader(load)` returns a function that detaches. One given at creation counts first.
- With no loader, a loading MIDI clip waits, as an audio one waits for a context.
- One load per file, however many clips name it. Each clip takes its own track.
- The MIDI files get a source loader of their own beside the audio one, with the same limits (`sourceTimeout`, `sourceStallTimeout`). `sources` lists both. It needs no audio context.
- A file that one clip names as audio and another as MIDI is one entry in `sources` today. Proposal: it is pending while either is, and failed when either failed.

## What fails, and how

| Case                                            | Result                                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| The file cannot be fetched or parsed            | The source fails; the clip stays, drawn failed; `daw-clip-error`; `retryTrack()` loads again |
| `@dawcore/midi` is not installed                | The same, with the install hint as the error                                                 |
| `midi-track` names no track of the file         | The clip cannot be made: failed, with how many tracks with notes the file has                |
| The file has no notes                           | Failed: "has no notes"                                                                       |
| `midi-track` is not a whole number of 0 or more | Ignored with a warning, as the other data numbers are                                        |
| `src` and `midiNotes` both given                | The notes count and the file is not loaded, as `srcObject` counts before `src`. One warning  |
| `src` with an empty text                        | No `src`: an empty MIDI clip, as today                                                       |

## The element

- `src` and `midi-track` (`midiTrack`) are read when the clip enters. A change on a live clip changes nothing, as for `<daw-audio-clip>`.
- `midi-channel` and `midi-program` count before the file's. Without them the clip takes those of its track of the file.
- While the file loads, `midiNotes` reads `null`. Afterwards it reads the notes and is live.
- `midiNotes` set while the file loads: the clip becomes a loaded one with those notes and lets the file go, in one undo step.
- Other edits on a loading clip do what they do on an audio one.
- `name` stays empty when the page gives none; the track's name is shown.
- Events, ready and announcements are those of an audio clip that loads.
- `editor.addClip(trackId, { src, midiTrack })` and `addTrack({ kind: 'midi', clips: [{ src }] })` take the same. `src` is therefore no longer an audio-only field in `wrongFieldError`.

## The song's tempo

A clip never gives the song the tempos of its file, also when the song has none. The notes follow the song. A clip is a part of a song, two clips could name files with different tempos, and by the approved rule a file gives its tempos only to a song with no tracks, while a clip is always on one.

## React

- The arrangement does the work, so a loading MIDI clip in a track loads by itself.
- Core gets `midiTrack({ src, midiTrack, … })` beside `audioTrack()`: see question 3.
- `WebAudioProvider` draws a loading MIDI clip of known length as a loading clip without peaks, as `<daw-editor>` does.

## Tests

- Engine: every state switches (undo, redo, an open transaction); one load for several clips; a tempo change, a neighbour's edit and a split of a neighbour while loading; the cut against the next clip, in beats; each failure and `retry`; a loader attached late, detached, and given at creation.
- A seeded random sequence of edits, loads that settle out of order, undos and tempo changes, against a model.
- dawcore: every row of both tables above; a move to another track and a reconnect while loading.
- React: the provider draws it and becomes ready.
- One browser test per editor with a real file: the notes drawn and the audio exported.

## Order of work

One PR: core types, engine, `@dawcore/midi`, dawcore, React, documentation.

## Questions for the maintainer

1. **A file with several tracks and no `midi-track`.** (a) All notes of the file in one clip; each note keeps its channel, but the clip has one program, that of the first track. (b) The clip fails and names the number of tracks. (c) The first track, silently. Proposal: (a), since `src` then plays the whole file.
2. **The attribute's name and value.** `midi-track`, a number from 0 that counts only tracks with notes, in the order `loadMidi()` adds them. By name is not offered: names repeat and can be empty.
3. **A React helper `midiTrack()`** in core, or only the loading clip written out.
4. **The union.** `LoadingClip` for both kinds, with `LoadingAudioClip` for today's shape.
