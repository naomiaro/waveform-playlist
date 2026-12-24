---
'@waveform-playlist/core': minor
'@waveform-playlist/ui-components': minor
'@waveform-playlist/browser': minor
---

The playhead has a 1 px edge on each side, black or white, whichever contrasts more with its colour, so it shows on a waveform of its own brightness (#1342). The line keeps its colour and width. The optional theme key `playheadEdgeColor` sets another edge, and `transparent` draws none; a transparent `playheadColor` has no edge, a gradient gets none by itself, and forced colours are as before. `Playhead` and `PlayheadWithMarker` have the edge too, and `PlayheadProps` has an optional `edgeColor`.

The line is drawn on the nearest whole screen pixel: between two it was blurred to about half its contrast. Its width is a whole number of screen pixels too. The position itself is not rounded.

core exports the rule: `playheadEdgeColor`, `playheadEdgeCss`, `PLAYHEAD_EDGE_WIDTH`, `snapToDevicePixel` and `snapWidthToDevicePixel`.
