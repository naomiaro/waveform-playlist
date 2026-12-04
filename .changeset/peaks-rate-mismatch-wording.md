---
'@waveform-playlist/core': patch
'@waveform-playlist/playout': patch
'@waveform-playlist/browser': patch
---

The warnings for pre-computed peaks at another sample rate say what the React editor does with them: it draws them scaled to fill the clip. `createClipFromSeconds` said the peaks "may be recomputed from decoded audio", and playout's `configureGlobalContext` said they "will fall back to worker"; neither happens. The `sampleRate` prop's description of `WebAudioProvider` is corrected the same way. No behaviour changes.
