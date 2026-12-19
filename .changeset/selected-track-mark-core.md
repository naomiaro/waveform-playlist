---
'@waveform-playlist/core': minor
---

New exports for the mark both editors draw on the selected track (#1116): `SELECTED_TRACK_BAR_WIDTH` (4), `FORCED_SELECTED_TRACK_BAR_WIDTH` (6) and `SELECTED_TRACK_LINE_WIDTH` (2), in CSS pixels, and `FORCED_SYSTEM_COLORS.selectedTrack` (`Highlight`). And `isToggleInput(target)`: whether an event's target is a checkbox or a radio button, whose click both editors let finish before they select its track.
