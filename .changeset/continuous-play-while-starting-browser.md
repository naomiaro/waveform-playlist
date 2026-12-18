---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': patch
---

`isSelectionPlay(request)` and its type `SelectionPlayRequest` (core): whether a play with an end is the highlighted selection being played. Both React providers and `<daw-editor>` decide it with this one rule.

`WebAudioProvider`: continuous play switched on while a play of an annotation is still starting (the first play waits for the audio context, or a play is queued behind an engine being built) drops the annotation's end, as it does during the play (#1271). Before, that play still stopped at the annotation's end. A `play(start, duration)` and a play of the highlighted selection keep their end.

`WebAudioProvider`: after a play or a restart that the engine refused, Stop leaves the cursor where the play ended. Before, it jumped back to where the earlier play had started.
