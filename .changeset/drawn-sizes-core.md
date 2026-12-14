---
'@waveform-playlist/core': minor
---

The sizes both editors draw a waveform and an annotation lane with are in core (#1161, #1162): `DEFAULT_WAVE_HEIGHT` (80), `DEFAULT_BAR_WIDTH` (1), `DEFAULT_BAR_GAP` (0), `DEFAULT_ANNOTATION_LANE_HEIGHT` (32), `MAX_PIXELS` (2147483647), and the rules `drawnPixels(value)` (any value, text read by HTML's integer rules so that `'40px'` is 40; a height cut to whole pixels, from 1 to `MAX_PIXELS`, else `null`), `isValidBarWidth(value)` (a finite number above 0) and `isValidBarGap(value)` (a finite number of 0 or more). React's `<WaveformViewOptions>` and `<WaveformAnnotationBoxes>`, and dawcore's `wave-height`, `bar-width`, `bar-gap` and `<daw-annotation-track height>`, draw with them.
