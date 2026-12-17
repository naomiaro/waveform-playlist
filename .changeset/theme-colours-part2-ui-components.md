---
'@waveform-playlist/ui-components': minor
---

The pressed Mute and Solo, the remove-track button, the track sliders and a clip's trim handles take their colours from the theme, and the built-in themes are rebalanced so the trim handle can be seen (#818, fixes #1253). Minor from 16.0.0: every new key is optional in `WaveformTheme`.

New optional theme keys, set in `defaultTheme` (light) and `darkTheme`; a theme without one gets `defaultTheme`'s value:

- `muteButtonColor` (light `#dc3545`, dark `#d08070`) and `soloButtonColor` (light `#128293`, dark `#63c75f`): the fill and border of a pressed Mute (`Button` `$variant="danger"`) and Solo (`info`). `pressedButtonTextColor` (light `#ffffff`, dark `#0a0a0f`): the word on them. In the dark theme they are `<daw-editor>`'s colours; the fills were `#dc3545` and `#128293` with white text there, 3.04:1 against the track controls, and are now 4.59:1 (Mute) and 6.47:1 (Solo), the words 6.59:1 and 9.28:1.
- `removeButtonHoverColor` (light `#dc3545`, dark `#d08070`): `CloseButton`'s glyph under the pointer.
- `clipBoundaryColor` (light `#000000`, dark `#b44709`): `ClipBoundary`'s line.

What changes on screen:

- **A pressed Mute or Solo keeps its fill under the pointer**, as `<daw-editor>`'s do. It turned darker (`#c82333`, `#0f6f7f`), which in the dark theme was 2.46:1 and 2.36:1 against the track controls.
- **`CloseButton` at rest is a solid `textColorMuted`** (4.66:1 or more against the track controls, selected or not, in both themes), as `<daw-remove-track-button>`'s muted glyph. It was the inherited text colour at 70 % opacity, which also faded its focus ring.
- **`ReorderRail`'s glyphs at rest are a solid `textColorMuted`** and `textColor` under the pointer or with focus inside, as dawcore's grip. The rail was `textColor` at 55 % opacity (3.02:1 on a selected light track).
- **A track's Volume and Pan sliders** (`TrackControls` `Slider`): the thumb is ringed with `inputBackground` (2 px; the thumb is 14 px in all, was 12 px with no ring), so it stands apart from the track whatever their colours, and a focused slider keeps its track and ring colours (the focus is the browser's ring). It was the track in `inputBorder` and the ring in `textColor` while focused. `SliderWrapper` draws the speaker icons and the L / R words in `textColor`; they took the page's text colour.
- `sliderTrackColor` is 3:1 against the track controls, selected or not: light `#ddd` → `#767676` (against `surfaceColor` 1.25:1 → 4.17:1, against `selectedTrackControlsBackground` 1.10:1 → 3.69:1), dark `#555` → `#808080` (1.85:1 → 3.49:1, 2.10:1 → 3.97:1). The thumbs keep their colours: 4.95:1 (light) and 8.08:1 (dark) against their ring.
- **A trim handle** under the pointer draws a solid line of `clipBoundaryColor` on the clip's edge, 2 px wide (core's `CLIP_BOUNDARY_LINE_WIDTH`), and once a drag has started the same line 4 px wide (`CLIP_BOUNDARY_DRAG_LINE_WIDTH`; a press that has not started a drag keeps the hover look), the same as `<daw-editor>`'s; nothing is drawn beside it. The line is 3:1 against the clip's colours on its inner side (in both built-in themes); its outer side borders the row, the grid or the next clip, and is not held to 3:1. A custom dark theme sets `clipBoundaryColor`: without it the line is `defaultTheme`'s black. It drew a see-through white fill, which in the light theme was 1.00:1 against the white around the bars (invisible) and in the dark theme 1.65:1 (2.17:1 dragged) against the amber. It is now drawn over the clip header (z-index 111, the header is 110), as on `<daw-editor>`, where it was under it. In forced colours the line is `Highlight` (`FORCED_SYSTEM_COLORS.clipBoundary`).
- **Changed defaults**, so that the handle's line is 3:1 against everything a clip draws under it (the waveform's colours, selected or not, the played part, the clip header, the piano roll's background and notes). Each pair the changed colour is in keeps or raises its contrast, except the selected/unselected and played/unplayed distinctions named below:
  - `defaultTheme.selectedWaveFillColor` `#00b4d8` → `#00a1c1`: 2.46:1 → 3.06:1 against the white around it (it was under 3:1). Against the unselected bars 1.91:1 → 1.54:1, and its played part against its unplayed part 1.23:1 → 1.21:1.
  - `defaultTheme.pianoRollBackgroundColor` `#1a1a2e` → `#f4f4f8`, `pianoRollNoteColor` `#2a7070` → `#379494`, `pianoRollSelectedNoteColor` `#3d9e9e` → `#276565`: the light theme's piano roll is light. Notes 2.96:1 → 3.29:1 and selected notes 5.35:1 → 6.10:1 against it; a MIDI clip's header text (`#333`) was 1.39:1 on the dark piano roll and is now 9.23:1 (#1253).
  - `darkTheme.waveOutlineColor` `#c49a6c` → `#ffb15e`, `waveFillColor` `#1a1612` → `#000000`: black bars in a brighter incandescent amber, 7.01:1 → 11.70:1. The tracks area of the dark theme, which falls back to `waveOutlineColor`, is this amber too.
  - `darkTheme.waveProgressColor` `rgba(100, 70, 40, 0.6)` → `rgba(100, 70, 40, 0.4)`: the played bars against the others 1.50:1 → 1.26:1 (the handle's line has to be 3:1 against both).
  - `darkTheme.selectedWaveOutlineColor` and `selectedTrackBackground` `#e8c090` → `#ffdca8`, `selectedWaveFillColor` `#241c14` → `#000000`: 9.89:1 → 16.05:1. The selected background against the unselected one: 1.51:1 → 1.37:1.
  - `darkTheme.clipHeaderBackgroundColor` `rgba(20, 16, 12, 0.85)` → `#14100c` (opaque) and `selectedClipHeaderBackgroundColor` `#3a2c20` → `#24180e`: the header text 8.62:1 → 10.84:1 (8.03:1 → 10.84:1 on a selected track, 7.70:1 → 9.92:1 on a selected header); a selected header against the others 1.12:1 → 1.09:1.
  - `darkTheme.pianoRollNoteColor` `#c49a6c` → `#ffb15e`, `pianoRollSelectedNoteColor` `#e8c090` → `#ffdca8`: 7.55:1 → 10.79:1 and 11.41:1 → 14.80:1 against the piano roll; selected against unselected notes 1.51:1 → 1.37:1.
- `PianoRollChannel`'s note and background colours with no prop are `defaultTheme`'s, where they were literals of the old values.

A spectrogram is not covered: its colour map runs from dark to light, so no one handle colour is 3:1 against all of it.
