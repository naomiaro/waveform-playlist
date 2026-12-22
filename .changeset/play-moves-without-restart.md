---
'@waveform-playlist/engine': minor
'@waveform-playlist/playout': minor
'@waveform-playlist/browser': patch
'@dawcore/transport': patch
'@dawcore/components': patch
---

A count-in plays only when Play starts. In both editors a seek, a new selection, continuous play switched on and an annotation's end moved during playback change the running play and start nothing again: with `setCountInMode('always')` they no longer play the count-in, a moved end leaves no gap, and a held boundary key no longer silences the audio while it repeats. A seek or a selection during the count-in starts the count-in again for the new place. With `'recording-only'`, a seek during a take no longer counts in.

`<daw-editor>`: `splitAtPlayhead()` leaves playback alone, as in the React editor; before, it stopped and started it.

`engine.setPlayEnd(endTime?)` (engine): moves the end of the play that runs, or takes it away. `engine.seek()` during playback goes on from the new position with no end, on every adapter.

`PlayoutAdapter.setPlayEnd?(endTime?)` (engine), optional: `NativePlayoutAdapter`, `Transport` and the Tone.js adapter have it. The engine stops an adapter without it and plays it again from the position that is heard.

The Tone.js adapter's `seek()` during playback moves the clips that sound; before, only the position moved.

The peer ranges of `@dawcore/components` are now `>=16.0.0-next.5 <17.0.0-0` on `@waveform-playlist/engine` and `>=0.0.18-next.24 <0.0.19-0` on `@dawcore/transport`, the first with `setPlayEnd`.
