# Plan: what the page or app adds is not an undo step (#994)

Design: `docs/specs/2026-12-01-arrivals-not-undoable-design.md`. One PR (the parts are not each a finished state). TDD: each task writes its failing tests first.

## Task 1: engine — history functions

`packages/engine/src/arrangement/history.ts`:

- `stateWithTrack(track, order, id)` → `(state) => state`: D4 is NOT here (the caller purges first). Inserts `track` after the nearest track of `order` before `id` that the state holds, first when none; seeds the mixer entry (`seedMixer` per Map, memoized); memo per tracks array (+ Map) and per state. A state that already holds `id` is returned as it is (cannot happen after the purge; guard).
- `stateWithClip(trackId, clip, fits)` → `(state) => state`: appends `clip` to the state's track `trackId` when `fits(track)` (the caller passes `findClipOverlap`-based check at the clip's rate), memo per track object and per state; a state without the track is the same object.
- Tests (`arrangementArrivals.test.ts` in `src/__tests__`): shared objects stay shared, order rule after a reorder, overlap left out, mixer seeded per state.

## Task 2: engine — `addTrack` / `addClip`

`Arrangement.ts`, `types.ts`, `attach.ts`, `index.ts`:

- `AddTrackOptions.undoable?: boolean`; `AddClipOptions`; `Arrangement.addClip`.
- `addTrack`: checks as today, then `undoable === true` → today's path; else `_addEverywhere(enriched, index)`: purge `track.id` from saved states when any holds it (`purgeTrack` with the current state, which has none), then write `stateWithTrack` into history (`mapHistoryStates`), the base (not marked changed), the gesture's `before`; current tracks get the track at `index`; `seedMixer`; `dropRepeats`; gesture rule of `_writeMixerThrough`; `tracksVersion++`; emit `'add'`.
- `addClip(trackId, clip, options)`: unknown track → return. Build `next = { ...current, clips: [...current.clips, clip] }`, run the three asserts. `undoable === true` → `updateTrack(trackId, next-as-function)`. Else: purge a clip of that id from that track in saved states (`purgeClip` restricted to saved states: the current track has none), ingest the clip once (`_ingest` of the track with `held` = current clips, take the new clip object), current track replaced, `stateWithClip` over saved states with the overlap check, `dropRepeats`, gesture rule, `tracksVersion++`, emit `'update'` with `previous`.
- Attach keys `/v3` → `/v4` (`attach.ts`, the test that names them, `engine/CLAUDE.md`, `engine/README.md`).
- `EditorEngine.addTrack(track)` unchanged in signature: now no step. Check `EditorEngine` for a `_pushUndo` of its own and for tests that expect a step (`adapterCalls.test.ts`, `undo` tests): each changed expectation gets a `// Rule (#994): …` comment saying what it was.
- Tests: no-step add survives Undo, Redo, abort; redo kept; `{ undoable: true }` is one step; D4 (removed then re-added id: the removal step is dropped, `canUndo` false when it was the only one); D5 per state; D6; gesture goes on; transaction base gets it, not marked changed; sources: an added loading clip is fetched once and stays named after Undo; `subscribe` told once; adapter told once (`'add'` / `'update'`); a refused add changes nothing (history included).

## Task 3: dawcore

`packages/dawcore/src/elements/daw-editor.ts`, `interactions/file-loader.ts`, `interactions/midi-loader.ts`:

- `_flushTrackEntries`: drop `historyWasEmpty` / `clearHistory`. Page tracks and `editor.addTrack()` tracks: `addTrack(…, { index })` (no step). Tracks queued by a user call (a drop, `loadFiles`, `loadMidi`) carry a group (`_entryGroups: Map<string, object>`); per group, `_inOneStep([arrangement], …)` with `{ undoable: true }`.
- `_enterTrack` with moved-in clips: the track enters with no step WITHOUT the clips other tracks hold; then one step (`_inOneStep`): take them out of their tracks and `addClip(trackId, held, { undoable: true })` each (refusals as today).
- A `<daw-clip>` arriving in a live track (`_onClipConnected` and the late-defined clip): `arrangement.addClip(trackId, clip)` (no step) instead of `updateTrack`. A `<daw-clip>` moved between live tracks stays one step.
- `editor.addClip()`: no step.
- Page removals: the observer's `<daw-track>` removal and `<daw-clip>` removal (and the reconnect sweep) remove with `{ undoable: false }`. `editor.removeTrack()` / `removeClip()` (and so `<daw-remove-track-button>`) stay one step: find the shared path (`_onTrackRemoved(trackId, fromPlayed)`, `_removeClipFromTrack`) and pass the choice in.
- `loadFiles`: queue every valid file first (one group), then await each entry and load in order; failures and aborts as today (`_discardTrack`, `undoable: false`). `loadMidi`: its concurrent `addTrack` calls go through the internal grouped add.
- Tests (happy-dom): each row of the design's dawcore table; `canUndo` false after a page load with late clips and appended tracks; Undo after a drop of 3 files takes all 3; a failed file of a drop leaves the step for the others; a drop where all fail leaves no step.
- e2e (Chromium): page appends a `<daw-track>` after load, Undo does nothing to it; drop/`loadFiles` of two files, one Undo takes both.

## Task 4: React examples and docs

- Website examples: file-drop handlers → `arrangement.beginTransaction(); files.forEach(f => arrangement.addTrack(audioTrack({ src: f }), { undoable: true })); arrangement.commitTransaction();` (check the arrangement's transaction API names). `RecordingExample` new-track button: `{ undoable: true }` if it is a user click.
- Remove `clearHistory()` after a first load where it exists (`dawcore-midi/README.md`, `dawcore-midi/CLAUDE.md`, examples, `COMPONENTS.md` advice).
- Docs per the design's list; upgrade guide entry (engine `addTrack`); `llm-reference.md`; lifecycle table in `web-components-migration.md`.
- Changesets: engine major (correct the pending ones' wording), dawcore patch, browser only if its README/types change. Grep `.changeset/` for "undo step" near add/arrival/append and correct.

## Task 5: checks and review

`pnpm build`, `pnpm typecheck`, `pnpm lint` (each its own call), package vitest suites (engine, dawcore, browser, recording), e2e (port 3000 rule), then the review rounds (skill `review-rounds`), learnings (CLAUDE.md, skills, notes), `git rm` this plan and the design before the merge.
