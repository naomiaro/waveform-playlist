---
'@waveform-playlist/core': minor
'@dawcore/react': patch
'@dawcore/components': patch
---

The console warning about a loaded clip with no audio and no waveform data is written once for as long as the clip has nothing, and only in development. A clip that had something in between, or was taken away and comes back, is told of again. It was written again for every such clip on each change of the tracks, in production too. Both editors now write the same message: `[waveform-playlist] Clip "<id>" has no audio data or waveform data: it is drawn blank`. `WebAudioProvider` now also writes it for a clip whose `waveformData` cannot be used (no valid sample rate, duration or scale), as `<daw-editor>` does.

`@waveform-playlist/core` exports the two rules both editors use: `usableWaveformData(clip)`, a clip's `waveformData` when it can be drawn from, and `warnClipsWithNothingToDraw(tracks, told?)`, that warning.
