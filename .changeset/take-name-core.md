---
'@waveform-playlist/core': minor
---

New `recordedClipName(clipName)` and `recordingPreviewName(clipName)`, with `DEFAULT_RECORDING_CLIP_NAME` (`Recording`) and `DEFAULT_RECORDING_PREVIEW_NAME` (`Recording…`): the name a recorded take's clip is saved with and its live preview's header, in both editors. Each is the page's name for the take, trimmed, else the default; a name that is empty, only whitespace or not a string is no name (#1179).
