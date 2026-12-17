---
'@waveform-playlist/engine': patch
---

A clip fade whose `type` is not one of core's `FADE_TYPES` is refused (#489), as a fade with an invalid duration is: a loaded clip with one is refused with a `TypeError` (`Track "A", clip "c1": fadeOut.type must be one of linear, logarithmic, sCurve, exponential, got the string "bogus"`) and the arrangement does not change; a loading clip with one is kept as a loading clip when its audio arrives, with that reason. Before, any value (`'bogus'`, `''`, a misspelt `'scurve'`) entered and the fade played linear. A `type` that is `undefined` or `null` is not given (linear). This applies to every arrangement, the React editor's included. The peer range on `@waveform-playlist/core` is now `>=14.1.0-next.5 <15.0.0-0 || >=15.0.0-0 <16.0.0-0`: the engine imports `FADE_TYPES` and `isFadeType`, which 14.1.0-next.4 and earlier do not have.
