---
'@dawcore/components': patch
---

- `<daw-volume-slider>` and `<daw-pan-slider>` are drawn in forced colours (a high-contrast theme): the track in `GrayText`, the thumb in `CanvasText` with a `Canvas` ring (`@waveform-playlist/core`'s `FORCED_SYSTEM_COLORS.sliderTrack` and `sliderThumb`), and the focused thumb's ring in `Highlight`, as the React editor's sliders. Before, the browser painted both in the page colour and the sliders could not be seen (#1149).
- `<daw-time-display>` is a `timer` (`role="timer"`; it was `role="status"` with `aria-live="off"`), as the React editor's `AudioPosition` (#1109).
- A text function that returns an empty or blank string gives its English default, with no warning, as the React editor's pieces do: every function of `trackControlStrings` (a label function goes on to the next step of the spoken-name order) and a slider's own `formatValue` and `formatValueText`, and a blank `label` attribute. Before, the text was used as given (a button with an empty name, an empty readout or `aria-valuetext`). Every text the app gives (the words and `untitledTrack` of `trackControlStrings`, what a function returns, a `label`) and every track name is trimmed, as in the React editor. A track whose name is only whitespace is shown and spoken as `untitledTrack`, in the strip, the linked elements and the clip header (it was drawn blank), and a clip whose name is only whitespace has its track's name in its header. The English texts of the track controls are core's `DEFAULT_TRACK_CONTROL_TEXT`.
- Needs `@waveform-playlist/core` 14.0.0-next.9 or later.
