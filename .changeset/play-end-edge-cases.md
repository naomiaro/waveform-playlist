---
'@waveform-playlist/engine': patch
'@dawcore/transport': patch
---

`engine.setPlayEnd()` with an adapter that has no `setPlayEnd`: an end at or before the position ends the play. Before, the adapter was started with an end behind its start.

`Transport.setPlayEnd()`: called after the old end has passed and before the timer noticed, it ends the play; before, the play went on in silence, with no `ended`. After a `setTempo()` during playback, a clip placed by its `start` in seconds is no longer silenced or started twice by a moved end.
