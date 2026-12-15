---
'@dawcore/components': patch
---

`<daw-editor>` reports a playout adapter that throws on a change the arrangement made, on every edit (#1224) and on a recording's take (#1118), as it does for a track that enters, a `<daw-clip>` moved to another track and a split. The change stands; the editor logs the error, sends `daw-error` with `operation: 'adapter'`, and the call returns as for a change that worked:

- a clip move or trim the user drops: then `daw-clip-move` or `daw-clip-trim` (the error used to leave the pointer listener, with no event);
- `editor.updateTrack()`, the track controls and a `<daw-track>` property set, for a change that reaches the adapter (the mix; a rename only when the adapter threw on the last track change sent to it): every field given is applied (the call used to throw at the first field the adapter threw on);
- `editor.updateClip()` and a `<daw-clip>` property set: no `daw-clip-error` (one was sent for a change that stood);
- `editor.removeTrack()`, `editor.removeClip()`, and the page removing a `<daw-track>` or a `<daw-clip>`: a track's removal finishes and sends `daw-track-removed` after `daw-error` (for a track or clip with an element, the error used to be thrown, uncaught, from the editor's observer of its children; for one with no element, from the call; nothing was sent either way); a file `loadFiles()` takes out is reported the same way;
- a `<daw-track src>` change;
- `editor.undo()` and `editor.redo()` (they used to throw), and their keys in `<daw-keyboard-shortcuts undo>` (one `daw-error`, where a key used to send `daw-error` with `operation: 'keyboard-shortcut'`); an app transaction they abort first is its own call, reported on its own, and the Undo or Redo still runs;
- a recording's take: it is saved with its peaks, its dropped tails get their `daw-clip-error`, and `daw-recording-clip-add` follows (the editor used to send `daw-recording-error` and drop the take's peaks); the take's mute as it starts and as it stops: the take goes on and is saved (a throw used to end the take with `daw-recording-error` at the start, and lose it, with `daw-recording-error`, at the stop).

`editor.addClip()` of a clip whose audio is loaded already keeps the clip and rejects with the adapter's error, as `addTrack()` and `loadMidi()` do (it used to send `daw-clip-error`). A throw that changed nothing is the arrangement refusing the call: it is thrown, or sent as `daw-clip-error` for a clip change, as before, with no `daw-error`. The adapter throwing when audio arrives after a load is still only logged by the engine (#1237). A drag revert that throws while the editor is removed from the document no longer skips the rest of the editor's teardown (the drag's error is logged). Needs `@waveform-playlist/engine` 15.1.0-next.0 or later (`callPastAdapter`).
