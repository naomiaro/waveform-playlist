---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`annotationPlayEnd(request)` and its types `AnnotationPlayEndRequest` and `AnnotationPlayEnd` (core): where a running play of an annotation ends. Both editors decide it with this one rule: at the end the annotation has now, or, when it is gone, at the last end the play had (#1295).

`WebAudioProvider`, `MediaElementProvider` and `<daw-editor>`: the end of an annotation edited while it plays (an edge drag at its release, a boundary key, a linked neighbour, an undo, any change of its store or element) moves the end of the play, the scheduled audio included, and an end at the playhead or behind it stops playback at once. Before, `<daw-editor>` stopped at the end the annotation had when the play started, and so did `WebAudioProvider` for an end moved later. A rename is followed. A play that is still starting reads the end when it starts, and does not start when the annotation was moved ahead of it. `MediaElementProvider`: an annotation removed during its play leaves the play its last end; before, playback ran on.

`WebAudioProvider`: after a play the adapter refuses, `currentTimeRef` is where the cursor rests, as `currentTime` is.

The peer range of `@dawcore/components` on `@waveform-playlist/core` is now `>=15.0.0-next.19 <16.0.0-0`, the first core with `annotationPlayEnd`.
