---
'@waveform-playlist/browser': patch
---

In forced colours (a high-contrast theme) the default playhead can be seen: it is a solid `Highlight` line, where the browser gave it the page colour before (#1140). `theme.playheadColor` is not read in forced colours. Outside forced colours the line's colour now comes from its class rule instead of an inline style, so a page's CSS rule more specific than one class (`.my-editor [data-playhead]`) can change it.
