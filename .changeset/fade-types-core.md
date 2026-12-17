---
'@waveform-playlist/core': minor
---

New: `FADE_TYPES` (the four fade curve types, `linear`, `logarithmic`, `sCurve` and `exponential`; frozen), `isFadeType(value)` and `fadeProblem(fade, label)` (#489). `fadeProblem` is the one rule of a playable clip fade: it returns what is wrong with a fade, or `null`. A fade that is `undefined` or `null` is not given; a given one must be an object whose `duration` is a finite number of 0 or more and whose `type` is one of `FADE_TYPES`, or `undefined` or `null` (the default curve, `DEFAULT_FADE_TYPE`). The engine's arrangement (so both editors) and the media element player use it.
