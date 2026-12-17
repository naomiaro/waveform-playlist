---
'@waveform-playlist/ui-components': minor
---

The pressed Mute and Solo, the remove-track button and a clip's trim handles take their colours from the theme, and the built-in themes are rebalanced so the trim handle can be seen (#818, fixes #1253). Minor from 16.0.0: every new key is optional in `WaveformTheme`.

New optional theme keys, set in `defaultTheme` (light) and `darkTheme`; a theme without one gets `defaultTheme`'s value:

- `muteButtonColor` (light `#dc3545`, dark `#d08070`) and `soloButtonColor` (light `#128293`, dark `#63c75f`): the fill and border of a pressed Mute (`Button` `$variant="danger"`) and Solo (`info`). `pressedButtonTextColor` (light `#ffffff`, dark `#0a0a0f`): the word on them. In the dark theme they are `<daw-editor>`'s colours; the fills were `#dc3545` and `#128293` with white text there, 3.04:1 against the track controls, and are now 4.59:1 (Mute) and 6.47:1 (Solo), the words 6.59:1 and 9.28:1.
- `removeButtonHoverColor` (light `#dc3545`, dark `#d08070`): `CloseButton`'s glyph under the pointer.
- `clipBoundaryColor` (light `#000000`, dark `#9b6f3e`): `ClipBoundary`'s line.

What changes on screen:

- **A pressed Mute or Solo keeps its fill under the pointer**, as `<daw-editor>`'s do. It turned darker (`#c82333`, `#0f6f7f`), which in the dark theme was 2.46:1 and 2.36:1 against the track controls.
- **`CloseButton` at rest is a solid `textColorMuted`** (light 5.27:1, dark 4.83:1 against the track controls), as `<daw-remove-track-button>`'s muted glyph. It was the inherited text colour at 70 % opacity, which also faded its focus ring until it had focus.
- **A trim handle** under the pointer and while dragged draws a solid 2 px line of `clipBoundaryColor` and a band of it at core's `CLIP_BOUNDARY_HOVER_SHARE` (20 %) or `CLIP_BOUNDARY_DRAG_SHARE` (40 %), the same as `<daw-editor>`'s. It drew see-through white, which in the light theme was 1.00:1 against the white around the bars (invisible) and in the dark theme 1.65:1 (2.17:1 dragged) against the amber. It is now drawn over the clip header (z-index 111, the header is 110), as on `<daw-editor>`, where it was under it. In forced colours the line and band are `Highlight` (`FORCED_SYSTEM_COLORS.clipBoundary`).
- **Changed defaults**, so that the handle's line is 3:1 against everything a clip draws under it (the waveform's colours, selected or not, the played part, the clip header, the piano roll's background and notes). Each pair the changed colour is in keeps or raises its contrast, but two selected/unselected distinctions:
  - `defaultTheme.selectedWaveFillColor` `#00b4d8` → `#00a1c1`: 2.46:1 → 3.06:1 against the white around it (it was under 3:1). Against the unselected bars 1.91:1 → 1.54:1.
  - `defaultTheme.pianoRollBackgroundColor` `#1a1a2e` → `#f4f4f8`, `pianoRollNoteColor` `#2a7070` → `#379494`, `pianoRollSelectedNoteColor` `#3d9e9e` → `#276565`: the light theme's piano roll is light. Notes 2.96:1 → 3.29:1 and selected notes 5.35:1 → 6.10:1 against it; a MIDI clip's header text (`#333`) was 1.39:1 on the dark piano roll and is now 9.23:1 (#1253).
  - `darkTheme.waveOutlineColor` `#c49a6c` → `#e6d5c1`, `waveFillColor` `#1a1612` → `#000000`: bars 7.01:1 → 14.65:1 against the background. The tracks area of the dark theme, which falls back to `waveOutlineColor`, is this pale beige too.
  - `darkTheme.selectedWaveOutlineColor` and `selectedTrackBackground` `#e8c090` → `#f6e8d6`, `selectedWaveFillColor` `#241c14` → `#000000`: 9.89:1 → 17.43:1. The selected background against the unselected one: 1.51:1 → 1.19:1.
  - `darkTheme.clipHeaderBackgroundColor` `rgba(20, 16, 12, 0.85)` → `rgba(20, 16, 12, 0.9)` and `selectedClipHeaderBackgroundColor` `#3a2c20` → `#2c2118`: the header text 8.62:1 → 8.81:1 (8.03:1 → 8.58:1 on a selected track, 7.70:1 → 8.99:1 on a selected header).
  - `darkTheme.pianoRollNoteColor` `#c49a6c` → `#e6d5c1`, `pianoRollSelectedNoteColor` `#e8c090` → `#f6e8d6`: 7.55:1 → 13.51:1 and 11.41:1 → 16.07:1 against the piano roll.
- `PianoRollChannel`'s note and background colours with no prop are `defaultTheme`'s, where they were literals of the old values.

A spectrogram is not covered: its colour map runs from dark to light, so no one handle colour is 3:1 against all of it.
