---
'@waveform-playlist/core': minor
---

New: `mixPeaksToMono(channelPeaks, bits)`, the mono mix of a clip's channel peaks (#1281): per pixel the mean of the channels' mins and the mean of their maxes, in a new `Int8Array` or `Int16Array` of `bits`. It is the one mix both editors draw for a clip drawn with one channel, and for the live preview of a take under `mono`.
