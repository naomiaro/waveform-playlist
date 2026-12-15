---
'@dawcore/components': patch
---

`<daw-editor>` reports a playout adapter that throws after the arrangement made a change on more edits (#1224), as it does for a track that enters, a `<daw-clip>` moved to another track and a split. The change stands; the editor logs the error and sends `daw-error` with `operation: 'adapter'`:

- a clip move or trim the user drops: then `daw-clip-move` or `daw-clip-trim`, as for a drop that worked (the error used to leave the pointer listener, with no event);
- `editor.updateTrack()`, and a mix or name set on a `<daw-track>` that has entered: every field given is applied (the call used to stop at the first field the adapter threw on), then the adapter's error is thrown;
- `editor.addClip()` of a clip whose audio is loaded already: the clip stays and the promise rejects with the adapter's error, as `addTrack()` does (it used to send `daw-clip-error`);
- `editor.undo()` and `editor.redo()`: then the adapter's error is thrown, as before.

A throw that changed nothing is the arrangement refusing the call: it is thrown as before, with no `daw-error`. A drag revert that throws while the editor is removed from the document no longer skips the rest of the editor's teardown (the drag's error is logged).
