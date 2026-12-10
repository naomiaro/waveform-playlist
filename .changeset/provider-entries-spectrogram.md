---
'@waveform-playlist/spectrogram': patch
---

`SpectrogramProvider` and its menu items read the `WebAudioProvider` hooks from `@waveform-playlist/browser/web-audio`, where they moved (#892), so this version needs the `@waveform-playlist/browser` that has that entry.
