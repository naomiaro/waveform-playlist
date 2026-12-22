---
'@waveform-playlist/recording': patch
---

`useIntegratedRecording`: a recording started inside a React transition no longer shows the last take's `recordingTrackId` and `recordingClipName` for a render, when that take had captured nothing or was still starting as the component was hidden (#1030). Internal: `useRecording`'s cleanup no longer resets refs that nothing reads before the next take writes them.
