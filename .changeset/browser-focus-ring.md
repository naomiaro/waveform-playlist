---
'@waveform-playlist/ui-components': patch
'@waveform-playlist/annotations': patch
'@waveform-playlist/browser': patch
'@waveform-playlist/spectrogram': patch
'@waveform-playlist/core': patch
---

The controls show the browser's own focus ring (#1108). The track buttons (Mute, Solo, the reorder buttons), the transport and other buttons, the sliders, the selects, the text inputs and the annotations' Download button turned the browser's ring off (`outline: none`) and drew a faint shadow in its place: on the stem-tracks page that shadow was 1.3 to 2.4:1 against what is next to it, under the 3:1 WCAG 1.4.11 asks, and forced colours remove a shadow, so there no ring was drawn at all. A keyboard focus now shows the browser's ring, as on `<daw-editor>`; in forced colours the sliders and the select, which draw themselves in system colours, ring a focus in `Highlight`. `inputFocusBorder` stays the border of a focused input or select (and the checkboxes' `accent-color`); no theme key colours the ring.

A button that cannot act for now (`aria-disabled`, which keeps it in the Tab order) is dimmed through its colours, not an `opacity`, which faded its focus ring with it: the track buttons, `BaseButton`, the transport buttons (`BaseControlButton`), the reorder buttons (their icon fades) and the annotations' Download button. What an app passes into one of these buttons as children (an icon, an image) is dimmed by an opacity of its own at the same share, in the button's full text colour, with a rule of no specificity, so an app's own rule for it wins. In forced colours its text and border are `GrayText`, as a disabled native button's are. The close button and the track menu's button, faded at rest, are at full strength while they have keyboard focus.

The annotation boxes show the browser's own ring too, inside their border: the box fills the lane's height, which clipped a ring outside it, and the ring in `annotationLabelColor` fell under 3:1 against the lane in the dark theme. `annotationLabelColor` is the label's colour only. The spectrogram settings dialog's buttons ring a focus in `textColor`, 2 px off the button: the browser's ring was under 3:1 against the blue Apply button.

Theme colours (part of #818): a theme key given as `undefined` or `null` keeps the default theme's value (it replaced it, and components fell back to colours of their own); a component that falls back without a provider's theme reads `defaultTheme`. A theme built in plain JavaScript with `timeMinorTickColor` or `timeMinorLabelColor` set to `null` had its minor ticks and labels drawn in the full `timeColor`; they are now drawn as with the key left out, in `timeColor` faded. The clip header's hover and the VU meter's glow mix the theme colour with `color-mix()` instead of appending a hex alpha, which was invalid CSS for a colour that is not 6-digit hex (`rgb()`, a named colour). The track menu's border and divider use `borderColor`.

`FORCED_SYSTEM_COLORS.focusRing`'s description names the parts that use it: the annotation list rows, and the sliders and select that opt out of forced colours.
