---
'@waveform-playlist/core': minor
---

New: `clipFadeLengths(clipDuration, fadeIn, fadeOut)`, the lengths in seconds a clip's fades play and are drawn at (`{ fadeIn, fadeOut }`, 0 for none): fades that together run longer than the clip are shortened in proportion, a clip with no end (`Infinity`) has no fade-out, and a fade whose duration is not a finite number above 0 is none. `scheduleClipFades` and `scheduleLiveClipFades` use it, with the rule they already applied. New: `fadeCurvePaths({ width, height, type?, side, gain?, xAt? })`, the SVG path data of a fade's drawing (`{ area, curve }`), left to right as it is shown, from `fadeGainAt`; both editors draw it (#1267). It throws a `RangeError` for a `width` or `height` that is not a finite number above 0.
