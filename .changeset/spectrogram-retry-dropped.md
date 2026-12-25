---
'@dawcore/spectrogram': patch
---

`SpectrogramOrchestrator`: when the retry after an FFT cache miss finds its computation dropped (the clip's audio was replaced or removed while it ran), only that group is skipped, as on a first try. The rest of the track's groups are drawn, where they used to be left out of the pass (#1031).
