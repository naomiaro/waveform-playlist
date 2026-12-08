---
'@waveform-playlist/browser': major
---

The track controls are named with their track, and the sliders speak their value (#1109), as `<daw-editor>`'s track controls do:

- `TrackMuteButton` and `TrackSoloButton` are named `Mute, Vocals` and `Solo, Vocals` (they were named by their text, `Mute` and `Solo`, the same for every track). New props: `children`, the visible word (spoken before the track's name when it renders as text: a string, a number, or an array or fragment of them; other content is spoken as the English word, with one development warning when no `label` is given), and `label(trackName)`, the spoken name. Type `TrackToggleButtonProps`.
- `TrackVolumeSlider` and `TrackPanSlider` are named `Volume, Vocals` and `Pan, Vocals` (they were `Volume` and `Pan`) and have an `aria-valuetext`: `75%` for the volume, `Left 30`, `Centre`, `Right 30` for the pan (a screen reader read the raw `0.75` and `-0.3`). The `L` and `R` beside the pan slider are `aria-hidden`. New props: `label(trackName)` and `formatValueText(value)`. Type `TrackSliderProps`.
- `TrackRemoveButton` is named `Remove track Vocals`, its tooltip too (its name came from a `title` of `Remove track`). New prop: `label(trackName)`.
- `TrackReorderGrip`'s buttons are named `Move track up Vocals`, `Drag to reorder track Vocals` (the grip's tooltip too) and `Move track down Vocals`. New props: `moveUpLabel`, `moveDownLabel`, `dragLabel`. Type `TrackReorderGripProps`.
- A text function that throws or returns something that is not a string gives the English default, with one development warning per piece and prop; one that returns an empty or blank string gives the default, with no warning; a text is trimmed. The English defaults are core's `DEFAULT_TRACK_CONTROL_TEXT`.
- A track's name is trimmed, and one that is empty or only whitespace is `Untitled` in `useTrack().name`, `TrackName` and the names above (an empty name was `Track N`, N its position from 1; a blank one was shown blank). New option `<WaveformViewOptions untitledTrack>` for the word, which the clip headers use too; an empty or blank word keeps `Untitled`.
- `AudioPosition` is a `timer` (`role="timer"`, not live), named `Audio position` as before. New props: `aria-label`, `className`. Type `AudioPositionProps`.
- In forced colours (a high-contrast theme) the volume and pan sliders are drawn: the track in `GrayText`, the thumb in `CanvasText` with a `Canvas` ring (`Highlight` when focused). Before, the browser painted both in the page colour and the sliders could not be seen (#1149).

See the upgrade guide.
