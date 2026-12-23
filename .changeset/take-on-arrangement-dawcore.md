---
'@dawcore/components': patch
---

`<daw-editor>`: a take cannot be paused and starts only at rest, and what pauses or stops playback ends and saves it, as in the React editor (#1294). `pauseRecording()`, `resumeRecording()`, `togglePauseRecording()`, `isRecordingPaused` and the `daw-recording-pause` / `daw-recording-resume` events are removed: end the take and record a second one.

`pause()`, `stop()`, the Play/Pause and Stop buttons, Space, Escape and `stopRecording()` end the take and stop the playback that runs with it, and the playhead returns to where the take began. `editor.pause()`, `editor.stop()` and Escape left the take recording. `<daw-play-pause-button>` reads "Stop" during a take (new slot `stop`). `stopRecording()` resolves once the take's clip is on its track, and cancels a take that is still starting at once.

A playback that fails (a refused overdub, an adapter that throws) ends and saves the take, with the playhead where it began and a `daw-error`.

The `start` option of `startRecording()` is removed: a take is placed at the playhead, so call `seekTo()` first; from plain JavaScript it is ignored. A start with no track selected sends `daw-recording-error` with `trackId: null` (it only warned), so `DawRecordingErrorDetail.trackId` is `string | null`.

`startRecording()` while the editor plays, with or without `overdub`, is refused with a warning and a `daw-recording-error`, and playback goes on; `<daw-record-button>` is unavailable (`aria-disabled`) meanwhile, while a play waits for the audio context, and during a take until it is saved, which it still shows. During a take the playhead cannot be moved: a click or a drag on the timeline, `seekTo()`, `setSelection()`, a play of an annotation, `0` and `play(time)` elsewhere do nothing, and a loop does not wrap (its setting stays). A split during playback no longer changes where a Stop returns to. `<daw-stop-button>` sends one `daw-stop` for an overdub (it sent two).

Setting `editor.arrangement` during a take ends the take and saves it into the arrangement it was started on; it was refused with a warning. A take whose arrangement was swapped out while its peaks were made is no longer lost. Taking the editor off the page during a take, or moving it, also ends and saves the take, whole (its audio was discarded with a `daw-recording-error`). `daw-recording-complete` then fires on the element, not on the document.

A press on `<daw-record-button>` while it is unavailable reaches no listener the page added to the element, a capture listener included. Escape goes before the annotation keys during a take and no longer while the take is being saved, as in the React editor.

Needs `@waveform-playlist/engine` 16.0.0-next.5 or later (`arrangement.takes`); `engine.setTrackRecording()` is removed.
