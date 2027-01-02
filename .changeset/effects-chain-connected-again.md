---
'@dawcore/transport': patch
'@waveform-playlist/playout': patch
---

`connectTrackEffects()` with the chain that is connected already no longer lets go of it first. `<daw-editor>` connects the chain of every track again after an edit, and now and then a track with effects missed 128 samples then (2.7 ms at 48 kHz) and could stay that much behind the others until the next play.
