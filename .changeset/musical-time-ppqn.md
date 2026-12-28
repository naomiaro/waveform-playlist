---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': minor
'@dawcore/components': patch
---

A list of tempos and time signatures can say what its ticks are counted in: `arrangement.setMusicalTime({ ppqn: 480, tempos, meters })`, or the same as `createArrangement({ musicalTime })`. The engine reads it in its own ticks, so the lists of a MIDI file go in as they are, and a song set before its first engine means the same with every adapter. Left out, the ticks are the engine's, as before. `arrangement.musicalTime` names the `ppqn` of its lists. A `ppqn` that is not a whole number from 1 throws a `RangeError`, and so do time signatures that are not on a bar line in the engine's ticks.

Core's `tempoOf(musicalTime, ppqn)` converts to and from ticks of `ppqn` also when the lists are counted in another.
