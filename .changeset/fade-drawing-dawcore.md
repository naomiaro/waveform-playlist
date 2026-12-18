---
'@dawcore/components': patch
---

New `fades` attribute and property on `<daw-editor>` (boolean, off by default, not reflected): it draws each clip's fades, as React's `<WaveformFades />` does (#1267). Each fade is a see-through fill above the fade curve and a 1 px line along it, below the clip header and under the trim handles, on audio, piano-roll, spectrogram and loading clips (a loading clip's dimmed with its body, as in React), at the lengths the players play them (fades that together run longer than the clip are drawn shortened) and, in time mode, at the widths React draws (core's `clipFadePixelWidths`). The fade-out stays on the clip's right edge during a trim, and a trim shorter than the fades draws them shortened. Two new CSS custom properties: `--daw-fade-overlay-color` (the fill, default `rgba(200, 100, 80, 0.5)`) and `--daw-fade-curve-color` (the line, default `--daw-clip-boundary-color`). In forced colours: a see-through fill and a solid line of `GrayText` (core's `FORCED_SYSTEM_COLORS.fade`). The drawings are `aria-hidden` and take no pointer events. Fades are heard whether or not they are drawn.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.6 <16.0.0-0`: dawcore imports `clipFadeLengths`, `clipFadePixelWidths`, `fadeCurvePaths` and `FORCED_FADE_FILL_OPACITY`, which core has from 15.0.0-next.6.
