---
'@waveform-playlist/recording': patch
---

`useIntegratedRecording`: a recording started inside a React transition no longer shows the last take's `recordingTrackId` and `recordingClipName` for a render, when that take had captured nothing (#1030). Internal: `useRecording`'s cleanup no longer resets refs that nothing reads before the next take writes them.
