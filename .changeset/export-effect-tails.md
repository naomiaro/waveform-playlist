---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

An export runs on after the last clip until its effects are quiet, so the tail of a reverb or a delay is in the file (#1305).

- Both editors (`useExportWav()`, `ExportWavButton`, `<daw-editor>`'s `exportAudio()`): with an effect that is heard, the export ends where the output falls to about -90 dBFS, at most 60 s after the last clip, with a 10 ms fade when it still sounds there. Bypassed effects and those of a track that is not heard add nothing. A `duration` given to `exportAudio()` is exact, as before.
- React: without effects the file ends with the last clip or the last MIDI note still fading out; the 0.1 s of silence after it is gone. One track's file has the length of the mix, tail included. `ExportResult.duration` is the length of the buffer. Tracks without any clip are refused with `No clips to export`.
- React: Tone's `Reverb` is no longer missing from the export of a short project, which started before its impulse response was made.
- core: new `exportRenderFrames`, `exportFramesPast`, `exportEndFrame`, `cutExport`, `EXPORT_QUIET_LEVEL`, `MAX_EXPORT_TAIL_SECONDS`, `EXPORT_CUT_FADE_SECONDS` and the type `RenderedExport`. The peer range of `@dawcore/components` on core is now `>=15.0.0-next.19 <16.0.0-0`.
