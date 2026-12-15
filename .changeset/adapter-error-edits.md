---
'@dawcore/components': patch
---

`<daw-editor>` reports a playout adapter that throws after the arrangement made a change on every edit (#1224), as it does for a track that enters, a `<daw-clip>` moved to another track and a split. The change stands; the editor logs the error, sends `daw-error` with `operation: 'adapter'`, and the call returns as for a change that worked:

- a clip move or trim the user drops: then `daw-clip-move` or `daw-clip-trim` (the error used to leave the pointer listener, with no event);
- `editor.updateTrack()`, the track controls and a mix or name set on a `<daw-track>`: every field given is applied (the call used to throw at the first field the adapter threw on);
- `editor.updateClip()` and a `<daw-clip>` property set: no `daw-clip-error` (one was sent for a change that stood);
- `editor.removeTrack()`, `editor.removeClip()`, and the page removing a `<daw-track>` or a `<daw-clip>`: a track's removal finishes and sends `daw-track-removed` after `daw-error`; a file `loadFiles()` takes out is reported the same way;
- a `<daw-track src>` change;
- `editor.undo()` and `editor.redo()`, and their keys in `<daw-keyboard-shortcuts undo>` (one `daw-error`, where a key used to send `daw-error` with `operation: 'keyboard-shortcut'`).

These calls used to throw the adapter's error, and now return normally. `editor.addClip()` of a clip whose audio is loaded already keeps the clip and rejects with the adapter's error, as `addTrack()` does (it used to send `daw-clip-error`). A throw that changed nothing is the arrangement refusing the call: it is thrown as before, with no `daw-error`. A drag revert that throws while the editor is removed from the document no longer skips the rest of the editor's teardown (the drag's error is logged). Needs `@waveform-playlist/engine` 15.1.0-next.0 or later (`callPastAdapter`).
