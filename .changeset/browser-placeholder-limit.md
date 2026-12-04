---
'@waveform-playlist/browser': patch
---

A loading clip whose offset or end in the source is at or past the limit of clip times (2^22 s; #1066) has no placeholder box, as one whose end on the timeline is there (core's `loadingClipSpan`).
