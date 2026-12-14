---
'@waveform-playlist/recording': major
---

`useIntegratedRecording`'s `startRecording({ clipName })` names the take, as `<daw-editor>`'s `startRecording(stream, { clipName })` does (#1179). The clip is saved with that name, trimmed, else `Recording`; it was named `Recording` and the time it stopped in the user's locale (`Recording 10:23:45 AM`). The hook returns `recordingClipName`, the name the running take was started with (`null` without one or when no take runs), to pass on as the preview's `recordingState.clipName`. New type `StartRecordingOptions`. `UseIntegratedRecordingReturn` has the new required field `recordingClipName`, and `startRecording` passed as a click handler (`onClick={startRecording}`) no longer typechecks: call it from an arrow function. See the upgrade guide.

A second `startRecording()` made after the first resolved and before the next render is refused, and the running take keeps its track, its start position and its name; before, the take was saved on the track and at the position of the refused start, and `recordingTrackId` read `null` while it ran.
