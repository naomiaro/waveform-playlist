---
'@dawcore/spectrogram': patch
---

Stop superseded spectrogram worker FFT computations at their next yield instead of computing remaining frames when a clip's audio is replaced or unregistered mid-computation.
