---
'@waveform-playlist/engine': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

A loop stays on its beats when the tempo changes, on both adapters and in both editors. `engine.setTempo()` moves `loopStart` and `loopEnd` as it moves the clips, in the same `statechange`, and `useLoop()` follows: a loop from 2 to 2.6 s at 120 bpm is from about 1.71 to 2.23 s at 140 bpm, and comes back to 2 to 2.6 s at 120 bpm. Before, the times that were reported stayed; the Tone.js adapter played those, and the native transport played the new ones until the next Play.

A loop that is set or switched on while a play with an end runs (a selection, an annotation) no longer loops that play. It loops when the end is taken away, or at the next play that has no end and starts before the loop's end.

A new engine on an arrangement keeps the tempo. `new EditorEngine({ arrangement })` with no `bpm`, which is how `WebAudioProvider` builds one (for new master effects, for example), starts at the tempo the clips are at and gives it to its adapter. Before, it started at 120 bpm until the app set the tempo again: the native transport played the clips at their 120 bpm places (one drawn at 1.71 s was heard at about 2 s), the Tone.js adapter where they are drawn. `setTempo()` with the tempo there is changes nothing and emits no `statechange`. After a tempo that was set at a tick after 0, a new engine starts at 120 bpm as before.

An undo, a redo or an aborted transaction after a tempo change brings each clip back to its beat at the tempo there is. Before, it brought back the seconds of the old tempo: a clip moved away from 2 s at 120 bpm and undone at 140 bpm was drawn at 2 s, and the native transport played it at about 1.71 s.

The playhead stays with the sound when the tempo changes during a loop: a faster tempo could draw it back more than once.
