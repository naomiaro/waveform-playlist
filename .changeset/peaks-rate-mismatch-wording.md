---
'@waveform-playlist/core': patch
'@waveform-playlist/playout': patch
'@waveform-playlist/browser': patch
---

The warnings for pre-computed peaks at another sample rate say what each editor does with them: `WebAudioProvider` draws them scaled to fill the clip, and `<daw-editor>` draws the waveform from the decoded audio instead. `createClipFromSeconds` said the peaks "may be recomputed from decoded audio", and playout's `configureGlobalContext` said they "will fall back to worker", which is true of `<daw-editor>` only. The `sampleRate` prop's description of `WebAudioProvider` is corrected the same way. No behaviour changes.
