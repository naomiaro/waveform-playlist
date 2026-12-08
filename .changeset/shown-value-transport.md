---
'@dawcore/transport': patch
---

The transport's errors name a refused value with `@waveform-playlist/core`'s `shownValue` (`got the string "2"`, was `got 2`; an object `a value of type object`, was `[object Object]`) (#1156): `TempoMap`'s ppqn, bpm, tick, seconds and slope, `MeterMap`'s bar, `Transport`'s options (`sampleRate`, `tempo`, `lookahead`, `timerIntervalMs`) and the seconds of `play` and `seek`, the clock, `quantize`, the timer interval and the loop range. Which values are refused, and the error classes, are unchanged.
