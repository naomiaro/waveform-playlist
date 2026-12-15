---
'@waveform-playlist/ui-components': patch
'@waveform-playlist/annotations': patch
'@waveform-playlist/browser': patch
'@waveform-playlist/spectrogram': patch
---

The controls show the browser's own focus ring (#1108). The track buttons (Mute, Solo, the reorder buttons), the transport and other buttons, the sliders, the selects, the text inputs and the annotations' Download button turned the browser's ring off (`outline: none`) and drew a faint shadow in its place, about 1.3 to 1.8:1 against what is next to it and gone in forced colours. A keyboard focus now shows the browser's ring, as on `<daw-editor>`; in forced colours the sliders and the select, which draw themselves in system colours, ring a focus in `Highlight`. `inputFocusBorder` stays the border of a focused input or select; no theme key colours the ring.

Theme colours (part of #818): a theme key given as `undefined` or `null` keeps the default theme's value (it replaced it, and components fell back to colours of their own); a component that falls back without a provider's theme reads `defaultTheme`. The clip header's hover and the VU meter's glow mix the theme colour with `color-mix()` instead of appending a hex alpha, which was invalid CSS for a colour that is not 6-digit hex (`rgb()`, a named colour). The track menu's border and divider use `borderColor`.
