---
'@waveform-playlist/core': major
'@waveform-playlist/playout': major
'@waveform-playlist/media-element-playout': major
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': minor
'@dawcore/transport': patch
'@dawcore/components': patch
---

A fade with no `type` (`undefined` or `null`) now plays logarithmic, as the React editor draws it: one default, core's new `DEFAULT_FADE_TYPE` (`'logarithmic'`), read by every player, the export and the drawing (#489). Before, such a fade was drawn logarithmic and played and exported linear.

- core: `scheduleClipFades` and `scheduleLiveClipFades` schedule an untyped fade with `DEFAULT_FADE_TYPE`; `applyFadeIn` and `applyFadeOut` default their `type` to it, and `generateCurve` falls back to it for a value that is not a curve type (all were linear). New: `fadeGainAt(type, fraction, fadeIn, gain?)`, the gain of a clip's fade at a fraction of its length as the players schedule it, as a fraction of the clip's gain, for a view to draw the heard curve; only an exponential fade depends on the gain (its ramp starts at the absolute floor 0.001, and it is a line at a gain at or below that floor). `logarithmicCurve` and `sCurveCurve` (and so `generateCurve` and every logarithmic and sCurve fade played) now put their points at `i / (length - 1)`: a fade-in ends at exactly the clip's gain and a fade-out at exactly 0. Before, a logarithmic fade-in ended at 0.99996 of the gain (the clip then held about 0.0003 dB low) and an sCurve fade-out ended about 2.5e-8 above 0 (its fade-in's end already rounded to 1 in the single-precision curve); the change is far below hearing. `exponentialCurve` (and `generateCurve('exponential')`) is now the curve an exponential fade plays, the ramp from 0.001 to 1 and its mirror, read from the same function as `fadeGainAt`; it was `exp(2x - 1) / e`, which started a fade-in at 0.135 and was played by nothing. A curve of one point is the fade's first value for every type (`linearCurve(1)` was `NaN`, a logarithmic fade-out of one point 0).
- playout (the Tone.js adapter), `@dawcore/transport`'s clip player (`<daw-editor>` on the native adapter), `MediaElementTrack` (`MediaElementProvider`), browser's `useExportWav` and `<daw-editor>`'s `exportAudio` play and render an untyped fade logarithmic.
- ui-components: `FadeOverlay` draws each type with core's `fadeGainAt`, the curve the players schedule, and a missing `curveType` as `DEFAULT_FADE_TYPE`. Before, it drew with formulas of its own: logarithmic as `log10(1 + 9x)`, up to 1.1% of the fade's height away from the curve played, and exponential as `x²`, where the players ramp exponentially from 0.001; linear and sCurve look as before. New optional `gain` prop on `FadeOverlay` and `Clip` (default 1): the clip's gain, which an exponential fade is drawn at, as it is played (up to about 4% of the fade's height apart before, at a gain of 0.5 or 2; a line at a gain at or below 0.001). browser's tracks part passes each clip's gain, whether or not `gainScaled` is set; `MediaElementProvider`'s clip is drawn at 1, the gain its player plays.
- `<daw-audio-clip>`'s `fadeInType` / `fadeOutType` and the clips of `editor.tracks` read `'logarithmic'` for a fade with no type, or no fade; setting `'logarithmic'` from code on such a fade changes nothing, and setting `'linear'` stores `type: 'linear'`.

To keep the old sound of a fade, give it `type: 'linear'` (`fade-in-type="linear"` on a `<daw-audio-clip>`). See the upgrade guide.
