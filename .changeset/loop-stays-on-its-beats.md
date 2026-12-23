---
'@waveform-playlist/engine': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

A loop stays on its beats when the tempo changes, on both adapters and in both editors. `engine.setTempo()` moves `loopStart` and `loopEnd` as it moves the clips, in the same `statechange`, and `useLoop()` follows: a loop from 2 to 2.6 s at 120 bpm is from about 1.71 to 2.23 s at 140 bpm, and comes back to 2 to 2.6 s at 120 bpm. Before, the times that were reported stayed; the Tone.js adapter played those, and the native transport played the new ones until the next Play.

A loop that is set or switched on while a play with an end runs (a selection, an annotation) no longer loops that play. It loops when the end is taken away, or at the next play that has no end and starts before the loop's end.

The playhead stays with the sound when the tempo changes during a loop: a faster tempo could draw it back more than once.
