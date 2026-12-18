---
'@waveform-playlist/ui-components': minor
---

A clip's fades (`<WaveformFades />`) get a 1 px line along the fade curve, beside the see-through fill, outside forced colours too (#1267): the fill alone is under 3:1 against what it covers. The line takes the new optional theme key `fadeCurveColor`, and without it the theme's `clipBoundaryColor` (the trim handle's line, which the built-in themes hold to 3:1 against what a clip draws). `FadeOverlay` draws core's `fadeCurvePaths`; a fade-out's path is now written left to right as shown, with no CSS mirror (`transform: scaleX(-1)` is gone), and looks the same.

`Clip` draws its fades at the lengths the players play them (core's `clipFadePixelWidths`): fades that together run longer than the clip are drawn shortened in proportion, where the two overlays overlapped before; a fade longer than the clip is drawn as long as the clip.
