---
'@waveform-playlist/engine': patch
---

`EditorEngine`'s default sample rate, zoom and zoom levels are `@waveform-playlist/core`'s `DEFAULT_SAMPLE_RATE`, `DEFAULT_SAMPLES_PER_PIXEL` and `DEFAULT_ZOOM_LEVELS` (48000, 1024, 256 to 8192, as before) (#1181). A loading clip's duration and a decoded buffer's rate are checked with core's `isPositiveFinite` (the same values pass). The peer range on `@waveform-playlist/core` starts at 14.0.0-next.16, the first version with these names.
