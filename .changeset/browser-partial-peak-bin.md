---
'@waveform-playlist/browser': patch
---

Keep each channel's minimum and maximum in the last partial bin of a 16-bit waveform. Previously, the last channel overwrote the first channel's peaks and the other channels showed silence in that bin.
