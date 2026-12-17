---
'@waveform-playlist/core': minor
---

New: `FADE_TYPES` (the four fade curve types, `linear`, `logarithmic`, `sCurve` and `exponential`; frozen) and `isFadeType(value)` (#489), the rule both editors use to refuse a fade whose `type` is not one of them.
