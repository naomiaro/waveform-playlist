---
'@waveform-playlist/engine': major
---

New event `adaptererror` of `EditorEngine`, called with the error for each change of the arrangement the playout adapter threw on (#1237, #1225): an edit (the call that made it still throws the error), a change made from inside a listener, and audio that arrives after its clip was added, which has no caller and was only logged. That log (`The playout adapter failed while loaded audio was applied`) is now written only when nothing listens to `adaptererror`. The exported `EngineEvents` has the new member, so code that builds a value of that whole type must add it.
