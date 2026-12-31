---
'@dawcore/react': patch
'@dawcore/components': patch
---

The console warning about a loaded clip with no audio and no waveform data is written once for each clip, and only in development. It was written again for every such clip on each change of the tracks, in production too. `WebAudioProvider` now also writes it for a clip whose `waveformData` cannot be used (no valid sample rate, duration or scale), as `<daw-editor>` does.
