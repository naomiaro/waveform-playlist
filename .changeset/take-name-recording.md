---
'@waveform-playlist/recording': minor
---

`useIntegratedRecording`'s `startRecording({ clipName })` names the take, as `<daw-editor>`'s `startRecording(stream, { clipName })` does (#1179). The clip is saved with that name, trimmed, else `Recording`; it was named `Recording` and the time it stopped in the user's locale (`Recording 10:23:45 AM`). The hook returns `recordingClipName`, the name the running take was started with (`null` without one or when no take runs), to pass on as the preview's `recordingState.clipName`. New type `StartRecordingOptions`. See the upgrade guide.
