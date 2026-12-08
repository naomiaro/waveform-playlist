---
'@waveform-playlist/core': minor
---

The track controls of both editors take their English texts and their naming rule from core (#1109): `DEFAULT_TRACK_CONTROL_TEXT` (type `TrackControlText`: `Untitled`, the spoken words `Mute`, `Solo`, `Volume`, `Pan`, the shown values `100%` and `L30` / `C` / `R30`, the spoken values `100%` and `Left 30` / `Centre` / `Right 30`, and `Remove track …`, `Move track up …`, `Move track down …`, `Drag to reorder track …`), `trackControlName(word, trackName)` (`Mute, Vocals`: the visible word, then the track), `callTextFunction(fn, arg, onProblem)` (an app's text function: its string, or `undefined` after `onProblem` when it throws or returns something that is not a string), `readableText(text)` (the text trimmed, or `undefined` for an empty or blank one, which both editors replace with their default) and `shownTrackName(name, untitled)` (a track's shown and spoken name, trimmed: `untitled` for one that is empty, only whitespace or not a string).

`FORCED_SYSTEM_COLORS` has two more entries, for a range input in forced colours (#1149): `sliderTrack` (`GrayText`) and `sliderThumb` (`CanvasText`, drawn with a 2 px `Canvas` ring, as `CanvasText` against `GrayText` can be under 3:1).
