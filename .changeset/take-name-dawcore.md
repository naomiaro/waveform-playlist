---
'@dawcore/components': patch
---

A recorded take's name is core's rule, the same as in the React editor (#1179): `startRecording(stream, { clipName })` trims the name, and an empty or blank `clipName` is no name, so the preview's header reads `Recording…` and the clip is saved as `Recording`. A blank name was kept as given. Needs `@waveform-playlist/core` 14.0.0-next.25 or later.
