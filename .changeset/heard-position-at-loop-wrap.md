---
'@waveform-playlist/engine': patch
---

`engine.getAudibleTime()` stays inside the loop at a wrap: it runs to the loop's end while that is heard, and then goes to the loop's start. Before, on the Tone.js adapter it went back about 0.1 s too early, to a place in front of the loop. Both editors draw the playhead and the played part of the waveform from it, scroll to it and split there, so a split in that moment is inside the loop, at what is heard; `<daw-editor>` also sends it with `daw-timeupdate`. In a loop that a play began inside, the playhead no longer skips to where the play began in every later pass. It also stays inside the loop after the page was blocked, or drew no frames, for longer than a pass.

A loop that is moved, or switched on, while the last of it is still heard keeps looping. Before, on the Tone.js adapter the loop was switched off when that happened in the last 0.1 s before its end.
