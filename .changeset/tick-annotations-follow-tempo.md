---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

Under `WebAudioProvider`, tick-based annotations (both `startTick` and `endTick`) stay on their beats when the tempo changes, as in `<daw-editor>`. Their `start` and `end` in the annotation store follow the engine's tempo, tempos set at a tick included: one on 2 to 2.6 s at 120 bpm is on about 1.71 to 2.23 s at 140 bpm. They are also derived when an engine is ready and after each change of the store. Subscribers are told and `beforeChange` is asked, as for any change. Before, they stayed until the app wrote other seconds. Seconds-based annotations and `MediaElementProvider` are as before.

A change of the tempo now ends an annotation edge drag in progress in the React editor, as in `<daw-editor>`; the edges go back.

New in core: `createAnnotationSecondsSweep` (options type `AnnotationSecondsSweepOptions`), the rule both editors use. `@dawcore/components` needs core 15.0.0-next.33 for it.
