---
'@waveform-playlist/ui-components': minor
---

- `CloseButton` takes `aria-label` (default `Remove track`) and `title` (default: the `aria-label`), is `type="button"` (inside a form it no longer submits it), and its icon is `aria-hidden` (#1109). A `title` given alone is the tooltip only: the name is the `aria-label` (before, the `title` was the name); pass both to rename the button.
- `ReorderRail` takes `moveUpLabel`, `moveDownLabel` and `gripLabel` (defaults `Move track up`, `Move track down`, `Drag to reorder track`), and its icons are `aria-hidden` (#1109).
- In forced colours (a high-contrast theme), `BaseSlider` and the track control `Slider` opt out of forcing and draw the track in `GrayText` and the thumb in `CanvasText` with a 2 px `Canvas` ring, `Highlight` on the focused track `Slider`'s thumb (core's `FORCED_SYSTEM_COLORS.sliderTrack` and `sliderThumb`). Before, the browser painted both in the page colour and the sliders could not be seen (#1149).
