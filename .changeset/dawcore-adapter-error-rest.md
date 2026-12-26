---
'@dawcore/components': patch
---

`<daw-editor>` sends one `daw-error` with `operation: 'adapter'` for every change its playout adapter threw on, in the order the adapter threw (#1237):

- also when audio arrives after its clip was added (only logged before), on a call the page makes on the arrangement itself (the call still throws), and on a change made from inside a listener while another is delivered (#1255; lost before when an earlier change of the same delivery failed too). These are sent in a microtask, or by the next edit of the editor's own, whichever comes first;
- an edit of the editor's own sends all of its errors before its method returns (called from inside a listener of the arrangement, its change reaches the adapter later, and so does the report). So `updateTrack({ volume, pan })` sends two when the adapter throws on both (the call threw at the first one), and a `<daw-clip>` moved between tracks sends two when the adapter throws on both halves of the move;
- `editor.bpm = x`: a tempo change that stands while the adapter throws on the tracks sent again for it is kept, with one `daw-error`. The editor went back to the old tempo, with a warning, while the engine and the clips were at the new one. A tempo the engine refuses still warns and changes nothing;
- two editors on one arrangement: only the editor whose adapter threw sends `daw-error`, and `addTrack()`, `addClip()` and `loadMidi()` reject for the editor's own adapter only.

What a listener does while the editor is still at work (a `daw-error` listener that aborts, swaps or undoes, for example):

- `loadFiles(files, { signal })`: an abort from a listener of an event the editor sends as it takes a failed file out (`daw-error`, `daw-track-removed`), or of the `daw-files-load-error` of a file it refuses by its type, ends the call as any abort does. The failed file, and each later file refused by its type, still got a `daw-files-load-error` before;
- `loadFiles()`: a listener that sets another `editor.arrangement` as a failed file is taken out no longer loses a track of the same id from it. After a swap from the `daw-files-load-error` of a refused file, the audio files after it fail with the swap's `AbortError` (one refused by its type keeps its own error). They entered the new arrangement before, and one that could not be decoded was listed in `loaded`;
- an aborted `loadFiles()` leaves no track in the undo history that a listener had removed as it entered; an Undo brought it back;
- no `daw-track-removed` when a listener of the removal brought the track back with an Undo (of `editor.removeTrack()`), or swapped out the arrangement the track was taken from. It was also sent for a track the arrangement played holds. The page removing its `<daw-track>` while an arrangement of the app's is played takes the track out of the editor's own, and sends it whatever a listener swaps.

Needs `@waveform-playlist/engine` 16.0.0-next.4 or later (the `adaptererror` event).
