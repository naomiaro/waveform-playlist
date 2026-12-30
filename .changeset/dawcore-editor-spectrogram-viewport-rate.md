---
'@dawcore/components': patch
---

`<daw-editor>` sends its sample rate (the playout adapter's AudioContext rate) with the spectrogram viewport, and re-sends the viewport when that rate changes, so the spectrogram can convert pixel-derived sample positions into a clip buffer's rate when the two differ (#1263).
