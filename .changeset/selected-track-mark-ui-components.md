---
'@waveform-playlist/ui-components': major
---

A selected MIDI clip changes its background, and its notes keep their colour (#1191). Major: the theme key `pianoRollSelectedNoteColor` and the prop `selectedNoteColor` of `PianoRollChannel` are removed.

- New optional theme key `pianoRollSelectedBackgroundColor` (light `#c2dcff`, dark `#2b1a08`) and `PianoRollChannel` prop `selectedBackgroundColor`. Selected against unselected background: 1.28:1 (light), 1.16:1 (dark).
- `defaultTheme.pianoRollNoteColor` is `#276565` (the previous `next` builds: `#379494`): dark notes on a light background, 6.10:1 unselected and 4.78:1 selected. In `darkTheme` the notes keep `#ffb15e`, 10.79:1 and 9.33:1. These are notes at full velocity; a quiet note is drawn fainter.

New optional theme key `selectedTrackIndicatorColor` (light `#00357a`, dark `#c4530f`): the mark of the selected track (#1116). In both themes it is 3:1 or more against what it covers of the selected track: the backgrounds of the controls, the row, a waveform clip and a MIDI clip, the clip header and the waveform's bars. Where the lines along the timeline cross a MIDI note (1.75:1 light, 2.55:1 dark), a fade (1.65:1 light, over the bars; 1.79:1 dark, over a MIDI clip's background) or a spectrogram (its colours run from dark to light, so down to about 1:1) they can be under it; the bar on the controls is not.

A theme without one of the two new keys gets `defaultTheme`'s value, so a custom dark theme sets both.

In forced colours the focus ring of `CloseButton` and of `TrackMenu`'s button is `CanvasText` and drawn inside the button: the browser's ring has the colour of the selected track's mark beside it, and ran into it.
