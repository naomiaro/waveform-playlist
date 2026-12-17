---
'@waveform-playlist/core': major
'@waveform-playlist/playout': major
'@waveform-playlist/media-element-playout': major
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': patch
'@dawcore/transport': patch
'@dawcore/components': patch
---

A fade with no `type` (`undefined` or `null`) now plays logarithmic, as it is drawn: one default, core's new `DEFAULT_FADE_TYPE` (`'logarithmic'`), read by every player, the export and the drawing (#489). Before, such a fade was drawn logarithmic and played and exported linear.

- core: `scheduleClipFades` and `scheduleLiveClipFades` schedule an untyped fade with `DEFAULT_FADE_TYPE`; `applyFadeIn` and `applyFadeOut` default their `type` to it, and `generateCurve` falls back to it for a value that is not a curve type (all were linear).
- playout (the Tone.js adapter), `@dawcore/transport`'s clip player (`<daw-editor>` on the native adapter), `MediaElementTrack` (`MediaElementProvider`), browser's `useExportWav` and `<daw-editor>`'s `exportAudio` play and render an untyped fade logarithmic.
- ui-components: `FadeOverlay` reads the same constant for a missing `curveType` (it drew logarithmic before too, from a literal of its own).
- `<daw-clip>`'s `fadeInType` / `fadeOutType` and the clips of `editor.tracks` read `'logarithmic'` for a fade with no type, or no fade (they read `'linear'`); setting `'logarithmic'` from code on such a fade changes nothing, and setting `'linear'` stores `type: 'linear'`.

To keep the old sound of a fade, give it `type: 'linear'` (`fade-in-type="linear"` on a `<daw-clip>`). See the upgrade guide.
