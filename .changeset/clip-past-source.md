---
'@waveform-playlist/core': major
'@waveform-playlist/engine': major
'@dawcore/components': patch
---

**A clip never runs past the end of its source (#1093).** `createClipFromSeconds` and `createClipFromTicks` throw a `RangeError` for a given `duration` whose end in the source (`offset + duration`) runs past the end of the source by more than a sample at 44100 Hz (`createClipFromSeconds: the end in the source (offset + duration) is past the end of the source (10 s): offset 2 + duration 10; give a shorter duration, or none to play the rest of the source`). Before, such a clip was built and played silence past its audio. The arrangement refuses such a loaded clip with the same sentence (`[waveform-playlist] Track "…", clip "…": …`), the source's length being its buffer's duration when it has one, else its `sourceDuration`, else its waveform data's. `audioTrack()` and a loading clip still cut a duration that runs past the audio to it, with a warning. New in core: `clipRunsPastSource(clip, sourceDuration)` and `clipPastSourceMessage(clip, sourceDuration)`. In engine, a tempo change stores each clip start it re-derives from a `startTick` on the clip-time grid, together with the clip's length (as a move does), so a clip that ends at its source end still does after the change; the start moves by less than 2 ns.

dawcore: a change to a loaded audio `<daw-clip>` that would run it past its audio changes nothing and is reported with `daw-clip-error`. A MIDI clip's source spans its window (`offset + duration`) as well as its notes and at least 1 s, so an `offset` or `duration` change of a MIDI clip longer than its notes is taken.
