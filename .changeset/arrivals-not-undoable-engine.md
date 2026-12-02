---
'@waveform-playlist/engine': major
---

What the page or the app adds is not an undo step (#994). `arrangement.addTrack(track, options?)` and `engine.addTrack(track, options?)` make no undo step unless `{ undoable: true }`: the track is written into every undo and redo state (and an open transaction's base), so no undo, redo or abort takes it out, and the redo steps are kept. In an older state it goes after the nearest track before it that the state holds (first when none), with its mix; an older state that holds another track of its id loses that track first, and a step that then changes nothing is dropped. `{ undoable: true }` is one undo step, as `addTrack` always was.

New: `arrangement.addClip(trackId, clip, options?)` adds a clip at the end of a track's clips, checked as `updateTrack` checks a track (kind, clip id, overlap; an unknown track changes nothing). No undo step unless `{ undoable: true }`: the clip is written into every saved state that holds its track, except one where it would overlap a clip of the track (an Undo of the edit that made room takes it out, a Redo brings it back). New type `AddClipOptions`; `AddTrackOptions` has `undoable`. New: `arrangement.inTransaction` (read-only), true while a transaction is open, so that code grouping its own changes can join an open transaction instead of replacing it.

`removeTrack` and `removeClip` are unchanged: one undo step; the arrangement's take `{ undoable: false }` (no step, gone for good), `engine.removeTrack` takes no options.

The arrangement's attach keys move to `/v4`: an engine and an arrangement from copies of this package on either side of this change refuse each other.

Find: code that calls `addTrack` for a user's own edit (a dropped or picked file, a "new track" button) and expects Undo to take the track out. Replace with: `addTrack(track, { undoable: true })`; for several tracks of one gesture, inside `beginTransaction()` / `commitTransaction()` (one step). Find: `clearHistory()` called after loading the starting tracks so that Undo removes nothing: no longer needed.
