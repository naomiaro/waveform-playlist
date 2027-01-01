---
'@waveform-playlist/core': minor
---

`askToPlay(element)` asks the browser whether it lets an audio element play now, with a `play()` and a `pause()` in one task. The promise rejects with the browser's own `NotAllowedError` when it does not, and resolves otherwise. It is for a start that waits for an `AudioContext`, whose `resume()` stays pending when there was no user gesture. It asks with the sound on, and puts `muted` and a volume of 0 back before it returns.
