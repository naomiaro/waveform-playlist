---
'@dawcore/transport': patch
---

`NativePlayoutAdapter.previewTempo(bpm, atTick?)` and `Transport.tickToTimeWithTempo(bpm, atTick?)` return the tick-to-seconds conversion as it would be after `setTempo(bpm, atTick)`, changing nothing (the tempo map is immutable). The engine uses it to refuse a tempo change that would move a clip to the limit of clip times (#1066). A tempo with no `atTick` on a map of several tempos, which `setTempo` refuses, previews the map as it is; a bpm or tick `setTempo` would reject throws.
