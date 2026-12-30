---
'@waveform-playlist/annotations': minor
---

`AnnotationBox` takes `touchOptimized` (default false): with it a swipe that starts on an edge handle scrolls, for sensors that wait for a hold (#1264). `<AnnotationProvider>`'s boxes get it from the `touchOptimized` of `ClipInteractionOptions`.
