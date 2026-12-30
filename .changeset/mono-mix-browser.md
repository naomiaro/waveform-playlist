---
'@waveform-playlist/browser': patch
'@waveform-playlist/webaudio-peaks': patch
---

Under `mono`, the live preview of a take with more than one channel draws the mix of its channels, as the take is drawn once it is a clip and as `<daw-editor mono>` draws its preview (#1281). It drew the take's first channel, so the waveform changed shape when recording stopped. The mix is core's `mixPeaksToMono`, which the `.dat` loader and webaudio-peaks' `makeMono` now call too (their results are unchanged, except that `makeMono([])` returns one empty channel where it threw).
