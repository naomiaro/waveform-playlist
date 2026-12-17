---
'@waveform-playlist/core': major
'@waveform-playlist/playout': major
'@waveform-playlist/media-element-playout': major
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': patch
'@dawcore/transport': patch
'@dawcore/components': patch
---

A fade with no `type` (`undefined` or `null`) now plays logarithmic, as the React editor draws it: one default, core's new `DEFAULT_FADE_TYPE` (`'logarithmic'`), read by every player, the export and the drawing (#489). Before, such a fade was drawn logarithmic and played and exported linear.

- core: `scheduleClipFades` and `scheduleLiveClipFades` schedule an untyped fade with `DEFAULT_FADE_TYPE`; `applyFadeIn` and `applyFadeOut` default their `type` to it, and `generateCurve` falls back to it for a value that is not a curve type (all were linear). New: `fadeGainAt(type, fraction, fadeIn)`, the gain of a unit fade at a fraction of its length as the players schedule it, for a view to draw the heard curve.
- playout (the Tone.js adapter), `@dawcore/transport`'s clip player (`<daw-editor>` on the native adapter), `MediaElementTrack` (`MediaElementProvider`), browser's `useExportWav` and `<daw-editor>`'s `exportAudio` play and render an untyped fade logarithmic.
- ui-components: `FadeOverlay` draws each type with core's `fadeGainAt`, the curve the players schedule, and a missing `curveType` as `DEFAULT_FADE_TYPE`. Before, it drew with formulas of its own: logarithmic as `log10(1 + 9x)`, up to 1.1% of the fade's height away from the curve played, and exponential as `x²`, where the players ramp exponentially from 0.001; linear and sCurve look as before.
- `<daw-clip>`'s `fadeInType` / `fadeOutType` and the clips of `editor.tracks` read `'logarithmic'` for a fade with no type, or no fade; setting `'logarithmic'` from code on such a fade changes nothing, and setting `'linear'` stores `type: 'linear'`.

To keep the old sound of a fade, give it `type: 'linear'` (`fade-in-type="linear"` on a `<daw-clip>`). See the upgrade guide.
