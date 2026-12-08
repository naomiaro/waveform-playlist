---
'@dawcore/components': patch
---

- `<daw-volume-slider>` and `<daw-pan-slider>` are drawn in forced colours (a high-contrast theme): the track in `GrayText`, the thumb in `CanvasText` with a `Canvas` ring (`@waveform-playlist/core`'s `FORCED_SYSTEM_COLORS.sliderTrack` and `sliderThumb`), as the React editor's sliders. Before, the browser painted both in the page colour and the sliders could not be seen (#1149).
- `<daw-time-display>` is a `timer` (`role="timer"`; it was `role="status"` with `aria-live="off"`), as the React editor's `AudioPosition` (#1109).
- A `trackControlStrings.removeTrack`, `moveTrackUp`, `moveTrackDown` or `dragToReorder` function that returns `''` gives the English default (the button had an empty name), as the React editor's pieces do. The English texts of the track controls are core's `DEFAULT_TRACK_CONTROL_TEXT`.
- Needs `@waveform-playlist/core` 14.0.0-next.9 or later.
