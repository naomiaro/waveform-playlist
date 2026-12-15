---
'@dawcore/components': patch
---

The track controls' colours are custom properties (#493): `--daw-controls-text-muted`, `--daw-controls-button-background`, `--daw-controls-button-hover-background`, `--daw-controls-button-border`, `--daw-controls-mute-color`, `--daw-controls-solo-color`, `--daw-controls-pressed-text`, `--daw-controls-remove-color`, `--daw-controls-slider-track`, `--daw-controls-slider-thumb`, and `--daw-track-border` for the line under each track's row. They are read with a fallback, so they may be set on the element or any ancestor. On screen:

- A slider's word and readout are `--daw-controls-text-muted`, a solid colour (default 70 % of `--daw-controls-text` over `--daw-controls-background`), where they were the inherited text colour at 60 % opacity: they no longer take the page's text colour, and they meet 4.5:1 where a page's colour put them at 3.2 to 3.4:1.
- The remove and grip glyphs at rest are the muted text (they were 40 % opacity, under 3:1), and the text under the pointer.
- A pressed Mute or Solo is a solid fill of the mute or solo colour with its word in `--daw-controls-pressed-text`, and keeps it under the pointer (it was a 25 % tint, the Mute word 3.9:1 on it and the tint 1.5:1 against the strip). In forced colours it is a `Highlight` fill with `HighlightText` (core's `FORCED_SYSTEM_COLORS.pressedFill` / `pressedText`), where it looked like an unpressed button, and a keyboard focus on it draws a 2 px `focusRing` (`Highlight`) outline 1 px outside the fill, where the browser's ring would sit on the fill.
- Controls outside an editor fall back to the editor's own defaults (`#e0d4c8` text, `#1a1a2e` background) instead of `#c49a6c` and `#0f0f1a`: every fallback comes from one table.

`--daw-progress-color`, which the editor declared and nothing read, is removed. The README's theming section said the editor's own eleven properties could be set on any ancestor; inside an editor they are set on `<daw-editor>`.

The peer range on `@waveform-playlist/core` is now `>=14.1.0-next.1 <15.0.0-0 || >=15.0.0-0 <16.0.0-0`: the pressed Mute and Solo read `FORCED_SYSTEM_COLORS.pressedFill` and `pressedText`, which 14.1.0-next.0 does not have.
