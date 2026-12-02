---
'@dawcore/components': patch
---

What the page adds is not an undo step (#994), and what the page removes is gone for good.

- A `<daw-track>` the page adds, at load or later, a `<daw-clip>` the page appends (also one defined after its track entered), and a track or clip from `editor.addTrack()` / `editor.addClip()` make no undo step: no Undo takes them out. The editor no longer clears the history after the page's first tracks enter.
- A `<daw-track>` or `<daw-clip>` the page removes is gone for good, with no undo step: no Undo brings its track or clip back. `editor.removeTrack()` / `editor.removeClip()` (and `<daw-remove-track-button>`) stay one undo step, also when they remove the element.
- `editor.addTrack(config, options)` and `addClip(trackId, config, options)` take `options.undoable` (`EditorCallOptions`): `true` makes the add one undo step, for a user's own "Add track" button (an `addClip` on a track still waiting to enter arrives with the track, with no step of its own).
- A file drop, a `loadFiles()` call and a `loadMidi()` call are one undo step for all the tracks they add (a drop of three files was three). `loadFiles(files, { undoable: false })` and `loadMidi(src, { undoable: false })` add with no step, for content the page loads itself (no `clearHistory()` after it). The files of one call are added together and load side by side; a file that cannot be loaded is still removed with no undo step. When the app has a transaction open on the arrangement (`arrangement.inTransaction`), the editor's own groups (a drop, a load call, a page removal, a page move of a `<daw-clip>` or a `<daw-track>`) join it instead of replacing it.
- A `<daw-track>` that enters with a `<daw-clip>` the page moved in from another track arrives with no step; the move is one step.
- A page element is no longer detached by an Undo of its arrival (there is none): it is detached by a removal made on the arrangement, a refusal or a handed-in arrangement, and a `<daw-clip>` also by an Undo back to a state where its clip would overlap another clip of the track (a Redo makes it live again).
