---
'@dawcore/transport': patch
---

The transport's errors name a refused value with `@waveform-playlist/core`'s `shownValue` (`got the string "2"`, was `got 2`; an object `a value of type object`, was `[object Object]`) (#1156): `TempoMap`'s ppqn, bpm, tick, seconds and slope, `MeterMap`'s `atTick` and bar, `Transport`'s options (`sampleRate`, `tempo`, `schedulerLookahead`, `timerIntervalMs`; a `tempo` string is refused only since this major, so it has no earlier message) and the seconds of `play` and `seek`, the context's `sampleRate` (`Transport`, `Clock`), `Clock.seekTo`, `quantizeTick` (`tick`, `subdivision`, `mode`, `strength`; a `subdivision` object is still shown by its fields, `got {"note":3}`), the timer interval and the loop range. So does the warning of `createDefaultClickSounds` for its frequencies (`accent=the string "-2"`, was `accent=-2`). Which values are refused, and the error classes, are unchanged.
