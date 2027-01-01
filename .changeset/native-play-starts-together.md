---
'@dawcore/transport': patch
'@dawcore/wam': patch
---

A play of the native transport begins every track at one time.

- `play()`, and a `seek()` during playback, tell everything that plays to start at one time a little ahead: 10 ms and the audio context's `baseLatency` after the call, or 25 ms where the context reports none (Firefox). They started it "now", and on a busy page the audio thread could render a buffer between two starts: one track was then 128 or 256 samples behind another, or all of them behind the position, until the next play. The position rests until the sound begins, and the end of a play, loops, the metronome and recorded takes count from there. A seek during playback is silent for that time.
- The first click of a count-in is on time. It came with the first tick of the timer, about 30 to 45 ms late, and the first beat was short by as much. The `countIn` events come when they did.
- `Clock.start(ahead?)` (one of the exported low-level parts): the clock runs from `ahead` seconds after the call, and the position rests until then. Without it nothing changes. A negative number, or one that is not finite, throws.
- `createWamTransportBridge` tells the plugins again when the position has moved against the audio clock, so that `currentBarStarted` is exact once the sound of a play has begun. It told them only when the position had gone back.
