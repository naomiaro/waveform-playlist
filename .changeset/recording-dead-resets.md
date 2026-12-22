---
'@waveform-playlist/recording': patch
---

Internal: `useIntegratedRecording` and `useRecording` no longer reset state and refs that nothing reads before the next take writes them (#1030). No change in behaviour.
