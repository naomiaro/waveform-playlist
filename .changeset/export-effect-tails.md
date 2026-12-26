---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

An export runs on after the last clip until its effects are quiet, so the tail of a reverb or a delay is in the file (#1305).

- Both editors (`useExportWav()`, `ExportWavButton`, `<daw-editor>`'s `exportAudio()`): with an effect that is heard, the export ends where the output falls to about -90 dBFS, at most 60 s after the last clip, with a 10 ms fade when it still sounds there. Bypassed effects and those of a track that is not heard or has nothing to play add nothing.
- Both editors: a `duration` is the exact length, with no tail and no fade at the cut. It is new in React (`exportWav()`'s options and a prop of `ExportWavButton`): export the mix, then pass its `duration` for each track, for files of one length. A value that is not a finite number above 0 rejects with a `TypeError`, which in `exportAudio()` replaces the `nothing to render` error for it. A length of less than half a sample is refused with a message that says so: `exportAudio()` gave the browser's `NotSupportedError`, and React's `exportWav()` did not refuse it.
- React: without effects the file ends with the last clip or the last MIDI note still fading out; the 0.1 s of silence after it is gone. One track's file has the length of the mix, tail included. `ExportResult.duration` is the length of the buffer. Tracks without any clip are refused with `No clips to export`, unless a `duration` is given.
- React: Tone's `Reverb` is no longer missing from the export of a short project, which started before its impulse response was made.
- React: rendering an export no longer waits on timers, which a hidden tab runs once a second or less (Tone's `Reverb` still makes its impulse response with them, so an export through a long one is slow there). An export renders the chains of `useDynamicEffects()` and `useTrackDynamicEffects()` as they are when it starts, the settings of WAM plugins included. The type `WamEffectInstance` has the new required member `captureForExport()` for it: code that builds the object itself, not with `createWamEffectInstance()`, adds it.
- core: new `exportDuration`, `exportTracksWithTail`, `exportRenderFrames`, `exportFramesPast`, `exportEndFrame` and `cutExport`. The peer range of `@dawcore/components` on core is now `>=15.0.0-next.20 <16.0.0-0`.
