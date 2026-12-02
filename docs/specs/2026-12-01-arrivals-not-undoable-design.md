# What the page or app adds is not an undo step (#994)

Issue #994 (dawcore) and the same rule in React. Decisions are the maintainer's, 2026-12-01, in the session that wrote this file. Facts marked "read" were read in the source, not run.

## The rule

A track or clip the page (dawcore markup, page script) or the app (React code calling the arrangement) **adds** is part of the page's content, like a project a DAW opens: it is not an undo step, and no Undo takes it out. What the **user** does is an undo step: a drag, a trim, a split, the mixer, a recorded take, a file dropped on the editor, the remove button.

Other DAWs, read in their source (not run): opening a project is never a step in any of the five; a user's import or drop is one step per gesture in Audacity (`ProjectFileManager.cpp:1208`, "Imported multiple files" in Audacity 4), Zrythm (`FileImporter` `ScopedMacro "Import Files"`), openDAW (one `editing.modify` per drop) and Ardour (`Operations::insert_file` for the clips; Ardour's tracks are outside its history); wam-studio records none.

## Owner table

| State | Stored where (every place) | Who writes each place | Owner | How others change it |
| --- | --- | --- | --- | --- |
| tracks and clips | the arrangement's current tracks; every saved state: undo and redo steps, an open transaction's base, an open gesture's `before` | the arrangement only | the arrangement | its methods |
| what the page declares | dawcore: `<daw-track>` / `<daw-clip>` markup (`_pending` until entry, `_extras`); React: nothing (the app calls the arrangement) | the page / the app | the page | — |

No row has two places. The change is which arrangement writes are undo steps.

## Decisions

| # | Question | Answer |
| --- | --- | --- |
| D1 | An app's `arrangement.addTrack`, a new `arrangement.addClip` | No undo step by default; `{ undoable: true }` for a user edit |
| D2 | Removals | `removeTrack` / `removeClip` keep one step by default (in React almost every removal is a user's Delete click); `{ undoable: false }` (exists) removes for good. dawcore passes it for an element the page removes |
| D3 | dawcore's own ways of adding | A file dropped on the editor: one step per drop. `loadFiles()` / `loadMidi()`: one step per call. `editor.addTrack()` / `addClip()`: no step |
| D4 | An add whose id an older saved state uses (the user removed `drums`, the page adds a new `drums`) | The new one takes the id: the old track (or the old clip of that track) is taken out of every saved state first, and a step that then changes nothing is dropped |
| D5 | An added clip that would overlap another clip in an older saved state | Left out of that state: it is in every saved state where it fits. An Undo of the edit that made room takes it out with it; Redo brings it back |
| D6 | Where an added track goes in an older saved state | After the nearest track before it (in the current order) that the state holds; first when there is none |

## Engine (`@waveform-playlist/engine`)

### API

```ts
interface AddTrackOptions {
  index?: number;
  /** true: one undo step. Left out: no step; the track is written into every saved state. */
  undoable?: boolean;
}
interface AddClipOptions {
  /** true: one undo step. Left out: no step; the clip is written into every saved state where it fits. */
  undoable?: boolean;
}
interface Arrangement {
  addTrack(track: ArrangementTrack, options?: AddTrackOptions): void;
  /** New. Add a clip at the end of a track's clips. */
  addClip(trackId: string, clip: AudioClip | LoadingClip, options?: AddClipOptions): void;
}
```

`EditorEngine.addTrack(track)` delegates and keeps its signature (no options, as today for the engine's methods): it is no step now. On `main`, `PlaylistEngine.addTrack` pushed an undo step: an upgrade-guide entry (rides the engine's pending major, #957's rename).

`addClip`: checks as `updateTrack` does on the track with the clip appended (kind, unique clip ids, no overlap, in that order, all before any change). An id no track has changes nothing (as `updateTrack` and `removeClip`). With `{ undoable: true }` it is `updateTrack(trackId, t => ({ ...t, clips: [...t.clips, clip] }))`.

Attach key: the interface the engine reaches by key changes (`addTrack`'s meaning, `addClip`), so `/v3` → `/v4`.

### The write-through (no step)

Pure functions in `history.ts`, as the purge and `writeThrough` are; the arrangement applies them to the current state, each undo and redo step, an open transaction's base (not marked changed) and an open gesture's `before`.

**A track** (`stateWithTrack(track, currentOrder)`):

1. D4: when any saved state holds a track of that id, `stateWithoutTrack(id)` over every saved state first (the current state cannot: the duplicate check refused it).
2. Insert the one ingested track object (shared by every state) after the nearest track before it in the current order that the state holds; first when none (D6). The current state uses `index` as today.
3. Its mixer entry is seeded in each state's Map from the track's fields (`seedMixer`), memoized per Map.
4. Memoized per tracks array and per state, so states that shared an array go on sharing one.
5. `dropRepeats` after (a step that only removed the old id changes nothing now).

**A clip** (`stateWithClip(trackId, clip)`):

1. D4: a clip of that id in the track in any saved state is purged first (`stateWithoutClip` by id over the saved states).
2. In each state whose track of that id exists and where the clip does not overlap the track's clips (`findClipOverlap`, the entry check's rule), the track gets the one ingested clip object at the end of its clips (D5); a state without the track, or where it overlaps, is the same object.
3. Memoized per track object (states sharing a track go on sharing the new one) and per state.
4. `dropRepeats` after.

Announced as today: `'add'` / `'update'` with `tracksVersion + 1`; the history is not pushed and redo is kept. A gesture goes on when the step on top is the mapped step it joined (the rule of `_writeMixerThrough`), else it is dropped. Sources: the clip is named in every state that holds it (`_heldStates` at `_emit`). Pan laws: `_decidePanLaws` over all states at the end of the switch, as today.

Loading clips of unknown length: their span is their start sample (`trackClipSpans`); when their audio arrives `fitArrivals` cuts them per state against that state's neighbours, as today.

## React (`@waveform-playlist/browser`, `recording`, website)

- The library adds one thing itself: a recorded take (`useIntegratedRecording`, `updateTrack`): still one step. Nothing in the packages calls `addTrack`, `removeTrack` or `removeClip`.
- Examples: demo content loaded with `addTrack` (MobileMultiClip, WaveformData, MIDI, MIR spectrogram, Annotations, Effects, NewTracks, Recording) now makes no step; the `clearHistory()` after a first load (`dawcore-midi/README.md`) goes. A file-drop handler passes `{ undoable: true }` inside one `beginTransaction` / `commitTransaction` per drop. The Delete buttons are unchanged (removal default).
- `useCreateArrangement(init)`: unchanged (no history at creation).

## dawcore (`@dawcore/components`)

| The page or user… | Before | After |
| --- | --- | --- |
| a `<daw-track>` enters (load or later, editor defined late, a late `<daw-clip>`) | none at load into an empty history (`clearHistory`), else one step | no step; `_flushTrackEntries` no longer clears the history |
| appends a `<daw-clip>` to a live track | one step | no step (left out of older states where it overlaps) |
| a `<daw-track>` entering with a `<daw-clip>` the page moved in from another track | one step for both | the track and its own clips: no step; the move (out of the other track, into this one): one step |
| moves a `<daw-track>` / `<daw-clip>` | one step | one step (a move is a request, not an arrival) |
| removes a `<daw-track>` / `<daw-clip>` | one step (none when its track or clip was already gone) | no step, gone for good (`undoable: false`); also while a handed-in arrangement is set |
| `editor.addTrack()` / `addClip()` | one step | no step |
| drops files on the editor | one step per file | one step per drop |
| `loadFiles()` / `loadMidi()` | one step per file / per track | one step per call |
| `editor.removeTrack()` / `removeClip()`, `<daw-remove-track-button>` | one step | one step |
| a file that cannot be loaded, an aborted call | removed for good | removed for good (the call's step changes nothing then and is dropped) |

"One step per drop / per call": the call's tracks enter inside one transaction on the arrangement played, and a failed file is then removed with `undoable: false`. Whether that needs the files to enter together (today each file waits for the one before to load) is settled in the plan, from `file-loader.ts` and `_addDroppedFile`.

An Undo no longer takes out a page track or clip, so `:state(detached)` from "an Undo of its arrival" no longer happens for page elements; it still follows a refusal, a removal through the arrangement, a handed-in arrangement, and an Undo of a move.

## Doc surfaces

- engine: `types.ts` JSDoc, `engine/CLAUDE.md` (Arrangement-only API, Undo/Redo, attach keys `/v4`), `engine/README.md`
- `website/docs/llm-reference.md` (Arrangement interface), `website/docs/react/upgrading.md` (engine `addTrack` is no step), the React guide that covers undo / the arrangement, `llms.txt` if it describes undo of adds
- dawcore: `COMPONENTS.md` (`addTrack`, `addClip`, `loadFiles`, Detached, "Loading does not clear the history", data elements), `README.md`, `notes/tracks-and-loading.md`, `dawcore/CLAUDE.md` (#981 paragraph), `docs/specs/web-components-migration.md` ("What the page does, and what follows")
- `packages/dawcore-midi/README.md`, `CLAUDE.md` (the `clearHistory` line)
- root `README.md` examples if a description changes
- changesets: engine (pending major: correct `arrangement-owns-tracks.md` / `arrangement-add-track-index.md` wording), dawcore (patch), browser untouched unless docs only; grep `.changeset/` for "undo step" next to add / arrival

## Tests

- engine: no-step add (track and clip) is in every state; Undo / Redo / abort keep it; redo kept; D4 purge and step drop; D5 overlap left out per state; D6 order after reorder; gesture goes on; transaction base not marked changed; sources named; `{ undoable: true }` is one step; attach key `/v4`.
- dawcore: each row of the table above (happy-dom), and an e2e for a page append + Undo in Chromium.
- browser: the example pattern (drop in one transaction) through `renderWithArrangement` if a hook is involved; otherwise engine tests cover it.
