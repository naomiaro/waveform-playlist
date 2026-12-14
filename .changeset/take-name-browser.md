---
'@waveform-playlist/browser': minor
---

`WaveformRecordingState` has `clipName`: the live preview's header reads it (from `useIntegratedRecording`'s `recordingClipName`), trimmed, else `Recording…` with one ellipsis character, as in `<daw-editor>` (#1179). The header read `Recording...`. See the upgrade guide.
