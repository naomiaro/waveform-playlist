---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': minor
'@waveform-playlist/playout': patch
'@dawcore/components': patch
'@dawcore/transport': patch
---

A list of tempos and time signatures can say what its ticks are counted in: `arrangement.setMusicalTime({ ppqn: 480, tempos, meters })`, or the same as `createArrangement({ musicalTime })`. The engine reads it in its own ticks, so ticks counted as in a MIDI file need no conversion, and the tempos and time signatures a song is given before its first engine mean the same with every adapter. Left out, the ticks are the engine's, as before. `arrangement.musicalTime` names the `ppqn` of its lists. A `ppqn` that is not a whole number from 1 throws a `RangeError`, and so do time signatures that are not on a bar line in the engine's ticks.

Core's `tempoOf(musicalTime, ppqn)` converts to and from ticks of `ppqn` also when the lists are counted in another.

`NativePlayoutAdapter.setMusicalTime()` throws a `RangeError` for lists that name another `ppqn` than its own. The Tone.js adapter converts them. An engine always tells an adapter lists in its own.
