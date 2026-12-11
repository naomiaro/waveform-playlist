---
'@waveform-playlist/recording': major
---

`useIntegratedRecording`'s `startRecording()` refuses a take before the playlist's first ready (#1203), with the hook's error `Cannot start recording: the playlist is not ready yet. …`, and resolves `false`; before, it recorded, and an overdub played the tracks that had loaded. The rule is engine's `takeRefusal`, which `<daw-editor>` uses too; read `arrangement.canPlay` (or `useIsPlaying().canPlay`) to show a record button as unavailable. A nameless track is now named "Untitled" in its refusals, as in `<daw-editor>`, where the track's id was named before. See the upgrade guide, "Recording waits for the first ready".
