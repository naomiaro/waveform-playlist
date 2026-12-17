---
'@waveform-playlist/browser': patch
---

`MediaElementProvider` does not draw a fade its player does not play (#489): a track's `fadeIn` or `fadeOut` that core's `fadeProblem` refuses (a `type` that is not one of `FADE_TYPES`, a `duration` that is not a finite number of 0 or more) is left off the clip the view draws. Before, the view drew it: a `'bogus'` type with a curve the player does not play, a string duration as a number, an `Infinity` duration as a fade without end.
