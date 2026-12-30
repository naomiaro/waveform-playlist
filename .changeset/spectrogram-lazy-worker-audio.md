---
'@dawcore/spectrogram': patch
---

Defer registering channel `k` audio data onto spectrogram pool workers `k >= 1` until the first non-mono `computeFFT` for a clip, avoiding unused channel buffer copies during mono-only workloads.
