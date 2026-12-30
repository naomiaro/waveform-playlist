---
'@waveform-playlist/spectrogram': patch
---

`SpectrogramProvider`: the spectrogram of a clip whose buffer is at another sample rate than the context is drawn under the time it plays at (#1263). Before, a 44.1 kHz buffer in a 48 kHz context was read at positions about 9% too far on, so sounds were drawn earlier than they play. The spectrograms are also drawn again when the context's rate changes.
