---
'@dawcore/spectrogram': patch
---

`SpectrogramOrchestrator`: when the retry after an FFT cache miss finds its computation dropped (the clip's audio was replaced or removed while it ran), only that group is skipped, as on a first try. The rest of the track's groups are drawn, where they used to be left out of the pass, and `viewport-ready` fires for a track whose clip was removed meanwhile, where it did not (#1031). A cache miss of a clip that was itself replaced or removed is not retried any more: the retry asked for the clip's old part once more, and drew a removed clip again.
