---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': minor
'@dawcore/components': patch
---

Under `WebAudioProvider`, tick-based annotations (both `startTick` and `endTick`) stay on their beats when the tempo changes, as in `<daw-editor>`. Their `start` and `end` in the annotation store follow the engine's tempo, tempos set at a tick included: one on 2 to 2.6 s at 120 bpm is on about 1.71 to 2.23 s at 140 bpm. They are also derived when an engine is ready and after each change of the store. Subscribers are told and `beforeChange` is asked, as for any change; seconds it refuses or adjusts are asked for again at the next change. Before, they stayed until the app wrote other seconds. Seconds-based annotations and `MediaElementProvider` are as before.

A change of the tempo now ends an annotation edge drag in progress in the React editor, as in `<daw-editor>`; the edges go back.

In `<daw-editor>` without `secondsToTicks` / `ticksToSeconds`, tick-based annotations follow the tempos of the arrangement, as the clips do, also in an edge drag and with the boundary keys. With several tempos they were counted at the first one: after `engine.setTempo(60, 960)` at 120 bpm, an annotation on tick 3840 stayed at 2 s while the clip there moved to 3.5 s.

New in core: `createAnnotationSecondsSweep` (options type `AnnotationSecondsSweepOptions`), the rule both editors use. `@dawcore/components` needs core 15.0.0-next.36 for it.

When the `beforeChange` rule of an annotation store adjusts a change back to the content the store holds, the store keeps its array and tells nobody: a rule that rounds or locks no longer gives an app's undo empty steps. A rule that returns `next` itself, and a store without a rule, are as before. An object in a field of the app's own is compared by identity: replace it to change it, do not change it in place.
