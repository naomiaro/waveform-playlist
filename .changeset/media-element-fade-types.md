---
'@waveform-playlist/media-element-playout': patch
---

`MediaElementTrack` does not play a fade whose `type` is not one of core's `FADE_TYPES` (#489), and warns (`[waveform-playlist] media element track "Track": fadeIn.type the string "bogus" is not a fade curve type (linear, logarithmic, sCurve, exponential) — the fade is not played`), whether the fade comes from the options or from `setFadeIn` / `setFadeOut`. Before, it played such a fade linear. A fade whose `duration` is not a finite number of 0 or more is not played either, now with a warning of the same form (`fadeIn.duration NaN is not a finite number of 0 or more — the fade is not played`); before, it was dropped silently. A `duration` of 0 is no fade, without a warning. A `type` that is `undefined` or `null` is linear. The arrangement of `WebAudioProvider` refuses such a fade too, so the two React providers agree.
