---
'@dawcore/components': patch
---

The playhead of `<daw-editor>` and `<daw-player>` has a 1 px edge on each side, black or white, whichever contrasts more with `--daw-playhead-color`, so it shows on a waveform of its own brightness (#1342). The line keeps its colour and width. `--daw-playhead-edge-color` sets another edge, and `transparent` draws none; a transparent playhead has no edge, and forced colours are as before.

The line is drawn on the nearest whole screen pixel: between two it was blurred to about half its contrast. Its width is a whole number of screen pixels too. The position itself is not rounded.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.27 <16.0.0-0`, the first core with the rule.
