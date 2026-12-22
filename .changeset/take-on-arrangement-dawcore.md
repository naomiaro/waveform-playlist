---
'@dawcore/components': patch
---

`<daw-editor>`: `pause()`, `play()`, `stop()` and Escape act on a running take too, as the Play/Pause and Stop buttons do and as in the React editor (#1294). `pause()` paused playback alone, and `stop()` and Escape left the take recording. `pauseRecording()` and `resumeRecording()` still act on the take alone.

During a take, also while it is paused, the playhead cannot be moved: a click or a drag on the timeline, `seekTo()`, `setSelection()`, a play of an annotation, `0` and `play(time)` elsewhere do nothing, and a loop does not wrap (its setting stays). After a Stop the playhead is where the take's playback began, not where it was last resumed, and a split during playback no longer changes where a Stop returns to. An overdub started while the editor plays goes on with that playback. A stop while a take is starting cancels it at once. `<daw-stop-button>` sends one `daw-stop` for an overdub (it sent two).

Needs `@waveform-playlist/engine` 16.0.0-next.5 or later (`arrangement.takes`); `engine.setTrackRecording()` is removed.
