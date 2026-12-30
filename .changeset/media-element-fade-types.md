---
'@waveform-playlist/media-element-playout': patch
---

`MediaElementTrack` does not play a fade that core's `fadeProblem` refuses (#489), and warns each time, whether the fade comes from the options or from `setFadeIn` / `setFadeOut`: a `type` that is not one of `FADE_TYPES` (`[waveform-playlist] media element track "Track": fadeIn.type must be one of linear, logarithmic, sCurve, exponential, got the string "bogus" — the fade is not played`; before, it played such a fade linear) and a `duration` that is not a finite number of 0 or more (`fadeIn.duration must be a finite number >= 0, got NaN — the fade is not played`; before, it was dropped silently). A `duration` of 0 is no fade, without a warning. A `type` that is `undefined` or `null` plays logarithmic, core's `DEFAULT_FADE_TYPE`. The arrangement of `WebAudioProvider` refuses such a fade too, so the two React providers agree.
