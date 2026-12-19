---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@waveform-playlist/browser': patch
---

`resumesAnnotationPlay(request)` and its type `AnnotationPlayResume` (core): whether a Play after a Pause carries on a play of an annotation to its end. Both editors decide it with this one rule: an open-ended play from the cursor, continuous play off, the cursor still inside the annotation as it is now (#1082).

`<daw-editor>`: a Play from the cursor after a Pause carries on a play of an annotation (`playActive()`, a click or Enter on a box or a list row, with the track's `continuous-play` off) to the annotation's end, and the cursor then returns to where that play began, as in the React editor. Before, the resumed play ran on past the annotation's end. A Stop, a `seekTo()`, a click on the timeline, a new selection (a drag or `setSelection()`) or the removal of the last track (the cursor goes to 0) while paused end it, and a resume needs the track still in the editor; a play from another position or with an end of its own, a play of another annotation and a play while a take records (a recording's overdub starting or resuming) are plain. Other bounded plays (`play(start, end)`) still do not keep their end across a pause. The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.7 <16.0.0-0`, the first core with `resumesAnnotationPlay`.

`WebAudioProvider` and `MediaElementProvider` decide the same with core's `resumesAnnotationPlay`. `WebAudioProvider`: a play while a take records onto a track (a take the app has marked with `setRecordingActive(true, trackId)` or `useRecordingSession`: a recording start or resume) no longer carries on a paused play of an annotation; it is a plain play from the cursor, as before #1080.
