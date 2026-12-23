---
'@waveform-playlist/engine': minor
'@waveform-playlist/playout': minor
'@waveform-playlist/browser': patch
'@dawcore/transport': patch
'@dawcore/components': patch
---

A count-in plays only when Play starts. In both editors a seek, a new selection, continuous play switched on and an annotation's end moved during playback change the running play and start nothing again: there is no gap for a moved end and, with `setCountInMode('always')`, no count-in. Before, the count-in played again in `WebAudioProvider` after a seek, a selection and continuous play switched on, and in `<daw-editor>` after a seek and a split. A seek or a selection during the count-in starts the count-in again for the new place. With `'recording-only'`, a seek during a take no longer counts in.

`<daw-editor>`: `splitAtPlayhead()` leaves playback alone, as in the React editor; before, it stopped and started it.

`engine.setPlayEnd(endTime?)` (engine): moves the end of the play that runs, or takes it away. An end at or before the position ends the play, on every adapter. `engine.seek()` during playback goes on from the new position with no end, on every adapter.

`PlayoutAdapter.setPlayEnd?(endTime?)` (engine), optional: `NativePlayoutAdapter`, `Transport` and the Tone.js adapter have it. `engine.setPlayEnd()` stops an adapter without it and plays it again from the position that is heard; both editors call it after every seek and selection during playback. `engine.seek()` by itself calls only the adapter's `seek()`, which has to move the audio.

`WebAudioProvider`: after a play or a seek the adapter refuses, the engine is at the cursor too, as in `<daw-editor>`. Before, it was where the ended play had begun, and an `engine.play()` of the app's started there.

The Tone.js adapter's `seek()` during playback moves the clips that sound; before, only the position moved.

The peer ranges of `@dawcore/components` are now `>=16.0.0-next.5 <17.0.0-0` on `@waveform-playlist/engine` and `>=0.0.18-next.25 <0.0.19-0` on `@dawcore/transport`, the first with `setPlayEnd`.
