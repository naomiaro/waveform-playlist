---
'@waveform-playlist/core': minor
'@dawcore/react': patch
'@dawcore/components': patch
---

`WebAudioProvider` without a `sampleRate` prop draws at the rate of the audio its tracks hold until its first adapter exists (the first loaded clip with an `audioBuffer`, else 48000), as `<daw-editor>` does; it assumed 48000. A clip whose audio and pre-computed peaks are both at 44100 Hz is then drawn before the adapter at a zoom its peaks reach, where it was blank. The rule is in `@waveform-playlist/core`, `assumedSampleRate(tracks)`, and `<daw-editor>` calls it with no change of its own. `@dawcore/components` needs core 15.1 for it.
