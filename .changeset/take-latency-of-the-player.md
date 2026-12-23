---
'@waveform-playlist/engine': minor
'@waveform-playlist/browser': patch
'@waveform-playlist/recording': patch
'@dawcore/components': patch
---

A take without a `latencyOffset` skips what the playback that runs with it is heard late, in both editors and in the preview and the clip alike (#1294): the `outputLatency` of the playlist adapter's context plus the adapter's `lookAhead`. It is read once per take, as soon as the browser reports it, so the preview and the clip agree. An explicit `latencyOffset` still replaces it.

React with an adapter that is not Tone.js (a `NativePlayoutAdapter`): the clip skipped the latency of Tone's context and its 0.1 s look-ahead, so a performance landed 0.1 s too early, and the preview did not agree with it. `<daw-editor>` with the Tone.js adapter: the 0.1 s look-ahead was not skipped, so a performance landed 0.1 s too late.

`<daw-editor>`: the drawn waveform of a running take leaves out what the clip will skip, a `latencyOffset` included; between two renders the skipped part was drawn. An `outputLatency` that still read 0 as the take began (the context had just started) was not skipped.

A take recorded without playback is kept whole: nothing was heard late. The React hook cut 0.1 s from its start (plus the `outputLatency` of Tone's context, with `nativeAudioContext: true`), `<daw-editor>` its context's `outputLatency`.

Engine: `takeLatency(arrangement, take)` is exported for the two editors and for code that captures audio itself.
